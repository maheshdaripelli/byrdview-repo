/**
 * Rhombus API client: camera lookups (read) and one remote door unlock (write).
 * SUCCESS on unlock means Rhombus accepted the command. It is not proof the
 * lock moved. The API key is sent only to the Rhombus API and to Rhombus media hosts.
 */
import { cameraBase, plainLine } from "./ingress.js";

export type RhombusConfig = Readonly<{
  origin: string;
  apiKey: string;
  scheme: "api-token" | "partner-api-token";
  /** The client organization, for a partner key only. */
  org: string | null;
}>;

export type RhombusConfigResult =
  | Readonly<{ config: RhombusConfig; off?: undefined }>
  | Readonly<{ config: null; off: string }>;

export type DoorUnlockConfig = RhombusConfig &
  Readonly<{ doorUuid: string }>;

export type DoorUnlockConfigResult =
  | Readonly<{ config: DoorUnlockConfig; off?: undefined }>
  | Readonly<{ config: null; off: string }>;

/** What FreeByrd records after an unlock attempt. Never claims the lock moved. */
export type UnlockOutcome = "ACCEPTED" | "REFUSED";

export type UnlockResult = Readonly<{
  outcome: UnlockOutcome;
  /** Short fact for the log and the page. Never the key. */
  detail: string;
}>;

const DEFAULT_ORIGIN = "https://api2.rhombussystems.com";
const MAX_JSON_BYTES = 4 * 1024 * 1024;
const MAX_PICTURE_BYTES = 6 * 1024 * 1024;

/** Reads the camera lookup settings. `off` says, without the key, why lookups are off. */
export function rhombusConfig(
  env: Readonly<Record<string, string | undefined>>,
): RhombusConfigResult {
  const apiKey = (env.BYRDVIEW_RHOMBUS_API_KEY ?? "").trim();
  if (apiKey.length === 0)
    return { config: null, off: "BYRDVIEW_RHOMBUS_API_KEY is not set" };
  if (apiKey.length < 16 || !/^[\x21-\x7e]+$/.test(apiKey))
    return {
      config: null,
      off: "BYRDVIEW_RHOMBUS_API_KEY is shorter than 16 characters or has a space in it",
    };
  let origin: URL;
  try {
    origin = new URL(env.BYRDVIEW_RHOMBUS_API_ORIGIN?.trim() || DEFAULT_ORIGIN);
  } catch {
    return {
      config: null,
      off: "BYRDVIEW_RHOMBUS_API_ORIGIN is not an address",
    };
  }
  const local =
    env.BYRDVIEW_ENV !== "production" &&
    origin.protocol === "http:" &&
    (origin.hostname === "127.0.0.1" || origin.hostname === "localhost");
  if (
    (origin.protocol !== "https:" && !local) ||
    origin.pathname !== "/" ||
    origin.search !== "" ||
    origin.username !== "" ||
    origin.password !== ""
  )
    return {
      config: null,
      off: "BYRDVIEW_RHOMBUS_API_ORIGIN must be an https address with no path",
    };
  const scheme = (env.BYRDVIEW_RHOMBUS_AUTH_SCHEME ?? "api-token").trim();
  if (scheme !== "api-token" && scheme !== "partner-api-token")
    return {
      config: null,
      off: "BYRDVIEW_RHOMBUS_AUTH_SCHEME must be api-token or partner-api-token",
    };
  const org = (env.BYRDVIEW_RHOMBUS_ORG ?? "").trim();
  if (org.length > 0 && !/^[A-Za-z0-9_-]{22}$/.test(org))
    return {
      config: null,
      off: "BYRDVIEW_RHOMBUS_ORG is not a 22 character organization id",
    };
  return {
    config: {
      origin: origin.origin,
      apiKey,
      scheme,
      org: scheme === "partner-api-token" && org ? org : null,
    },
  };
}

/**
 * Camera lookups plus remote unlock. Unlock is on only when the API key is
 * valid and BYRDVIEW_RHOMBUS_DOOR_UUID is a 22-character door id.
 */
export function doorUnlockConfig(
  env: Readonly<Record<string, string | undefined>>,
): DoorUnlockConfigResult {
  const base = rhombusConfig(env);
  if (!base.config) return { config: null, off: base.off };
  const doorUuid = (env.BYRDVIEW_RHOMBUS_DOOR_UUID ?? "").trim();
  if (doorUuid.length === 0)
    return { config: null, off: "BYRDVIEW_RHOMBUS_DOOR_UUID is not set" };
  if (!/^[A-Za-z0-9_-]{22}$/.test(doorUuid))
    return {
      config: null,
      off: "BYRDVIEW_RHOMBUS_DOOR_UUID is not a 22 character door id",
    };
  return { config: { ...base.config, doorUuid } };
}

export class RhombusError extends Error {
  constructor(
    readonly code:
      | "REFUSED"
      | "RATE_LIMITED"
      | "TIMED_OUT"
      | "UNREACHABLE"
      | "FAILED"
      | "BAD_ANSWER"
      | "BAD_MEDIA_HOST"
      | "TOO_LARGE",
    /** A short fact for the log: a status, a vendor error code, or a host name. Never the key. */
    readonly detail = "",
  ) {
    super(detail ? `${code} ${detail}` : code);
  }
}

export type RuleFiringDetail = Readonly<{
  /** What the rule asked the camera's AI. */
  prompt: string | null;
  /** What the camera's AI answered. */
  answer: string | null;
  affirmative: boolean | null;
  /** The alert the rule raised, when it raised one. */
  alertUuid: string | null;
}>;

export type Picture =
  | Readonly<{ ok: true; bytes: Buffer; type: "image/jpeg" | "image/png" }>
  | Readonly<{ ok: false; reason: string }>;

type Fetch = typeof fetch;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function records(value: unknown) {
  return Array.isArray(value)
    ? value.flatMap((item) => {
        const row = record(item);
        return row ? [row] : [];
      })
    : [];
}

function code(value: unknown) {
  return typeof value === "string" && /^[A-Za-z0-9_]{1,48}$/.test(value)
    ? value
    : "";
}

function failure(error: unknown) {
  if (error instanceof RhombusError) return error;
  const name = error instanceof Error ? error.name : "";
  return new RhombusError(
    name === "TimeoutError" || name === "AbortError"
      ? "TIMED_OUT"
      : "UNREACHABLE",
  );
}

async function bytesOf(response: Response, limit: number) {
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > limit) throw new RhombusError("TOO_LARGE");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > limit) throw new RhombusError("TOO_LARGE");
  return bytes;
}

export function createRhombus(config: RhombusConfig, fetchImpl: Fetch = fetch) {
  const auth: Record<string, string> = {
    "x-auth-scheme": config.scheme,
    "x-auth-apikey": config.apiKey,
    ...(config.org ? { "x-auth-org": config.org } : {}),
  };

  /** The key may go to the API host and to Rhombus media hosts over https. Nowhere else. */
  function mayCarryKey(target: URL) {
    if (target.origin === config.origin) return true;
    return (
      target.protocol === "https:" &&
      (target.hostname === "rhombussystems.com" ||
        target.hostname.endsWith(".rhombussystems.com"))
    );
  }

  async function call(path: string, body: unknown, timeoutMs: number) {
    let response: Response;
    let parsed: unknown;
    try {
      response = await fetchImpl(`${config.origin}${path}`, {
        method: "POST",
        headers: {
          ...auth,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status === 401 || response.status === 403)
        throw new RhombusError("REFUSED", String(response.status));
      if (response.status === 429) throw new RhombusError("RATE_LIMITED");
      if (!response.ok)
        throw new RhombusError("FAILED", String(response.status));
      parsed = JSON.parse(
        (await bytesOf(response, MAX_JSON_BYTES)).toString("utf8"),
      );
    } catch (error) {
      if (error instanceof SyntaxError) throw new RhombusError("BAD_ANSWER");
      throw failure(error);
    }
    const answer = record(parsed);
    if (!answer) throw new RhombusError("BAD_ANSWER");
    // Rhombus can answer 200 with error: true.
    if (answer.error === true)
      throw new RhombusError("FAILED", code(answer.errorCode));
    return answer;
  }

  function names(rows: readonly Record<string, unknown>[]) {
    const found = new Map<string, string>();
    for (const row of rows) {
      const name = plainLine(row.name, 120);
      if (typeof row.uuid === "string" && row.uuid.length <= 64 && name)
        found.set(cameraBase(row.uuid), name);
    }
    return found;
  }

  return {
    /** Every rule in the organization, by rule id. */
    async ruleNames(timeoutMs = 2500) {
      const answer = await call("/api/rules/getRulesForOrg", {}, timeoutMs);
      return names(records(answer.rules));
    },

    /** Every camera in the organization, by camera id without its view suffix. */
    async cameraNames(timeoutMs = 2500) {
      const answer = await call(
        "/api/camera/getMinimalCameraStateList",
        {},
        timeoutMs,
      );
      return names(records(answer.cameraStates));
    },

    /** The record of one rule firing. Null when Rhombus does not list it (yet). */
    async firing(
      ruleUuid: string,
      eventUuid: string | null,
      atMs: number | null,
    ): Promise<RuleFiringDetail | null> {
      const answer = await call(
        "/api/rulesRecords/getLatestRulesEventRecords",
        { ruleUuid, n: 20 },
        6000,
      );
      const rows = records(answer.rulesEventRecords);
      const match =
        (eventUuid ? rows.find((row) => row.uuid === eventUuid) : undefined) ??
        (atMs === null
          ? undefined
          : rows.find((row) => row.triggeredTimestampMs === atMs));
      if (!match) return null;
      const asked = records(match.visionLLMEventRecords)[0];
      const alert = record(match.alertActionRecord)?.policyAlertUuid;
      return {
        prompt: plainLine(asked?.userPrompt, 300) || null,
        answer: plainLine(asked?.fullResponse, 500) || null,
        affirmative:
          typeof asked?.parsedAffirmativeResponse === "boolean"
            ? asked.parsedAffirmativeResponse
            : null,
        alertUuid:
          typeof alert === "string" && /^[A-Za-z0-9_-]{22}$/.test(alert)
            ? alert
            : null,
      };
    },

    /** What Rhombus wrote about an alert. Null when it wrote nothing. */
    async alertText(alertUuid: string) {
      const answer = await call(
        "/api/event/getPolicyAlert",
        { policyAlertUuid: alertUuid },
        6000,
      );
      const alert = record(answer.policyAlert);
      return (
        plainLine(alert?.aiSummary, 500) ||
        plainLine(alert?.textDescription, 500) ||
        null
      );
    },

    /**
     * Ask Rhombus to unlock a door once. SUCCESS means the command was accepted.
     * It is not proof the lock moved. Do not call this again on a transport failure.
     */
    async unlockDoor(doorUuid: string): Promise<UnlockResult> {
      if (!/^[A-Za-z0-9_-]{22}$/.test(doorUuid))
        throw new RhombusError("BAD_ANSWER");
      const answer = await call(
        "/api/accesscontrol/unlockAccessControlledDoor",
        { accessControlledDoorUuid: doorUuid },
        8000,
      );
      if (answer.type === "SUCCESS")
        return {
          outcome: "ACCEPTED",
          detail:
            "Rhombus accepted the unlock command. That is not proof the lock moved.",
        };
      if (answer.type === "ERROR") {
        const errorType = code(answer.errorType);
        return {
          outcome: "REFUSED",
          detail: errorType
            ? `Rhombus did not accept the unlock (${errorType}). The lock was not asked again.`
            : "Rhombus did not accept the unlock. The lock was not asked again.",
        };
      }
      throw new RhombusError("BAD_ANSWER");
    },

    /** One still picture from a camera at a moment. It is fetched, not stored. */
    async picture(cameraUuid: string, timestampMs: number): Promise<Picture> {
      const answer = await call(
        "/api/video/getExactFrameUri",
        { cameraUuid, timestampMs },
        6000,
      );
      if (answer.status !== "AVAILABLE" || typeof answer.frameUri !== "string")
        return { ok: false, reason: code(answer.status) || "UNAVAILABLE" };
      let target: URL;
      try {
        target = new URL(answer.frameUri);
      } catch {
        throw new RhombusError("BAD_ANSWER");
      }
      for (let hop = 0; hop < 4; hop += 1) {
        if (!mayCarryKey(target))
          throw new RhombusError(
            "BAD_MEDIA_HOST",
            target.hostname.slice(0, 80),
          );
        let response: Response;
        try {
          response = await fetchImpl(target, {
            headers: auth,
            redirect: "manual",
            signal: AbortSignal.timeout(8000),
          });
        } catch (error) {
          throw failure(error);
        }
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          const next = response.headers.get("location");
          if (!next) throw new RhombusError("BAD_ANSWER");
          try {
            target = new URL(next, target);
          } catch {
            throw new RhombusError("BAD_ANSWER");
          }
          continue;
        }
        if (response.status === 401 || response.status === 403)
          throw new RhombusError("REFUSED", String(response.status));
        if (response.status === 429) throw new RhombusError("RATE_LIMITED");
        if (!response.ok)
          throw new RhombusError("FAILED", String(response.status));
        const type = (response.headers.get("content-type") ?? "")
          .split(";")[0]
          ?.trim()
          .toLowerCase();
        if (type !== "image/jpeg" && type !== "image/png")
          throw new RhombusError("BAD_ANSWER");
        let bytes: Buffer;
        try {
          bytes = await bytesOf(response, MAX_PICTURE_BYTES);
        } catch (error) {
          throw failure(error);
        }
        return { ok: true, bytes, type };
      }
      throw new RhombusError("BAD_ANSWER");
    },
  };
}

export type Rhombus = ReturnType<typeof createRhombus>;

/** One line for the Camera page from what Rhombus recorded. Null when it recorded no words. */
export function firingLine(
  firing: Pick<RuleFiringDetail, "prompt" | "answer"> | null,
  alertText: string | null,
) {
  if (firing?.answer && firing.prompt)
    return `Rhombus AI was asked: “${firing.prompt}” It answered: “${firing.answer}”`;
  if (firing?.answer) return `Rhombus AI answered: “${firing.answer}”`;
  if (alertText) return `Rhombus described the alert: “${alertText}”`;
  return null;
}

/**
 * Rule and camera names, kept in memory for ten minutes. A name that is missing
 * is looked up again at most once a minute, so a burst of deliveries does not
 * become a burst of calls. A failed lookup never blocks a delivery.
 */
export function createCameraNames(
  rhombus: Pick<Rhombus, "ruleNames" | "cameraNames">,
  now: () => number = Date.now,
  onFailure: (error: RhombusError) => void = () => {},
) {
  let rules = new Map<string, string>();
  let cameras = new Map<string, string>();
  let fetchedAt = 0;
  let triedAt = 0;
  let pending: Promise<void> | null = null;

  async function refresh() {
    triedAt = now();
    const [ruleResult, cameraResult] = await Promise.allSettled([
      rhombus.ruleNames(),
      rhombus.cameraNames(),
    ]);
    if (ruleResult.status === "fulfilled") rules = ruleResult.value;
    else onFailure(failure(ruleResult.reason));
    if (cameraResult.status === "fulfilled") cameras = cameraResult.value;
    else onFailure(failure(cameraResult.reason));
    if (
      ruleResult.status === "fulfilled" &&
      cameraResult.status === "fulfilled"
    )
      fetchedAt = now();
  }

  return {
    async lookup(ruleUuid: string | null, deviceUuid: string | null) {
      const device = deviceUuid ? cameraBase(deviceUuid) : null;
      const missing =
        (ruleUuid !== null && !rules.has(ruleUuid)) ||
        (device !== null && !cameras.has(device));
      const stale = now() - fetchedAt > 10 * 60 * 1000;
      if ((missing || stale) && now() - triedAt > 60 * 1000) {
        pending ??= refresh().finally(() => {
          pending = null;
        });
      }
      if (pending) await pending;
      return {
        rule: ruleUuid ? (rules.get(ruleUuid) ?? null) : null,
        camera: device ? (cameras.get(device) ?? null) : null,
      };
    },
  };
}
