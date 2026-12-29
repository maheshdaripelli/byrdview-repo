import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { agentConfigured } from "./agent.js";
import { createBus, locationChannel, talkChannel } from "./bus.js";
import {
  createDuty,
  createPool,
  migrate,
  type DeliveredAlert,
} from "./db.js";
import { auditCsv } from "./store-admin.js";
import {
  cameraAlertLabel,
  cameraBase,
  cameraFacts,
  ingressAllowed,
  isCameraUuid,
  mapRhombusDelivery,
  ruleLabel,
  secretMatches,
  webhookLogLine,
  type CameraFacts,
  type WebhookLog,
} from "./ingress.js";
import {
  RhombusError,
  createCameraNames,
  createRhombus,
  doorUnlockConfig,
  firingLine,
  rhombusConfig,
} from "./rhombus-api.js";
import { evidenceGateLine, evidenceGatePresent } from "./kernel-gate.js";
import {
  cameraBindingCount,
  cameraBindingLine,
  cameraPortLine,
  cameraPortReplay,
  cameraSubmitPortPresent,
  refuseCameraPort,
} from "./unit-port.js";
import { localPortPool } from "./port-session.js";
import type { Pool } from "pg";
import {
  askVirtualGm,
  ensureStoreLinks,
  linkStore,
  submitCamera,
} from "./store-link.js";
import { parseSettings, parseStoreDraft } from "./store.js";
import {
  clearCookie,
  clearPlatformCookie,
  clearVisitorCookie,
  matchPlatformKey,
  platformCookie,
  readCookie,
  readPlatform,
  readSession,
  readVisitor,
  sealPlatform,
  sealSession,
  sealVisitor,
  sessionCookie,
  visitorCookie,
  visitorPass,
} from "./session.js";
import { handleApiV1 } from "./api-v1.js";
import { acceptCamera, claimsFor } from "./spec-world.js";
import { handleTestControl, testMode } from "./test-control.js";
import { StoreError } from "./types.js";
import {
  EVENT_CEILING_CENTS,
  authorizePath,
  followBody,
  parseServiceLine,
  parseVisit,
  refundCustomerLine,
  refundDeskLine,
} from "./visit.js";
import { DOOR_WINDOW_MS, parseVisitor } from "./visitor.js";
import { parseSeamUpdate } from "./seam.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..", "..");

function readAsset(name: string) {
  // The page files live in the source folder. Look there first: a page
  // script can share its name with a compiled server module (decisions.js),
  // and the browser must get the page script, not the server module.
  const path = [
    join(here, "..", "..", "src", "owner-slice", name),
    join(here, name),
  ].find((candidate) => existsSync(candidate));
  if (!path) throw new Error(`PAGE_MISSING ${name}`);
  return readFileSync(path);
}

function headers(extra: Record<string, string>) {
  return {
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "permissions-policy":
      "camera=(), microphone=(), geolocation=(), payment=()",
    ...(secure
      ? {
          "strict-transport-security":
            "max-age=31536000; includeSubDomains",
        }
      : {}),
    "content-security-policy":
      "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'",
    ...extra,
  };
}

function sendEmpty(
  res: ServerResponse,
  status: number,
  extra?: Record<string, string>,
) {
  res.writeHead(status, headers({ "cache-control": "no-store", ...extra }));
  res.end();
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extra?: Record<string, string>,
) {
  res.writeHead(
    status,
    headers({
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extra,
    }),
  );
  res.end(JSON.stringify(body));
}

function sendHtml(res: ServerResponse, name: string, status = 200) {
  res.writeHead(
    status,
    headers({
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    }),
  );
  res.end(readAsset(name));
}

function sendFile(res: ServerResponse, name: string, type: string) {
  res.writeHead(
    200,
    headers({ "content-type": type, "cache-control": "no-store" }),
  );
  res.end(readAsset(name));
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 8000) {
        reject(new StoreError("BAD_SETTINGS"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (raw.length === 0) {
        resolve({});
        return;
      }
      const type = req.headers["content-type"];
      if (
        typeof type !== "string" ||
        !type.toLowerCase().startsWith("application/json")
      ) {
        reject(new StoreError("BAD_CONTENT"));
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new StoreError("BAD_SETTINGS"));
      }
    });
    req.on("error", reject);
  });
}

function readRaw(req: IncomingMessage, limit = 8000) {
  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new StoreError("BAD_SETTINGS"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function clientAddress(req: IncomingMessage) {
  const forwarded = req.headers["x-forwarded-for"];
  const raw = Array.isArray(forwarded) ? forwarded.join(",") : forwarded;
  const last = raw
    ?.split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .at(-1);
  return last || req.socket.remoteAddress || "local";
}

function sameOrigin(req: IncomingMessage) {
  if (req.headers["sec-fetch-site"] === "cross-site") return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers.host;
  if (!host) return false;
  return origin === `http://${host}` || origin === `https://${host}`;
}

function localSecret() {
  const fromEnv = process.env.BYRDVIEW_SESSION_SECRET;
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  if (process.env.BYRDVIEW_ENV === "production")
    throw new Error("BYRDVIEW_SESSION_SECRET is required in production.");
  const file = join(root, ".byrdview", "session-secret");
  if (existsSync(file)) return readFileSync(file, "utf8").trim();
  mkdirSync(dirname(file), { recursive: true });
  const secret = randomBytes(32).toString("hex");
  writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

function localCodes() {
  if (process.env.BYRDVIEW_ENV === "production") {
    const roundRock = process.env.BYRDVIEW_ROUND_ROCK_CODE ?? "";
    const cedarPark = process.env.BYRDVIEW_CEDAR_PARK_CODE ?? "";
    if (roundRock.length < 8 || cedarPark.length < 8) return null;
    return { roundRock, cedarPark };
  }
  const file = join(root, ".byrdview", "codes.json");
  if (existsSync(file))
    return JSON.parse(readFileSync(file, "utf8")) as {
      roundRock: string;
      cedarPark: string;
    };
  mkdirSync(dirname(file), { recursive: true });
  const codes = {
    roundRock: randomBytes(4).toString("hex"),
    cedarPark: randomBytes(4).toString("hex"),
  };
  writeFileSync(file, JSON.stringify(codes, null, 2), { mode: 0o600 });
  return codes;
}

const secret = localSecret();
const secure = process.env.BYRDVIEW_COOKIE_SECURE === "1";
const databaseUrl = process.env.BYRDVIEW_DATABASE_URL;
const redisUrl = process.env.BYRDVIEW_REDIS_URL;
if (!databaseUrl || !redisUrl)
  throw new Error("BYRDVIEW_DATABASE_URL and BYRDVIEW_REDIS_URL are required.");

const pool = createPool(databaseUrl);
const bus = createBus(redisUrl);
const duty = createDuty(pool, bus);

// Camera lookups and door unlock share the Rhombus API key. Unlock also needs a door id.
const rhombusSetup = rhombusConfig(process.env);
const doorSetup = doorUnlockConfig(process.env);
const rhombus = rhombusSetup.config ? createRhombus(rhombusSetup.config) : null;
const doorUnlock = doorSetup.config
  ? {
      doorUuid: doorSetup.config.doorUuid,
      client: createRhombus(doorSetup.config),
    }
  : null;

function lookupFailed(error: unknown) {
  console.error(
    `Camera lookup failed ${error instanceof RhombusError ? error.message : "SERVER"}`,
  );
}

function unlockFailed(error: unknown) {
  console.error(
    `Door unlock failed ${error instanceof RhombusError ? error.message : "SERVER"}`,
  );
}

/** One unlock attempt. Never retries. SUCCESS means Rhombus accepted the command. */
async function askDoorUnlock(): Promise<{
  outcome: "ACCEPTED" | "REFUSED" | "OFF";
  detail: string;
}> {
  if (!doorUnlock) {
    return {
      outcome: "OFF",
      detail:
        "Rhombus door unlock is not configured. The lock did not move.",
    };
  }
  try {
    const result = await doorUnlock.client.unlockDoor(doorUnlock.doorUuid);
    return result;
  } catch (error) {
    unlockFailed(error);
    const code =
      error instanceof RhombusError ? error.code : "UNREACHABLE";
    return {
      outcome: "REFUSED",
      detail: `Rhombus did not accept the unlock (${code}). The lock was not asked again.`,
    };
  }
}

const cameraNames = rhombus
  ? createCameraNames(rhombus, Date.now, lookupFailed)
  : null;

/**
 * After a delivery is answered, ask the camera vendor what it recorded about
 * it and keep that line for the Camera page. The record can lag the webhook,
 * so one later try is made. A failure is logged and changes nothing else.
 */
function describeLater(eventId: string | null, facts: CameraFacts | null) {
  if (!rhombus || !eventId || !facts) return;
  const client = rhombus;
  const attempt = async (triesLeft: number) => {
    try {
      let line: string | null = null;
      let listed = true;
      if (facts.shape === "RULE" && facts.ruleUuid) {
        const firing = await client.firing(
          facts.ruleUuid,
          facts.eventUuid,
          facts.firedAtMs,
        );
        listed = firing !== null;
        const alertText =
          firing && !firing.answer && firing.alertUuid
            ? await client.alertText(firing.alertUuid)
            : null;
        line = firingLine(firing, alertText);
      } else if (facts.alertUuid) {
        line = firingLine(null, await client.alertText(facts.alertUuid));
      }
      if (line) {
        await duty.noteCameraEvent(eventId, line);
        return;
      }
      if (!listed && triesLeft > 0)
        setTimeout(() => void attempt(triesLeft - 1), 20_000).unref();
    } catch (error) {
      lookupFailed(error);
    }
  };
  setTimeout(() => void attempt(1), 3_000).unref();
}

function header(req: IncomingMessage, name: string) {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

let generatedRhombusSecret: string | undefined;

function rhombusSecret() {
  const fromEnv = process.env.BYRDVIEW_RHOMBUS_WEBHOOK_SECRET;
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  if (process.env.BYRDVIEW_ENV !== "production") {
    const file = join(root, ".byrdview", "rhombus-webhook-secret");
    if (existsSync(file)) return readFileSync(file, "utf8").trim();
    mkdirSync(dirname(file), { recursive: true });
    const secret = randomBytes(32).toString("hex");
    writeFileSync(file, secret, { mode: 0o600 });
    return secret;
  }
  generatedRhombusSecret ??= randomBytes(32).toString("hex");
  return generatedRhombusSecret;
}

type RhombusHeaders = {
  sharedHeader?: string;
  signatureHeader?: string;
  timestamp?: string;
  timestampSignature?: string;
};

async function receiveRhombus(
  slug: string,
  raw: string,
  signed: RhombusHeaders,
) {
  const signatureSecret = rhombusSecret();
  if (!process.env.BYRDVIEW_INGRESS_SECRET && !signatureSecret) {
    return { status: 503, body: { error: "INGRESS_OFF" } };
  }
  const allowed = ingressAllowed({
    sharedHeader: signed.sharedHeader,
    sharedSecret: process.env.BYRDVIEW_INGRESS_SECRET,
    signatureHeader: signed.signatureHeader,
    signatureSecret,
    timestamp: signed.timestamp,
    timestampSignature: signed.timestampSignature,
    rawBody: raw,
  });
  if (!allowed) return { status: 401, body: { error: "BAD_SIGNATURE" } };
  const locationId = await duty.locationBySlug(slug);
  if (!locationId) return { status: 404, body: { error: "UNKNOWN_STORE" } };
  const ports = localPortPool();
  let lineageId: string | null = null;
  const providerAdapters = ports !== null;
  if (ports) {
    let recorded;
    try {
      recorded = await submitCamera(ports, locationId, raw);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      const missing =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error.code === "42883" ||
          error.code === "42P01" ||
          error.code === "3F000");
      if (message.includes("FB_U6_IDEMPOTENCY_CONFLICT")) {
        recorded = {
          accepted: false as const,
          error: "UNIT_PORT_REFUSED" as const,
          reason: "FB_U6_IDEMPOTENCY_CONFLICT",
        };
      } else if (missing) {
        return {
          status: 503,
          body: {
            error: "UNIT_PORT_ABSENT",
            reason: "submit_adapter_read_result_v1",
          },
        };
      } else {
        throw error;
      }
    }
    if (!recorded.accepted) {
      const reason =
        ("reason" in recorded ? recorded.reason : recorded.error) ?? "";
      if (cameraPortReplay(reason)) {
        const existing = await duty.findCameraDelivery(locationId, raw);
        if (existing) {
          return {
            status: 200,
            body: { ...existing, providerAdapters: true },
          };
        }
      } else {
        return {
          status:
            recorded.error === "UNIT_PORT_REFUSED"
              ? 409
              : recorded.error === "UNIT6_CONNECTION_UNBOUND"
                ? 409
                : 503,
          body: {
            error: recorded.error,
            reason,
          },
        };
      }
    } else {
      lineageId = recorded.lineageId;
    }
  }
  let body: unknown = {};
  if (raw.trim().length > 0) {
    try {
      body = JSON.parse(raw);
    } catch {
      throw new StoreError("UNKNOWN_EVENT");
    }
  }
  const mapped = mapRhombusDelivery(body);
  const alerts = mapped.filter(
    (
      item,
    ): item is {
      source: "CAMERA";
      kind: "PERSON_PRESENT" | "BAD_ACTOR" | "CAMERA_OFFLINE";
      subject: string;
    } => item !== "IGNORE" && item !== "UNKNOWN",
  );
  if (alerts.length === 0 && !mapped.every((item) => item === "IGNORE")) {
    throw new StoreError("UNKNOWN_EVENT");
  }
  const stored = await duty.acceptCameraDelivery(
    locationId,
    raw,
    alerts,
    lineageId,
  );
  return {
    status: stored.created ? 201 : 200,
    body: { ...stored, providerAdapters },
  };
}

async function acceptIngress(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
) {
  const doorbell = pathname.match(/^\/api\/ingress\/v1\/([a-f0-9]{32})$/);
  if (doorbell?.[1]) {
    await acceptDoorbell(req, res, doorbell[1]);
    return;
  }
  const camera = pathname.match(/^\/api\/ingress\/rhombus\/([a-z0-9-]+)$/);
  const events = pathname.match(/^\/api\/ingress\/events\/([a-z0-9-]+)$/);
  const slug = camera?.[1] ?? events?.[1];
  if (!slug) {
    sendJson(res, 404, { error: "NOT_FOUND" });
    return;
  }
  if (!camera) {
    sendJson(res, 409, { error: "EVENT_INTAKE_REQUIRED" });
    req.resume();
    return;
  }
  const raw = await readRaw(req, 65536);
  const received = await receiveRhombus(slug, raw, {
    sharedHeader: header(req, "x-byrdview-ingress"),
    signatureHeader: header(req, "x-rhombus-signature-sha256"),
    timestamp: header(req, "x-rhombus-timestamp"),
    timestampSignature: header(req, "x-rhombus-signature-ts-sha256"),
  });
  sendJson(res, received.status, received.body);
}

async function acceptDoorbell(
  req: IncomingMessage,
  res: ServerResponse,
  connectionId: string,
) {
  const report = (entry: Omit<WebhookLog, "connectionId">) =>
    console.log(webhookLogLine({ connectionId, ...entry }));
  const failed = (error: unknown): never => {
    report({ result: error instanceof StoreError ? error.code : "SERVER" });
    throw error;
  };
  const secretReady =
    (process.env.BYRDVIEW_RHOMBUS_WEBHOOK_SECRET ?? "").length >= 16 ||
    (process.env.BYRDVIEW_INGRESS_SECRET ?? "").length >= 16 ||
    process.env.BYRDVIEW_ENV !== "production";
  if (!secretReady) {
    report({ status: 503, result: "INGRESS_OFF" });
    sendJson(res, 503, { error: "INGRESS_OFF" });
    req.resume();
    return;
  }
  const raw = await readRaw(req, 65536).catch(failed);
  const bytes = Buffer.byteLength(raw);
  const signatureSecret = rhombusSecret();
  const signed = {
    sharedHeader: header(req, "x-byrdview-ingress"),
    signatureHeader: header(req, "x-rhombus-signature-sha256"),
    sha1Header: header(req, "x-rhombus-signature-sha1"),
    timestamp: header(req, "x-rhombus-timestamp"),
    timestampSignature: header(req, "x-rhombus-signature-ts-sha256"),
  };
  const proofInput = {
    ...signed,
    sharedSecret: process.env.BYRDVIEW_INGRESS_SECRET,
    signatureSecret,
    rawBody: raw,
  };
  if (!ingressAllowed(proofInput)) {
    report({
      status: 401,
      result: "BAD_SIGNATURE",
      bytes,
      signatureHeaders: {
        sha256: Boolean(signed.signatureHeader),
        sha1: Boolean(signed.sha1Header),
        timestamp: Boolean(signed.timestamp),
        timestampSignature: Boolean(signed.timestampSignature),
        shared: Boolean(signed.sharedHeader),
      },
    });
    sendJson(res, 401, { error: "BAD_SIGNATURE" });
    return;
  }
  const proof = secretMatches(signed.sharedHeader, process.env.BYRDVIEW_INGRESS_SECRET)
    ? ("shared" as const)
    : signed.signatureHeader &&
        ingressAllowed({ ...proofInput, sha1Header: undefined })
      ? ("sha256" as const)
      : ("sha1" as const);
  let body: unknown = {};
  let parsed = false;
  if (raw.trim().length > 0) {
    try {
      body = JSON.parse(raw);
      parsed = true;
    } catch {
      parsed = false;
    }
  }
  const mapped = parsed ? mapRhombusDelivery(body) : ["UNKNOWN" as const];
  const known = mapped.filter(
    (
      item,
    ): item is {
      source: "CAMERA";
      kind: "PERSON_PRESENT" | "BAD_ACTOR" | "CAMERA_OFFLINE";
      subject: string;
    } => item !== "IGNORE" && item !== "UNKNOWN",
  );
  const event = parsed ? body : undefined;
  const unknownConnection = () => {
    report({
      status: 404,
      result: "UNKNOWN_CONNECTION",
      proof,
      bytes,
      body: event,
    });
    sendJson(res, 404, { error: "UNKNOWN_CONNECTION" });
  };
  const locationId = await duty.doorbellLocation(connectionId).catch(failed);
  if (!locationId) {
    unknownConnection();
    return;
  }
  // A rule firing is filed under the rule's own name. The name comes from the
  // camera vendor when lookups are on, and from the last known name otherwise.
  const facts = parsed ? cameraFacts(body) : null;
  const camera = isCameraUuid(facts?.deviceUuid) ? facts?.deviceUuid : null;
  const names =
    cameraNames && facts && (facts.ruleUuid || camera)
      ? await cameraNames.lookup(facts.ruleUuid, camera ?? null)
      : { rule: null, camera: null };
  const ruleProblem =
    facts?.shape === "RULE" && facts.ruleUuid
      ? await duty
          .cameraRuleProblem(locationId, facts.ruleUuid, names.rule)
          .catch(failed)
      : null;
  const ruleName = ruleProblem?.name ?? names.rule;
  const alerts: DeliveredAlert[] = [
    ...(ruleProblem && facts?.ruleUuid
      ? [
          {
            source: "CAMERA" as const,
            kind: ruleProblem.code,
            subject: facts.deviceUuid ?? facts.ruleUuid,
            label: ruleLabel(ruleProblem.name, names.camera),
          },
        ]
      : []),
    // The rule's report already covers a plain person sighting from the same
    // firing. A safety alert or a camera going offline is still filed on its own.
    ...(ruleProblem
      ? known.filter((alert) => alert.kind !== "PERSON_PRESENT")
      : known
    ).map((alert) => {
      // Name the camera only when the name that was looked up is this alert's camera.
      const label =
        camera && cameraBase(alert.subject) === cameraBase(camera)
          ? cameraAlertLabel(alert.kind, names.camera)
          : null;
      return label ? { ...alert, label } : alert;
    }),
  ];
  const recognized =
    parsed && (alerts.length > 0 || mapped.every((item) => item === "IGNORE"));
  const stored = await duty
    .acceptDoorbell(
      connectionId,
      raw,
      proof,
      alerts,
      recognized,
      facts ? { ...facts, ruleName, cameraName: names.camera } : null,
    )
    .catch(failed);
  if (!stored) {
    unknownConnection();
    return;
  }
  report({
    status: stored.created ? 201 : 200,
    result: stored.duplicate
      ? "DUPLICATE"
      : stored.captured
        ? "STORED_UNRECOGNIZED"
        : stored.created
          ? "ISSUE_OPENED"
          : alerts.length > 0
            ? "JOINED_OPEN_ISSUE"
            : "IGNORED",
    proof,
    bytes,
    alerts: alerts.map((alert) => alert.kind),
    body: event,
    ruleName,
    cameraName: names.camera,
  });
  sendJson(res, stored.created ? 201 : 200, {
    duplicate: stored.duplicate,
    captured: stored.captured,
    created: stored.created,
    issues: stored.issues,
    certified: false,
    watching: "unknown",
  });
  describeLater(stored.eventId, facts);
}

async function createStoreRecord(req: IncomingMessage, res: ServerResponse) {
  const secret = process.env.BYRDVIEW_PROVISION_SECRET;
  if (!secret || secret.length < 16) {
    sendJson(res, 503, { error: "PROVISION_OFF" });
    return;
  }
  if (!secretMatches(header(req, "x-byrdview-provision"), secret)) {
    sendJson(res, 401, { error: "BAD_SIGNATURE" });
    return;
  }
  const created = await duty.createLocation(
    parseStoreDraft(await readBody(req)),
  );
  sendJson(res, 201, created);
}

function fields(body: unknown) {
  if (typeof body !== "object" || body === null) return {};
  return body as Record<string, unknown>;
}

function stringField(body: Record<string, unknown>, key: string) {
  const value = body[key];
  return typeof value === "string" ? value : null;
}

function homeFor(desks: readonly string[]) {
  if (desks.includes("OWNER")) return "/owner";
  if (desks.includes("MANAGER")) return "/owner/freebyrd";
  if (desks.includes("SERVICE")) return "/owner/customer-service";
  return "/sign-in";
}

/** R1 owner route shell. Each address serves the desk that already does that job. */
function ownerPage(pathname: string): {
  file: string;
  desk: "OWNER" | "MANAGER" | "SERVICE";
} | null {
  const pages: Record<string, { file: string; desk: "OWNER" | "MANAGER" | "SERVICE" }> = {
    "/owner": { file: "owner.html", desk: "OWNER" },
    "/owner/open-work": { file: "open-work.html", desk: "OWNER" },
    "/owner/locations": { file: "stores.html", desk: "OWNER" },
    "/owner/customer-service": { file: "service.html", desk: "SERVICE" },
    "/owner/visitor-management": { file: "access.html", desk: "OWNER" },
    "/owner/reports": { file: "insights.html", desk: "OWNER" },
    "/owner/activity": { file: "activity.html", desk: "OWNER" },
    "/owner/freebyrd": { file: "manager.html", desk: "MANAGER" },
    "/owner/integrations": { file: "connections.html", desk: "OWNER" },
    "/owner/rules-authority": { file: "rules.html", desk: "OWNER" },
    "/owner/users-permissions": { file: "team.html", desk: "OWNER" },
    "/owner/settings": { file: "configure.html", desk: "OWNER" },
    "/owner/questions": { file: "questions.html", desk: "OWNER" },
    "/owner/readiness": { file: "readiness.html", desk: "OWNER" },
    "/owner/decisions": { file: "decisions.html", desk: "OWNER" },
    "/owner/scorecard": { file: "scorecard.html", desk: "OWNER" },
  };
  const exact = pages[pathname];
  if (exact) return exact;
  if (
    /^\/owner\/open-work\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      pathname,
    )
  ) {
    return { file: "open-work.html", desk: "OWNER" };
  }
  if (/^\/owner\/locations\/[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(pathname)) {
    return { file: "stores.html", desk: "OWNER" };
  }
  return null;
}

const CAMERA_PICTURE_PATH =
  /^\/api\/camera\/events\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/picture$/;

function deskFor(pathname: string) {
  const planned = ownerPage(pathname);
  if (planned) return planned.desk;
  if (
    pathname === "/" ||
    pathname === "/configure" ||
    pathname === "/intake" ||
    pathname === "/camera" ||
    pathname === "/team" ||
    pathname === "/access" ||
    pathname === "/rules" ||
    pathname === "/connections" ||
    pathname === "/questions" ||
    pathname === "/open-work" ||
    pathname === "/readiness" ||
    pathname === "/activity" ||
    pathname === "/insights" ||
    pathname === "/stores" ||
    pathname === "/api/insights" ||
    pathname === "/api/stores/portfolio" ||
    pathname === "/api/settings" ||
    pathname === "/api/store/business" ||
    pathname === "/api/decisions" ||
    pathname === "/api/catalog" ||
    pathname === "/api/selections" ||
    pathname === "/api/events" ||
    pathname === "/api/faults" ||
    pathname === "/api/seams" ||
    pathname === "/api/integrations" ||
    pathname === "/api/outbox" ||
    pathname === "/api/brief" ||
    pathname === "/api/mock-world" ||
    pathname === "/api/mock-world/advance" ||
    /^\/api\/mock\/(cards|machines|wdf|phone|text)$/.test(pathname) ||
    pathname === "/api/door" ||
    pathname === "/api/users" ||
    /^\/api\/users\/[^/]+(\/desks)?$/.test(pathname) ||
    pathname === "/api/machines" ||
    pathname === "/api/audit" ||
    pathname === "/api/audit.csv" ||
    pathname === "/api/questions/drafts" ||
    pathname === "/api/questions/approve" ||
    pathname === "/api/camera/ingress" ||
    pathname === "/api/camera/events" ||
    CAMERA_PICTURE_PATH.test(pathname) ||
    (/^\/api\/situations\//.test(pathname) &&
      !/^\/api\/situations\/[^/]+\/refund-submitted$/.test(pathname)) ||
    /^\/api\/machines\//.test(pathname)
  )
    return "OWNER";
  if (pathname === "/manager" || pathname.startsWith("/api/manager/"))
    return "MANAGER";
  if (pathname === "/service" || pathname.startsWith("/api/service/"))
    return "SERVICE";
  if (pathname === "/api/mock/refund") return "SERVICE";
  if (/^\/api\/situations\/[^/]+\/refund-submitted$/.test(pathname))
    return "SERVICE";
  if (pathname === "/api/follow") return "FLOOR";
  // Assigned work is reached from the Owner desk and the Virtual GM desk.
  if (pathname.startsWith("/api/work/")) return "FLOOR";
  return null;
}

function account(req: IncomingMessage) {
  const token = readCookie(req.headers.cookie, "byrd_session");
  if (!token) return null;
  return readSession(token, secret);
}

function visitorSession(req: IncomingMessage) {
  const token = readCookie(req.headers.cookie, "byrd_visitor");
  if (!token) return null;
  return readVisitor(token, secret);
}

async function canReadTalk(req: IncomingMessage, token: string) {
  const party = await duty.talkParty(token);
  if (!party) return false;
  const session = account(req);
  if (session?.locationId === party.locationId) return true;
  const person = visitorSession(req);
  if (!person || !party.visitorId || person.visitorId !== party.visitorId)
    return false;
  return Boolean(
    visitorPass(person, party.slug) ||
    (party.publicId && visitorPass(person, party.publicId)),
  );
}

export function createOwnerServer() {
  return createServer((req, res) => {
    void handle(req, res);
  });
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const method = req.method ?? "GET";
  try {
    if (method === "GET" && url.pathname === "/health") {
      sendJson(res, 200, { ok: true });
      return;
    }
    if (url.pathname.startsWith("/__test")) {
      if (!testMode()) {
        sendJson(res, 404, { error: "NOT_FOUND" });
        return;
      }
      await handleTestControl(req, res, method, url, {
        readBody,
        sendJson,
        sendEmpty,
        staffCookie: (personId) => {
          const claims = claimsFor(personId);
          if (!claims) return null;
          return sessionCookie(sealSession(claims, localSecret()), secure);
        },
      });
      return;
    }
    const ingress = url.pathname.startsWith("/api/ingress/");
    if (method !== "GET" && method !== "HEAD" && !ingress && !sameOrigin(req)) {
      if (url.pathname.startsWith("/api/v1/")) {
        sendJson(res, 403, {
          error: {
            code: "CSRF_REJECTED",
            message: "The request origin was rejected.",
            correlationId: randomUUID(),
          },
        });
        return;
      }
      sendJson(res, 403, { error: "BAD_ORIGIN" });
      return;
    }
    const doorbell = url.pathname.match(/^\/ingress\/v1\/([a-f0-9]{32})$/);
    if (method === "POST" && doorbell?.[1] && testMode()) {
      const raw = await readRaw(req);
      const signature = req.headers["x-rhombus-signature-sha1"];
      const accepted = acceptCamera(
        doorbell[1],
        raw,
        typeof signature === "string" ? signature : "",
      );
      if (accepted.status === 202) {
        sendJson(res, 202, accepted.body);
        return;
      }
      sendJson(res, accepted.status, {
        error: {
          code: accepted.code,
          message: "The delivery was rejected.",
          correlationId: randomUUID(),
        },
      });
      return;
    }
    if (url.pathname.startsWith("/api/v1/")) {
      await handleApiV1(req, res, method, url, {
        readBody,
        sendJson,
        sendEmpty,
        staff: (incoming) => {
          const token = readCookie(incoming.headers.cookie, "byrd_session");
          return token ? readSession(token, localSecret()) : null;
        },
        customerId: (incoming) => {
          const token = readCookie(incoming.headers.cookie, "byrd_visitor");
          if (!token) return null;
          return readVisitor(token, localSecret())?.visitorId ?? null;
        },
        sealCustomer: (visitorId, publicId) =>
          visitorCookie(
            sealVisitor(
              visitorId,
              localSecret(),
              {
                until: Date.now() + 12 * 60 * 60 * 1000,
                by: "register",
                slug: publicId,
              },
            ),
            secure,
          ),
        clearCustomer: () => clearVisitorCookie(secure),
      });
      return;
    }
    if (method === "POST" && ingress) {
      await acceptIngress(req, res, url.pathname);
      return;
    }
    if (method === "POST" && url.pathname === "/api/stores") {
      await createStoreRecord(req, res);
      return;
    }
    if (method === "GET" && url.pathname === "/assets.css") {
      sendFile(res, "assets.css", "text/css; charset=utf-8");
      return;
    }
    if (
      method === "GET" &&
      [
        "/web.js",
        "/duty.js",
        "/configure.js",
        "/intake.js",
        "/camera.js",
        "/talk.js",
        "/sign.js",
        "/register.js",
        "/onboard.js",
        "/team.js",
        "/service.js",
        "/customer.js",
        "/manager.js",
        "/access.js",
        "/rules.js",
        "/connections.js",
        "/questions.js",
        "/open-work.js",
        "/readiness.js",
        "/activity.js",
        "/insights.js",
        "/stores.js",
        "/platform.js",
        "/help.js",
        "/decisions.js",
        "/scorecard.js",
      ].includes(url.pathname)
    ) {
      sendFile(res, url.pathname.slice(1), "text/javascript; charset=utf-8");
      return;
    }
    const session = account(req);
    const signedIn = session?.locationId ?? null;
    if (method === "GET" && url.pathname === "/sign-in") {
      if (signedIn || session) {
        res.writeHead(302, headers({ location: signedIn ? "/owner" : "/onboard" }));
        res.end();
        return;
      }
      sendHtml(res, "sign-in.html");
      return;
    }
    if (method === "GET" && url.pathname === "/register") {
      if (session) {
        res.writeHead(302, headers({ location: signedIn ? "/owner" : "/onboard" }));
        res.end();
        return;
      }
      sendHtml(res, "register.html");
      return;
    }
    if (method === "GET" && url.pathname === "/add-store") {
      if (!session || session.accountKind !== "OPERATOR") {
        res.writeHead(302, headers({ location: session ? "/" : "/sign-in" }));
        res.end();
        return;
      }
      sendHtml(res, "onboard.html");
      return;
    }
    if (method === "GET" && url.pathname === "/onboard") {
      if (!session) {
        res.writeHead(302, headers({ location: "/sign-in" }));
        res.end();
        return;
      }
      if (signedIn) {
        res.writeHead(302, headers({ location: "/owner" }));
        res.end();
        return;
      }
      sendHtml(res, "onboard.html");
      return;
    }
    const deskPage = url.pathname.match(
      /^\/desk\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
    );
    if (method === "GET" && deskPage) {
      if (!signedIn) {
        res.writeHead(302, headers({ location: "/sign-in" }));
        res.end();
        return;
      }
      sendHtml(res, "talk.html");
      return;
    }
    const talkPage = url.pathname.match(/^\/talk\/([a-f0-9]{32})$/);
    if (method === "GET" && talkPage?.[1]) {
      sendHtml(res, "talk.html");
      return;
    }
    if (method === "POST" && url.pathname === "/api/register") {
      const ip = clientAddress(req);
      if (!(await bus.allowSignIn(ip))) {
        sendJson(res, 429, { error: "TOO_MANY_ATTEMPTS" });
        return;
      }
      const body = await readBody(req);
      const created = await duty.registerOperator(fields(body));
      sendJson(
        res,
        201,
        { name: created.displayName, next: "/onboard" },
        {
          "set-cookie": sessionCookie(
            sealSession(
              {
                tenantId: created.tenantId,
                principalId: created.principalId,
                locationId: null,
                accountKind: "OPERATOR",
              },
              secret,
            ),
            secure,
          ),
        },
      );
      return;
    }
    if (method === "POST" && url.pathname === "/api/onboarding/store") {
      if (!session) {
        sendJson(res, 401, { error: "SIGN_IN" });
        return;
      }
      const created = await duty.onboardStore(
        session,
        fields(await readBody(req)),
      );
      const ports = localPortPool();
      if (ports) {
        try {
          await linkStore(ports, {
            tenantId: session.tenantId,
            principalId: session.principalId,
            locationId: created.id,
          });
        } catch (error) {
          const missing =
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            (error.code === "42883" ||
              error.code === "42P01" ||
              error.code === "3F000");
          if (!missing) throw error;
        }
      }
      sendJson(
        res,
        201,
        { name: created.name, next: "/owner/readiness" },
        {
          "set-cookie": sessionCookie(
            sealSession(
              {
                tenantId: session.tenantId,
                principalId: session.principalId,
                locationId: session.locationId ?? created.id,
                accountKind: session.accountKind,
              },
              secret,
            ),
            secure,
          ),
        },
      );
      return;
    }
    if (method === "POST" && url.pathname === "/api/session") {
      const ip = clientAddress(req);
      if (!(await bus.allowSignIn(ip))) {
        sendJson(res, 429, { error: "TOO_MANY_ATTEMPTS" });
        return;
      }
      const body = fields(await readBody(req));
      const person = await duty.login(body.email, body.password);
      if (!person || !person.member) {
        // A removed person gets the same answer as a wrong password.
        sendJson(res, 401, { error: "BAD_ACCOUNT" });
        return;
      }
      if (
        person.accountKind === "STAFF" &&
        person.locationId &&
        (
          await duty.desksFor({
            locationId: person.locationId,
            principalId: person.principalId,
            accountKind: person.accountKind,
          })
        ).length === 0
      ) {
        // Removed from the store: same answer as a wrong password.
        sendJson(res, 401, { error: "BAD_ACCOUNT" });
        return;
      }
      sendJson(
        res,
        200,
        {
          name: person.displayName,
          next: person.locationId
            ? homeFor(
                await duty.desksFor({
                  locationId: person.locationId,
                  principalId: person.principalId,
                  accountKind: person.accountKind,
                }),
              )
            : "/onboard",
        },
        {
          "set-cookie": sessionCookie(
            sealSession(
              {
                tenantId: person.tenantId,
                principalId: person.principalId,
                locationId: person.locationId,
                accountKind: person.accountKind,
              },
              secret,
            ),
            secure,
          ),
        },
      );
      return;
    }
    if (method === "GET" && url.pathname === "/api/stores/mine") {
      if (!session) {
        sendJson(res, 401, { error: "SIGN_IN" });
        return;
      }
      sendJson(res, 200, {
        accountKind: session.accountKind,
        currentId: session.locationId,
        stores: await duty.listStores(session),
      });
      return;
    }
    if (method === "POST" && url.pathname === "/api/session/store") {
      if (!session) {
        sendJson(res, 401, { error: "SIGN_IN" });
        return;
      }
      const locationId = stringField(fields(await readBody(req)), "locationId");
      if (!locationId) throw new StoreError("BAD_ACCOUNT");
      const store = await duty.rememberStore(session, locationId);
      if (!store) {
        sendJson(res, 403, { error: "BAD_ACCOUNT" });
        return;
      }
      sendJson(
        res,
        200,
        {
          name: store.name,
          next: homeFor(
            await duty.desksFor({
              locationId: store.id,
              principalId: session.principalId,
              accountKind: session.accountKind,
            }),
          ),
        },
        {
          "set-cookie": sessionCookie(
            sealSession(
              {
                tenantId: session.tenantId,
                principalId: session.principalId,
                locationId: store.id,
                accountKind: session.accountKind,
              },
              secret,
            ),
            secure,
          ),
        },
      );
      return;
    }
    if (method === "DELETE" && url.pathname === "/api/session") {
      sendJson(res, 200, { ok: true }, { "set-cookie": clearCookie(secure) });
      return;
    }
    const talkToken = url.pathname.match(/^\/api\/talk\/([a-f0-9]{32})$/);
    if (talkToken?.[1] && method === "GET") {
      if (!(await canReadTalk(req, talkToken[1]))) {
        sendJson(res, 401, { error: "CUSTOMER_REQUIRED" });
        return;
      }
      sendJson(res, 200, await duty.readTalk(talkToken[1]));
      return;
    }
    if (talkToken?.[1] && method === "POST") {
      if (!(await canReadTalk(req, talkToken[1]))) {
        sendJson(res, 401, { error: "CUSTOMER_REQUIRED" });
        return;
      }
      const body = await readBody(req);
      const text =
        typeof body === "object" &&
        body !== null &&
        "text" in body &&
        typeof body.text === "string"
          ? body.text
          : "";
      sendJson(res, 200, await duty.reply(talkToken[1], text));
      return;
    }
    const talkStream = url.pathname.match(
      /^\/api\/stream\/talk\/([a-f0-9]{32})$/,
    );
    if (talkStream?.[1] && method === "GET") {
      if (!(await canReadTalk(req, talkStream[1]))) {
        sendJson(res, 401, { error: "CUSTOMER_REQUIRED" });
        return;
      }
      await duty.readTalk(talkStream[1]);
      await stream(req, res, talkChannel(talkStream[1]));
      return;
    }
    const placePage = url.pathname.match(/^\/s\/([a-z0-9]+(?:-[a-z0-9]+)*)$/);
    if (method === "GET" && placePage?.[1]) {
      if (!(await duty.knownPlace(placePage[1]))) {
        sendHtml(res, "customer.html", 404);
        return;
      }
      sendHtml(res, "customer.html");
      return;
    }
    if (
      method === "GET" &&
      (url.pathname === "/help" || url.pathname === "/access")
    ) {
      sendHtml(res, "help.html");
      return;
    }
    const arrive = url.pathname.match(
      /^\/access\/([a-z0-9]+(?:-[a-z0-9]+)*)$/,
    );
    if (method === "GET" && arrive?.[1]) {
      if (!(await duty.knownPlace(arrive[1]))) {
        sendHtml(res, "customer.html", 404);
        return;
      }
      sendHtml(res, "customer.html");
      return;
    }
    const placeMe = url.pathname.match(
      /^\/api\/places\/([a-z0-9]+(?:-[a-z0-9]+)*)\/me$/,
    );
    if (placeMe?.[1] && method === "GET") {
      const person = visitorSession(req);
      if (!person) {
        sendJson(res, 200, { registered: false });
        return;
      }
      const here = await duty.visitorHere(placeMe[1], person.visitorId);
      if (!here) {
        sendJson(
          res,
          200,
          { registered: false },
          { "set-cookie": clearVisitorCookie(secure) },
        );
        return;
      }
      const pass = visitorPass(person, placeMe[1]);
      if (!pass) {
        const pending = await duty.prepareReturn(placeMe[1], person.visitorId);
        sendJson(res, 200, {
          registered: true,
          door: "verify",
          code: pending?.code ?? null,
          codeDelivery: pending?.codeDelivery ?? "page",
          lockMoved: false,
        });
        return;
      }
      sendJson(res, 200, {
        registered: true,
        name: here.name,
        door: pass === "door" ? "recognized" : "registered",
        lockMoved: false,
        openReports:
          pass === "door"
            ? await duty.openVisits(placeMe[1], person.visitorId)
            : [],
      });
      return;
    }
    if (placeMe?.[1] && method === "DELETE") {
      sendJson(
        res,
        200,
        { ok: true },
        { "set-cookie": clearVisitorCookie(secure) },
      );
      return;
    }
    const placeRegister = url.pathname.match(
      /^\/api\/places\/([a-z0-9]+(?:-[a-z0-9]+)*)\/register$/,
    );
    if (placeRegister?.[1] && method === "POST") {
      if (!(await bus.allowVisit(clientAddress(req)))) {
        sendJson(res, 429, { error: "TOO_MANY_ATTEMPTS" });
        return;
      }
      const draft = parseVisitor(await readBody(req));
      if (!draft) {
        sendJson(res, 400, { error: "BAD_VISITOR" });
        return;
      }
      if (!(await bus.allowVisit(`phone:${draft.phone}`))) {
        sendJson(res, 429, { error: "TOO_MANY_ATTEMPTS" });
        return;
      }
      const saved = await duty.registerVisitor(placeRegister[1], draft);
      if (!saved) {
        sendJson(res, 404, { error: "UNKNOWN_STORE" });
        return;
      }
      sendJson(
        res,
        saved.created ? 201 : 200,
        {
          registered: true,
          ...(saved.door === "verify"
            ? { code: saved.code, codeDelivery: saved.codeDelivery }
            : { name: saved.name }),
          door: saved.door,
          lockMoved: saved.lockMoved,
        },
        {
          "set-cookie": visitorCookie(
            sealVisitor(
              saved.visitorId,
              secret,
              saved.created
                ? {
                    until: Date.now() + DOOR_WINDOW_MS,
                    by: "register",
                    slug: placeRegister[1],
                  }
                : null,
            ),
            secure,
          ),
        },
      );
      return;
    }
    const placeVerify = url.pathname.match(
      /^\/api\/places\/([a-z0-9]+(?:-[a-z0-9]+)*)\/verify$/,
    );
    if (placeVerify?.[1] && method === "POST") {
      const person = visitorSession(req);
      if (!person) {
        sendJson(res, 401, { error: "CUSTOMER_REQUIRED" });
        return;
      }
      if (!(await bus.allowVisit(clientAddress(req)))) {
        sendJson(res, 429, { error: "TOO_MANY_ATTEMPTS" });
        return;
      }
      const body = fields(await readBody(req));
      const code = stringField(body, "code");
      if (!code || !/^[0-9]{6}$/.test(code)) {
        sendJson(res, 400, { error: "BAD_CODE" });
        return;
      }
      const accepted = await duty.acceptReturnCode(
        placeVerify[1],
        person.visitorId,
        code,
      );
      if (!accepted) {
        sendJson(res, 400, { error: "BAD_CODE" });
        return;
      }
      sendJson(res, 200, {
        registered: true,
        name: accepted.name,
        door: accepted.door,
        lockMoved: accepted.lockMoved,
      });
      return;
    }
    const placeDoor = url.pathname.match(
      /^\/api\/places\/([a-z0-9]+(?:-[a-z0-9]+)*)\/door$/,
    );
    if (placeDoor?.[1] && method === "POST") {
      const person = visitorSession(req);
      if (!person) {
        sendJson(res, 401, { error: "CUSTOMER_REQUIRED" });
        return;
      }
      if (!(await bus.allowVisit(clientAddress(req)))) {
        sendJson(res, 429, { error: "TOO_MANY_ATTEMPTS" });
        return;
      }
      // Authorize the phone first. Only then ask Rhombus, and only once per visit window.
      const allowed = await duty.authorizeDoor(placeDoor[1], person.visitorId);
      if (!allowed) {
        sendJson(
          res,
          401,
          { error: "CUSTOMER_REQUIRED" },
          { "set-cookie": clearVisitorCookie(secure) },
        );
        return;
      }
      const already = await duty.recentDoorUnlock(
        placeDoor[1],
        person.visitorId,
      );
      const unlock = already
        ? {
            outcome: "NOT_SENT" as const,
            detail:
              "Unlock was already asked in this visit. The lock was not asked again.",
          }
        : await askDoorUnlock();
      const seen = await duty.recognizeDoor(
        placeDoor[1],
        person.visitorId,
        unlock,
      );
      if (!seen) {
        sendJson(
          res,
          401,
          { error: "CUSTOMER_REQUIRED" },
          { "set-cookie": clearVisitorCookie(secure) },
        );
        return;
      }
      sendJson(
        res,
        200,
        {
          registered: true,
          name: seen.name,
          door: "recognized",
          unlock: seen.unlock,
          unlockDetail: seen.unlockDetail,
          lockMoved: false,
          openReports: await duty.openVisits(placeDoor[1], person.visitorId),
        },
        {
          "set-cookie": visitorCookie(
            sealVisitor(person.visitorId, secret, {
              until: Date.now() + DOOR_WINDOW_MS,
              by: "door",
              slug: placeDoor[1],
            }),
            secure,
          ),
        },
      );
      return;
    }
    const placeApi = url.pathname.match(
      /^\/api\/places\/([a-z0-9]+(?:-[a-z0-9]+)*)$/,
    );
    if (placeApi?.[1] && method === "GET") {
      const card = await duty.placeCard(placeApi[1]);
      if (!card) {
        sendJson(res, 404, { error: "UNKNOWN_STORE" });
        return;
      }
      sendJson(res, 200, card);
      return;
    }
    const reportApi = url.pathname.match(
      /^\/api\/places\/([a-z0-9]+(?:-[a-z0-9]+)*)\/reports$/,
    );
    if (reportApi?.[1] && method === "POST") {
      const person = visitorSession(req);
      if (!person) {
        sendJson(res, 401, { error: "CUSTOMER_REQUIRED" });
        return;
      }
      const here = await duty.visitorHere(reportApi[1], person.visitorId);
      if (!here) {
        sendJson(res, 401, { error: "CUSTOMER_REQUIRED" });
        return;
      }
      if (!(await bus.allowVisit(clientAddress(req)))) {
        sendJson(res, 429, { error: "TOO_MANY_ATTEMPTS" });
        return;
      }
      const report = parseVisit(await readBody(req));
      const passed = Boolean(visitorPass(person, reportApi[1]));
      // A registered customer stuck outside may ask for help before the door
      // check. Every other report still needs the check.
      if (!passed && report?.kind !== "ACCESS_HELP") {
        sendJson(res, 401, { error: "CUSTOMER_REQUIRED" });
        return;
      }
      if (!report) {
        sendJson(res, 400, { error: "BAD_REPORT" });
        return;
      }
      const opened = await duty.reportVisit(
        reportApi[1],
        report,
        person.visitorId,
      );
      if (!opened) {
        sendJson(res, 404, { error: "UNKNOWN_STORE" });
        return;
      }
      if (!passed) {
        // The thread stays closed to this browser until the code is entered.
        sendJson(res, opened.created ? 201 : 200, {
          created: opened.created,
          path: null,
          recorded: true,
          lockMoved: false,
        });
        return;
      }
      sendJson(res, opened.created ? 201 : 200, opened);
      return;
    }
    if (method === "GET" && url.pathname === "/platform") {
      sendHtml(res, "platform.html");
      return;
    }
    if (
      (method === "POST" || method === "DELETE") &&
      url.pathname === "/api/platform/session"
    ) {
      if (method === "DELETE") {
        sendJson(
          res,
          200,
          { ok: true },
          { "set-cookie": clearPlatformCookie(secure) },
        );
        return;
      }
      if (!(await bus.allowPlatform(clientAddress(req)))) {
        sendJson(res, 429, { error: "TOO_MANY_ATTEMPTS" });
        return;
      }
      const body = await readBody(req);
      const given =
        body &&
        typeof body === "object" &&
        "key" in body &&
        typeof body.key === "string"
          ? body.key
          : "";
      const matched = matchPlatformKey(given);
      if (matched === "unset") {
        sendJson(res, 409, { error: "KEY_UNSET" });
        return;
      }
      if (matched !== "yes") {
        sendJson(res, 401, { error: "KEY" });
        return;
      }
      sendJson(
        res,
        200,
        { ok: true },
        { "set-cookie": platformCookie(sealPlatform(secret), secure) },
      );
      return;
    }
    if (method === "GET" && url.pathname === "/api/platform/overview") {
      const token = readCookie(req.headers.cookie, "byrd_platform");
      if (!token || !readPlatform(token, secret)) {
        sendJson(res, 401, { error: "PLATFORM" });
        return;
      }
      sendJson(res, 200, await duty.platformOverview());
      return;
    }
    if (!signedIn) {
      const page =
        method === "GET" &&
        (url.pathname === "/" ||
          url.pathname === "/configure" ||
          url.pathname === "/intake" ||
          url.pathname === "/camera" ||
          url.pathname === "/team" ||
          url.pathname === "/service" ||
          url.pathname === "/manager" ||
          url.pathname === "/access" ||
          url.pathname === "/rules" ||
          url.pathname === "/connections" ||
          url.pathname === "/questions" ||
          url.pathname === "/open-work" ||
          url.pathname === "/readiness" ||
          url.pathname === "/activity" ||
          url.pathname === "/insights" ||
          url.pathname === "/stores" ||
          ownerPage(url.pathname) !== null);
      if (page) {
        res.writeHead(
          302,
          headers({ location: session ? "/onboard" : "/sign-in" }),
        );
        res.end();
        return;
      }
      sendJson(res, 401, { error: "SIGN_IN" });
      return;
    }
    if (!session) {
      sendJson(res, 401, { error: "SIGN_IN" });
      return;
    }
    const desks = await duty.desksFor(session);
    if (desks.length === 0) {
      // A removed person's cookie stops working on the next request.
      if (method === "GET" && !url.pathname.startsWith("/api/")) {
        res.writeHead(
          302,
          headers({ location: "/sign-in", "set-cookie": clearCookie(secure) }),
        );
        res.end();
        return;
      }
      sendJson(
        res,
        401,
        { error: "SIGN_IN" },
        { "set-cookie": clearCookie(secure) },
      );
      return;
    }
    if (method === "GET" && url.pathname === "/api/session/desks") {
      sendJson(res, 200, {
        desks,
        home: homeFor(desks),
        accountKind: session.accountKind,
        principalId: session.principalId,
      });
      return;
    }
    const needed = deskFor(url.pathname);
    if (
      (needed === "FLOOR" &&
        !desks.includes("OWNER") &&
        !desks.includes("MANAGER")) ||
      (needed && needed !== "FLOOR" && !desks.includes(needed))
    ) {
      if (method === "GET" && !url.pathname.startsWith("/api/")) {
        res.writeHead(302, headers({ location: homeFor(desks) }));
        res.end();
        return;
      }
      sendJson(res, 403, { error: "DESK" });
      return;
    }
    const planned = method === "GET" ? ownerPage(url.pathname) : null;
    if (planned) {
      sendHtml(res, planned.file);
      return;
    }
    if (method === "GET" && url.pathname === "/team") {
      sendHtml(res, "team.html");
      return;
    }
    if (method === "GET" && url.pathname === "/service") {
      sendHtml(res, "service.html");
      return;
    }
    if (method === "GET" && url.pathname === "/manager") {
      sendHtml(res, "manager.html");
      return;
    }
    if (method === "GET" && url.pathname === "/rules") {
      sendHtml(res, "rules.html");
      return;
    }
    if (method === "GET" && url.pathname === "/connections") {
      sendHtml(res, "connections.html");
      return;
    }
    if (method === "GET" && url.pathname === "/questions") {
      sendHtml(res, "questions.html");
      return;
    }
    if (method === "GET" && url.pathname === "/open-work") {
      sendHtml(res, "open-work.html");
      return;
    }
    if (method === "GET" && url.pathname === "/readiness") {
      sendHtml(res, "readiness.html");
      return;
    }
    if (method === "GET" && url.pathname === "/activity") {
      sendHtml(res, "activity.html");
      return;
    }
    if (method === "GET" && url.pathname === "/insights") {
      sendHtml(res, "insights.html");
      return;
    }
    if (method === "GET" && url.pathname === "/stores") {
      sendHtml(res, "stores.html");
      return;
    }
    if (method === "GET" && url.pathname === "/api/follow") {
      sendJson(res, 200, { items: await duty.listFollow(signedIn) });
      return;
    }
    if (method === "GET" && url.pathname === "/api/integrations") {
      sendJson(res, 200, await duty.listIntegrations(signedIn));
      return;
    }
    if (method === "GET" && url.pathname === "/api/seams") {
      sendJson(res, 200, await duty.listSeams(signedIn));
      return;
    }
    if (method === "POST" && url.pathname === "/api/seams") {
      const update = parseSeamUpdate(await readBody(req));
      if (!update) throw new StoreError("BAD_SETTINGS");
      sendJson(
        res,
        200,
        await duty.setSeam(signedIn, update.seam, update.state),
      );
      return;
    }
    if (method === "POST" && url.pathname === "/api/service/messages") {
      const message = parseServiceLine(await readBody(req));
      if (!message) throw new StoreError("BAD_SETTINGS");
      sendJson(
        res,
        201,
        await duty.postServiceMessage(
          signedIn,
          message.situationId,
          message.text,
        ),
      );
      return;
    }
    const mockCall = url.pathname.match(
      /^\/api\/mock\/(cards|machines|wdf|phone|text|payments)$/,
    );
    if (method === "GET" && url.pathname === "/api/brief") {
      sendJson(res, 200, await duty.readBrief(signedIn));
      return;
    }
    if (method === "POST" && url.pathname === "/api/brief") {
      if (session.accountKind !== "OPERATOR") {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      await duty.writeBrief(signedIn, true);
      sendJson(res, 201, await duty.readBrief(signedIn));
      return;
    }
    if (method === "POST" && url.pathname === "/api/work/check") {
      sendJson(res, 200, await duty.checkWork(signedIn));
      return;
    }
    const work = url.pathname.match(
      /^\/api\/work\/([^/]+)\/(assign|accept|report)$/,
    );
    if (method === "POST" && work?.[1] && work[2]) {
      const situationId = decodeURIComponent(work[1]);
      const body = fields(await readBody(req));
      const who = {
        principalId: session.principalId,
        accountKind: session.accountKind,
      };
      if (work[2] === "assign") {
        if (session.accountKind !== "OPERATOR") {
          sendJson(res, 403, { error: "NOT_OPERATOR" });
          return;
        }
        sendJson(
          res,
          201,
          await duty.assignWork(
            signedIn,
            situationId,
            typeof body.to === "string" ? body.to : undefined,
          ),
        );
        return;
      }
      if (work[2] === "accept") {
        sendJson(res, 200, await duty.acceptWork(signedIn, situationId, who));
        return;
      }
      if (body.outcome !== "DONE" && body.outcome !== "COULD_NOT_FIX") {
        sendJson(res, 400, { error: "BAD_SETTINGS" });
        return;
      }
      sendJson(
        res,
        200,
        await duty.reportWork(signedIn, situationId, who, body.outcome, body.note),
      );
      return;
    }
    if (method === "GET" && url.pathname === "/api/outbox") {
      sendJson(
        res,
        200,
        await duty.listOutbox(signedIn, session.accountKind === "OPERATOR"),
      );
      return;
    }
    if (method === "GET" && url.pathname === "/api/mock-world") {
      sendJson(res, 200, await duty.mockWorld(signedIn));
      return;
    }
    if (method === "POST" && url.pathname === "/api/mock-world") {
      if (session.accountKind !== "OPERATOR") {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      const body = fields(await readBody(req));
      if (typeof body.on !== "boolean") {
        sendJson(res, 400, { error: "BAD_SETTINGS" });
        return;
      }
      sendJson(res, 200, await duty.setMockWorld(signedIn, body.on));
      return;
    }
    if (method === "POST" && url.pathname === "/api/mock-world/advance") {
      if (session.accountKind !== "OPERATOR") {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      const body = fields(await readBody(req));
      sendJson(
        res,
        200,
        await duty.advanceMockWorld(signedIn, Number(body.hours)),
      );
      return;
    }
    if (method === "POST" && url.pathname === "/api/mock/retry") {
      if (session.accountKind !== "OPERATOR") {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      sendJson(res, 200, await duty.retryMocks(signedIn));
      return;
    }
    if (method === "POST" && mockCall?.[1] && mockCall[1] !== "refund") {
      if (mockCall[1] === "payments") {
        sendJson(res, 409, { error: "MOCK_NEEDS_REPORT" });
        return;
      }
      if (session.accountKind !== "OPERATOR") {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      if (
        mockCall[1] !== "cards" &&
        mockCall[1] !== "machines" &&
        mockCall[1] !== "wdf" &&
        mockCall[1] !== "phone" &&
        mockCall[1] !== "text"
      ) {
        throw new StoreError("BAD_SETTINGS");
      }
      sendJson(res, 200, await duty.callMock(signedIn, mockCall[1]));
      return;
    }
    if (
      method === "POST" &&
      (url.pathname === "/api/service/refund-requests" ||
        url.pathname === "/api/mock/refund")
    ) {
      const body = fields(await readBody(req));
      const situationId = stringField(body, "situationId");
      const reason = (stringField(body, "reason") ?? "")
        .replace(/\s+/g, " ")
        .trim();
      const amount = body.amountCents;
      const store = await duty.snapshot(signedIn);
      const cap = Math.min(
        EVENT_CEILING_CENTS,
        store.settings.creditLimitCents ?? EVENT_CEILING_CENTS,
      );
      if (
        !situationId ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          situationId,
        )
      )
        throw new StoreError("BAD_ID");
      if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 1)
        throw new StoreError("INVALID_AMOUNT");
      if (amount > cap) throw new StoreError("OVER_CEILING");
      if (reason.length < 1 || reason.length > 200)
        throw new StoreError("BAD_SETTINGS");
      const line = followBody(
        "CUSTOMER_SERVICE",
        "REFUND_REQUESTED",
        refundDeskLine(amount, reason),
      );
      if (!line) throw new StoreError("BAD_SETTINGS");
      const saved = await duty.addFollow(
        signedIn,
        "CUSTOMER_SERVICE",
        situationId,
        "REFUND_REQUESTED",
        line,
        refundCustomerLine(amount),
      );
      sendJson(res, saved.duplicate ? 200 : 201, saved);
      return;
    }
    if (method === "POST" && url.pathname === "/api/manager/notes") {
      const body = fields(await readBody(req));
      const situationId = stringField(body, "situationId");
      const line = followBody("OWNER", "NOTE", stringField(body, "text") ?? "");
      if (!situationId || !line) throw new StoreError("BAD_SETTINGS");
      sendJson(
        res,
        201,
        await duty.addFollow(signedIn, "OWNER", situationId, "NOTE", line),
      );
      return;
    }
    if (method === "POST" && url.pathname === "/api/manager/acknowledge") {
      const situationId = stringField(
        fields(await readBody(req)),
        "situationId",
      );
      const line = followBody("OWNER", "ACKNOWLEDGED", "");
      if (!situationId || !line) throw new StoreError("BAD_SETTINGS");
      sendJson(
        res,
        201,
        await duty.addFollow(
          signedIn,
          "OWNER",
          situationId,
          "ACKNOWLEDGED",
          line,
        ),
      );
      return;
    }
    if (method === "POST" && url.pathname === "/api/service/questions") {
      if (!session) {
        sendJson(res, 401, { error: "SIGN_IN" });
        return;
      }
      const ports = localPortPool();
      const body = fields(await readBody(req));
      // "Cannot get in" is a door question on every setup. It never goes
      // down the refund path, with or without the local unit ports.
      const doorReport =
        typeof body.situationId === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          body.situationId,
        )
          ? body.situationId
          : null;
      const doorEntry = doorReport
        ? await duty.doorRequestForReport(signedIn, doorReport, askDoorUnlock)
        : null;
      if (!ports || doorEntry) {
        const interaction = doorReport;
        if (!interaction) throw new StoreError("BAD_ACCOUNT");
        const entry = doorEntry;
        if (entry) {
          await pool.query(
            `INSERT INTO byrdview.service_question
              (id, location_id, situation_id, asked_by, question_code, state, refund_posted, port_result)
             VALUES ($1,$2,$3,$4,'DOOR_REQUEST','UNKNOWN',false,$5)`,
            [
              randomUUID(),
              signedIn,
              interaction,
              session.principalId,
              entry.reason,
            ],
          );
          sendJson(res, 200, {
            refundPosted: false,
            state: "UNKNOWN",
            reason: entry.reason,
          });
          return;
        }
        // The Virtual GM answers from what is on record. The provider result
        // stays unknown: no provider was asked and nothing was posted.
        const answered = await duty.answerService(signedIn, interaction);
        await pool.query(
          `INSERT INTO byrdview.service_question
            (id, location_id, situation_id, asked_by, question_code, state, refund_posted, port_result)
           VALUES ($1,$2,$3,$4,'REMEDY_APPROVAL','UNKNOWN',false,$5)`,
          [
            randomUUID(),
            signedIn,
            interaction,
            session.principalId,
            answered.answer,
          ],
        );
        sendJson(res, 200, {
          refundPosted: false,
          state: "UNKNOWN",
          reason: answered.answer,
          answer: answered.answer,
          recommend: answered.recommend,
        });
        return;
      }
      const interaction =
        typeof body.situationId === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          body.situationId,
        )
          ? body.situationId
          : null;
      if (!interaction) throw new StoreError("BAD_ACCOUNT");
      const asked = await askVirtualGm(ports, signedIn, interaction);
      await pool.query(
        `INSERT INTO byrdview.service_question
          (id, location_id, situation_id, asked_by, question_code, state, refund_posted, port_result)
         VALUES ($1,$2,$3,$4,'REMEDY_APPROVAL',$5,false,$6)`,
        [
          randomUUID(),
          signedIn,
          typeof body.situationId === "string" ? body.situationId : null,
          session.principalId,
          asked.entered ? "PENDING" : "PORT_ABSENT",
          asked.entered ? asked.reason : asked.reason,
        ],
      );
      if (!asked.entered && "state" in asked && asked.state === "UNKNOWN") {
        const correlationId = randomUUID();
        await pool.query(
          `INSERT INTO byrdview.service_question
            (id, location_id, situation_id, asked_by, question_code, state, refund_posted, port_result)
           VALUES ($1,$2,$3,$4,'REMEDY_APPROVAL','UNKNOWN',false,$5)`,
          [
            correlationId,
            signedIn,
            interaction,
            session.principalId,
            "We're checking. This question will not be sent again on its own.",
          ],
        );
        sendJson(res, 200, {
          refundPosted: false,
          state: "UNKNOWN",
          correlationId,
          reason:
            "We're checking. This question will not be sent again on its own. No refund was posted. Nothing is verified.",
        });
        return;
      }
      // The question is entered for a decision. The Virtual GM also answers
      // now from what is on record, so Customer Service is not left waiting.
      const answered = asked.entered
        ? await duty.answerService(signedIn, interaction).catch(() => null)
        : null;
      sendJson(res, asked.entered ? 201 : 409, {
        refundPosted: false,
        state: asked.entered ? asked.state : "NOT_ENTERED",
        reason: asked.reason,
        ...(answered
          ? { answer: answered.answer, recommend: answered.recommend }
          : {}),
      });
      return;
    }
    if (method === "GET" && url.pathname === "/api/users") {
      sendJson(res, 200, await duty.listPeople(signedIn));
      return;
    }
    const revoke = url.pathname.match(/^\/api\/users\/([^/]+)$/);
    if (method === "DELETE" && revoke?.[1]) {
      if (!session || session.accountKind !== "OPERATOR") {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      sendJson(
        res,
        200,
        await duty.revokePerson(signedIn, decodeURIComponent(revoke[1])),
      );
      return;
    }
    const desksOf = url.pathname.match(/^\/api\/users\/([^/]+)\/desks$/);
    if (method === "POST" && desksOf?.[1]) {
      if (!session || session.accountKind !== "OPERATOR") {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      sendJson(
        res,
        200,
        await duty.setDesks(
          signedIn,
          decodeURIComponent(desksOf[1]),
          fields(await readBody(req)).desks,
        ),
      );
      return;
    }
    if (
      method === "GET" &&
      (url.pathname === "/api/audit" || url.pathname === "/api/audit.csv")
    ) {
      // The trail names customers' reports and staff changes. Operator only.
      if (!session || session.accountKind !== "OPERATOR") {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      const csv = url.pathname === "/api/audit.csv";
      const trail = await duty.listAudit(
        signedIn,
        {
          from: url.searchParams.get("from"),
          to: url.searchParams.get("to"),
          who: url.searchParams.get("who"),
        },
        csv ? 5000 : 300,
      );
      if (!csv) {
        sendJson(res, 200, { ...trail, proof: false });
        return;
      }
      res.writeHead(
        200,
        headers({
          "content-type": "text/csv; charset=utf-8",
          "cache-control": "no-store",
          "content-disposition": `attachment; filename="audit-${trail.from}-to-${trail.to}.csv"`,
        }),
      );
      res.end(auditCsv(trail.lines));
      return;
    }
    if (method === "GET" && url.pathname === "/api/machines") {
      sendJson(res, 200, await duty.listMachines(signedIn));
      return;
    }
    if (method === "POST" && url.pathname === "/api/machines") {
      if (!session || session.accountKind !== "OPERATOR") {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      sendJson(
        res,
        201,
        await duty.addMachine(signedIn, fields(await readBody(req))),
      );
      return;
    }
    const machineChange = url.pathname.match(
      /^\/api\/machines\/([^/]+)\/(kind|hold|retire)$/,
    );
    if (method === "POST" && machineChange?.[1] && machineChange[2]) {
      const machineId = decodeURIComponent(machineChange[1]);
      const body = fields(await readBody(req));
      // Taking a machine out of service is floor work. Changing what the store
      // has is the operator's.
      if (
        machineChange[2] !== "hold" &&
        (!session || session.accountKind !== "OPERATOR")
      ) {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      if (machineChange[2] === "kind")
        sendJson(
          res,
          200,
          await duty.retypeMachine(signedIn, machineId, body.kind),
        );
      else if (machineChange[2] === "hold")
        sendJson(
          res,
          200,
          await duty.holdMachine(signedIn, machineId, body.reason),
        );
      else
        sendJson(
          res,
          200,
          await duty.retireMachine(signedIn, machineId, body.reason),
        );
      return;
    }
    if (method === "POST" && url.pathname === "/api/users") {
      if (!session || session.accountKind !== "OPERATOR") {
        sendJson(res, 403, { error: "BAD_ACCOUNT" });
        return;
      }
      sendJson(
        res,
        201,
        await duty.registerStaff(
          {
            tenantId: session.tenantId,
            principalId: session.principalId,
            locationId: signedIn,
          },
          fields(await readBody(req)),
        ),
      );
      return;
    }
    if (method === "GET" && url.pathname === "/") {
      sendHtml(res, "owner.html");
      return;
    }
    if (method === "GET" && url.pathname === "/configure") {
      sendHtml(res, "configure.html");
      return;
    }
    if (method === "GET" && url.pathname === "/intake") {
      sendHtml(res, "intake.html");
      return;
    }
    if (method === "GET" && url.pathname === "/camera") {
      sendHtml(res, "camera.html");
      return;
    }
    const deskTalk = url.pathname.match(
      /^\/api\/desk\/talk\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
    );
    if (deskTalk?.[1] && method === "GET") {
      sendJson(res, 200, await duty.talkForStaff(signedIn, deskTalk[1]));
      return;
    }
    const deskStream = url.pathname.match(
      /^\/api\/stream\/desk\/talk\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
    );
    if (deskStream?.[1] && method === "GET") {
      await duty.talkForStaff(signedIn, deskStream[1]);
      await stream(req, res, locationChannel(signedIn));
      return;
    }
    if (method === "GET" && url.pathname === "/api/camera/ingress") {
      sendJson(res, 200, {
        ...(await duty.cameraDoor(signedIn)),
        lookups: rhombus !== null,
      });
      return;
    }
    if (method === "GET" && url.pathname === "/api/door") {
      sendJson(res, 200, {
        unlock: doorUnlock !== null,
        doorUuid: doorUnlock
          ? `${doorUnlock.doorUuid.slice(0, 8)}…`
          : null,
        off: doorUnlock ? null : doorSetup.off,
        lockMoved: false as const,
      });
      return;
    }
    if (method === "GET" && url.pathname === "/api/camera/events") {
      sendJson(res, 200, {
        lookups: rhombus !== null,
        events: await duty.cameraEvents(signedIn),
      });
      return;
    }
    const cameraPicture = url.pathname.match(CAMERA_PICTURE_PATH);
    if (cameraPicture?.[1] && method === "GET") {
      // The picture is fetched from the camera vendor for this request and is not stored.
      if (!rhombus) {
        sendJson(res, 503, { error: "CAMERA_LOOKUP_OFF" });
        return;
      }
      const target = await duty.cameraEventTarget(signedIn, cameraPicture[1]);
      if (!target) {
        sendJson(res, 404, { error: "NO_PICTURE" });
        return;
      }
      try {
        const picture = await rhombus.picture(target.deviceUuid, target.atMs);
        if (!picture.ok) {
          sendJson(res, 404, { error: "NO_PICTURE", reason: picture.reason });
          return;
        }
        res.writeHead(
          200,
          headers({
            "content-type": picture.type,
            "cache-control": "private, max-age=300",
          }),
        );
        res.end(picture.bytes);
      } catch (error) {
        lookupFailed(error);
        sendJson(res, 502, { error: "CAMERA_LOOKUP_FAILED" });
      }
      return;
    }
    if (method === "GET" && url.pathname === "/api/insights") {
      sendJson(res, 200, await duty.insights(signedIn));
      return;
    }
    if (method === "GET" && url.pathname === "/api/stores/portfolio" && session) {
      sendJson(res, 200, await duty.portfolio(session));
      return;
    }
    if (method === "GET" && url.pathname === "/api/store") {
      sendJson(res, 200, await duty.snapshot(signedIn));
      return;
    }
    if (method === "GET" && url.pathname === "/api/catalog") {
      sendJson(res, 200, await duty.catalog(signedIn));
      return;
    }
    if (method === "GET" && url.pathname === "/api/stream") {
      await stream(req, res, locationChannel(signedIn));
      return;
    }
    if (method === "POST" && url.pathname === "/api/events") {
      sendJson(res, 409, { error: "EVENT_INTAKE_REQUIRED" });
      req.resume();
      return;
    }
    if (method === "GET" && url.pathname === "/api/questions/drafts") {
      sendJson(res, 200, await duty.listDrafts(signedIn));
      return;
    }
    if (method === "POST" && url.pathname === "/api/questions/approve") {
      if (session.accountKind !== "OPERATOR") {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      const draftId = stringField(fields(await readBody(req)), "id");
      if (!draftId) throw new StoreError("BAD_SETTINGS");
      sendJson(res, 200, await duty.approveDraft(signedIn, draftId));
      return;
    }
    if (method === "POST" && url.pathname === "/api/questions") {
      sendJson(
        res,
        200,
        await duty.saveQuestionNote(
          signedIn,
          await readBody(req),
          session.accountKind,
        ),
      );
      return;
    }
    if (method === "POST" && url.pathname === "/api/store/business") {
      if (session.accountKind !== "OPERATOR") {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      const body = fields(await readBody(req));
      if (typeof body.open !== "boolean") throw new StoreError("BAD_SETTINGS");
      sendJson(res, 200, await duty.setStoreBusiness(signedIn, body.open));
      return;
    }
    if (method === "POST" && url.pathname === "/api/settings") {
      sendJson(
        res,
        200,
        await duty.updateSettings(signedIn, parseSettings(await readBody(req))),
      );
      return;
    }
    if (method === "POST" && url.pathname === "/api/catalog") {
      sendJson(res, 201, await duty.addProblem(signedIn, await readBody(req)));
      return;
    }
    if (method === "POST" && url.pathname === "/api/selections") {
      const body = await readBody(req);
      if (
        typeof body !== "object" ||
        body === null ||
        typeof (body as { code?: unknown }).code !== "string"
      )
        throw new StoreError("BAD_SETTINGS");
      const choice = body as {
        code: string;
        enabled?: unknown;
        path?: unknown;
      };
      if (typeof choice.enabled !== "boolean")
        throw new StoreError("BAD_SETTINGS");
      if (
        choice.path !== "SET_ASIDE" &&
        choice.path !== "SELF" &&
        choice.path !== "MANAGER" &&
        choice.path !== "OWNER"
      )
        throw new StoreError("BAD_SETTINGS");
      sendJson(
        res,
        200,
        await duty.setSelection(signedIn, choice.code, {
          enabled: choice.enabled,
          path: choice.path,
        }),
      );
      return;
    }
    if (method === "POST" && url.pathname === "/api/faults") {
      sendJson(res, 409, { error: "EVENT_INTAKE_REQUIRED" });
      req.resume();
      return;
    }
    const decision = url.pathname.match(
      /^\/api\/situations\/([^/]+)\/decision$/,
    );
    if (method === "GET" && url.pathname === "/api/decisions") {
      sendJson(res, 200, await duty.readDecisions(signedIn));
      return;
    }
    if (method === "POST" && url.pathname === "/api/decisions") {
      if (session.accountKind !== "OPERATOR") {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      const posted = fields(await readBody(req));
      sendJson(res, 200, await duty.saveDecisions(signedIn, posted));
      return;
    }
    if (method === "POST" && decision?.[1]) {
      if (!(await duty.mayAgree(signedIn, session))) {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      const posted = fields(await readBody(req));
      const choice = stringField(posted, "decision");
      if (choice === "watch") {
        const watched = await duty.decideVgm(
          signedIn,
          decodeURIComponent(decision[1]),
          "WATCHING",
        );
        if (!watched) throw new StoreError("BAD_SETTINGS");
        sendJson(res, 201, watched);
        return;
      }
      const kind =
        choice === "approve"
          ? "AUTHORIZED"
          : choice === "decline"
            ? "DECLINED"
            : null;
      if (!kind) throw new StoreError("BAD_SETTINGS");
      const vgm = await duty.decideVgm(
        signedIn,
        decodeURIComponent(decision[1]),
        choice === "approve" ? "AGREED" : "DECLINED",
      );
      if (vgm) {
        sendJson(res, 201, vgm);
        return;
      }
      const line =
        kind === "AUTHORIZED"
          ? authorizePath(stringField(posted, "path"))
          : followBody("OWNER", kind, "");
      if (!line) throw new StoreError("BAD_SETTINGS");
      sendJson(
        res,
        201,
        await duty.addFollow(
          signedIn,
          "OWNER",
          decodeURIComponent(decision[1]),
          kind,
          line,
        ),
      );
      return;
    }
    const correction = url.pathname.match(
      /^\/api\/situations\/([^/]+)\/correction$/,
    );
    if (method === "POST" && correction?.[1]) {
      const text = stringField(fields(await readBody(req)), "text") ?? "";
      const line = followBody("OWNER", "NOTE", `Correction. ${text}`);
      if (!line) throw new StoreError("BAD_SETTINGS");
      sendJson(
        res,
        201,
        await duty.addFollow(
          signedIn,
          "OWNER",
          decodeURIComponent(correction[1]),
          "NOTE",
          line,
        ),
      );
      return;
    }
    const evidence = url.pathname.match(
      /^\/api\/situations\/([^/]+)\/evidence$/,
    );
    if (method === "POST" && evidence?.[1]) {
      const kind = stringField(fields(await readBody(req)), "kind");
      const label =
        kind === "photo"
          ? "a photo"
          : kind === "receipt"
            ? "a receipt"
            : kind === "video"
              ? "a short video"
              : null;
      if (!label) throw new StoreError("BAD_SETTINGS");
      const line = followBody(
        "OWNER",
        "NOTE",
        `Evidence noted as ${label}. Not scanned. This is not proof.`,
      );
      if (!line) throw new StoreError("BAD_SETTINGS");
      sendJson(
        res,
        201,
        await duty.addFollow(
          signedIn,
          "OWNER",
          decodeURIComponent(evidence[1]),
          "NOTE",
          line,
        ),
      );
      return;
    }
    const explain = url.pathname.match(/^\/api\/situations\/([^/]+)\/explain$/);
    if (method === "GET" && explain?.[1]) {
      sendJson(
        res,
        200,
        await duty.explainSituation(signedIn, decodeURIComponent(explain[1])),
      );
      return;
    }
    const refundSubmitted = url.pathname.match(
      /^\/api\/situations\/([^/]+)\/refund-submitted$/,
    );
    if (method === "POST" && refundSubmitted?.[1]) {
      sendJson(
        res,
        201,
        await duty.submitRefund(
          signedIn,
          decodeURIComponent(refundSubmitted[1]),
        ),
      );
      return;
    }
    const verify = url.pathname.match(/^\/api\/situations\/([^/]+)\/verify$/);
    if (method === "POST" && verify?.[1]) {
      if (session.accountKind !== "OPERATOR") {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      sendJson(
        res,
        200,
        await duty.verifyIncident(signedIn, decodeURIComponent(verify[1])),
      );
      return;
    }
    const dispatch = url.pathname.match(
      /^\/api\/situations\/([^/]+)\/dispatch$/,
    );
    if (method === "POST" && dispatch?.[1]) {
      if (session.accountKind !== "OPERATOR") {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      sendJson(
        res,
        200,
        await duty.dispatchWork(signedIn, decodeURIComponent(dispatch[1])),
      );
      return;
    }
    const acknowledge = url.pathname.match(
      /^\/api\/situations\/([^/]+)\/acknowledge$/,
    );
    if (method === "POST" && acknowledge?.[1]) {
      const line = followBody("OWNER", "ACKNOWLEDGED", "");
      if (!line) throw new StoreError("BAD_SETTINGS");
      sendJson(
        res,
        201,
        await duty.addFollow(
          signedIn,
          "OWNER",
          decodeURIComponent(acknowledge[1]),
          "ACKNOWLEDGED",
          line,
        ),
      );
      return;
    }
    const close = url.pathname.match(/^\/api\/situations\/([^/]+)\/close$/);
    if (method === "POST" && close?.[1]) {
      const reason = stringField(fields(await readBody(req)), "reason") ?? "";
      sendJson(
        res,
        200,
        await duty.closeSituation(
          signedIn,
          decodeURIComponent(close[1]),
          reason,
        ),
      );
      return;
    }
    const reopen = url.pathname.match(/^\/api\/situations\/([^/]+)\/reopen$/);
    if (method === "POST" && reopen?.[1]) {
      sendJson(
        res,
        200,
        await duty.reopenSituation(signedIn, decodeURIComponent(reopen[1])),
      );
      req.resume();
      return;
    }
    if (method === "POST" && url.pathname === "/api/hooks/machine") {
      if (session.accountKind !== "OPERATOR") {
        sendJson(res, 403, { error: "NOT_OPERATOR" });
        return;
      }
      const posted = fields(await readBody(req));
      const kind = stringField(posted, "kind");
      const machineId = stringField(posted, "machineId");
      const detail =
        stringField(posted, "detail") ??
        "A machine hook recorded this. The machine is not connected.";
      if (kind !== "DOWN" && kind !== "UP" && kind !== "FAULT")
        throw new StoreError("BAD_SETTINGS");
      if (!machineId) throw new StoreError("UNKNOWN_MACHINE");
      sendJson(
        res,
        201,
        await duty.noteMachine(signedIn, { machineId, kind, detail }),
      );
      return;
    }
    const rename = url.pathname.match(/^\/api\/machines\/([^/]+)\/name$/);
    if (method === "POST" && rename?.[1]) {
      const name = stringField(fields(await readBody(req)), "name");
      sendJson(
        res,
        200,
        await duty.renameMachine(signedIn, decodeURIComponent(rename[1]), name),
      );
      return;
    }
    const restore = url.pathname.match(/^\/api\/machines\/([^/]+)\/restore$/);
    if (method === "POST" && restore?.[1]) {
      await duty.restoreMachine(signedIn, decodeURIComponent(restore[1]));
      sendJson(res, 200, { ok: true });
      return;
    }
    sendJson(res, 404, { error: "NOT_FOUND" });
  } catch (error) {
    if (error instanceof StoreError) {
      const missing =
        error.code === "UNKNOWN_MACHINE" || error.code === "UNKNOWN_SITUATION";
      const conflict =
        error.code === "EMAIL_IN_USE" ||
        error.code === "SLUG_IN_USE" ||
        error.code === "NAME_IN_USE" ||
        error.code === "NO_THREAD" ||
        error.code === "EXPIRED" ||
        error.code === "AUTHORITY_CHANGED" ||
        error.code === "NOT_APPROVED" ||
        error.code === "F1_REQUIRED" ||
        error.code === "SAFETY_LOCKED" ||
        error.code === "HAS_OPEN_WORK" ||
        error.code === "TOO_MANY";
      const unavailable = error.code === "ACCOUNT_PORT_ABSENT";
      const status = missing
        ? 404
        : unavailable
          ? 503
          : error.code === "BAD_CONTENT"
            ? 415
            : conflict
              ? 409
              : 400;
      sendJson(res, status, {
        error: error.code,
      });
      return;
    }
    console.error(error);
    sendJson(res, 500, { error: "SERVER" });
  }
}

async function stream(
  req: IncomingMessage,
  res: ServerResponse,
  channel: string,
) {
  res.writeHead(
    200,
    headers({
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      connection: "keep-alive",
    }),
  );
  res.write(": ok\n\n");
  const stop = await bus.listen(channel, (message) => {
    const seq = Number(message);
    const data = Number.isInteger(seq) && seq > 0 ? { seq } : {};
    res.write(`event: changed\ndata: ${JSON.stringify(data)}\n\n`);
  });
  const beat = setInterval(() => res.write(": beat\n\n"), 15000);
  req.on("close", () => {
    clearInterval(beat);
    void stop();
  });
}

async function giveDutyLoginItsBindings(ports: Pool, duty: Pool) {
  const who = await duty.query<{ role: string }>("SELECT current_user AS role");
  const role = who.rows[0]?.role ?? "";
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(role)) return;
  for (const table of ["camera_binding", "desk_binding"]) {
    const built = await ports.query<{ stmt: string }>(
      `SELECT format('ALTER TABLE IF EXISTS byrdview.%I OWNER TO %I', $1::text, $2::text) AS stmt`,
      [table, role],
    );
    const stmt = built.rows[0]?.stmt;
    if (stmt) await ports.query(stmt);
  }
}

const invoked = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === invoked) {
  const codes = localCodes();
  try {
    await bus.ready();
    const setup = await migrate(
      pool,
      codes ?? { roundRock: "", cedarPark: "" },
    );
    if (setup.seeded && !codes)
      throw new Error("Refusing to invent store codes in production.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes("People and their access scope was not installed")) {
      console.error(
        "Postgres and Redis must be up. From the repo: docker compose -f docker/compose.byrdview.yml up -d",
      );
    }
    process.exit(1);
  }
  if (process.env.BYRDVIEW_ENV !== "production" && codes) {
    console.log("Local store codes");
    console.log(`  Round Rock   ${codes.roundRock}`);
    console.log(`  Cedar Park   ${codes.cedarPark}`);
  }
  const ports = localPortPool();
  if (ports) {
    try {
      await giveDutyLoginItsBindings(ports, pool);
      const linked = await ensureStoreLinks(ports);
      if (linked > 0) console.log(`Bound ${linked} store desk.`);
    } catch (error) {
      console.error(
        "Store desks were not bound.",
        error instanceof Error ? error.message : error,
      );
    }
  }
  console.log(evidenceGateLine(await evidenceGatePresent(pool)));
  try {
    const cameraPortPresent = await cameraSubmitPortPresent(pool);
    console.log(
      cameraPortPresent
        ? cameraBindingLine(await cameraBindingCount(pool))
        : cameraPortLine(refuseCameraPort(false)),
    );
  } catch (error) {
    console.error(
      "Camera binding was not counted.",
      error instanceof Error ? error.message : error,
    );
  }
  const port = Number(process.env.PORT ?? process.env.BYRDVIEW_PORT ?? 4173);
  const host = process.env.BYRDVIEW_HOST ?? "127.0.0.1";
  const server = createOwnerServer();
  let ticking = false;
  const clock = setInterval(() => {
    void duty.releaseDue().catch((error: unknown) => {
      console.error(
        "Wait clock",
        error instanceof Error ? error.message : error,
      );
    });
    // Simulated stores and the Virtual GM's timed review. One pass at a time.
    if (ticking) return;
    ticking = true;
    void duty
      .tick()
      .catch((error: unknown) => {
        console.error(
          "Store clock",
          error instanceof Error ? error.message : error,
        );
      })
      .finally(() => {
        ticking = false;
      });
  }, 15000);
  clock.unref();
  server.listen(port, host, () => {
    console.log(`Duty console http://${host}:${port}`);
    console.log(
      agentConfigured()
        ? "Virtual manager agent is on."
        : "Virtual manager agent is off until BYRDVIEW_AGENT_KEY is set.",
    );
    console.log(
      rhombusSetup.config
        ? `Camera lookups at ${new URL(rhombusSetup.config.origin).host} are on. They only read.`
        : `Camera lookups are off: ${rhombusSetup.off}. Signed camera deliveries are still stored.`,
    );
    console.log(
      doorSetup.config
        ? `Door unlock at ${new URL(doorSetup.config.origin).host} is on. SUCCESS means the command was accepted, not that the lock moved.`
        : `Door unlock is off: ${doorSetup.off}. An authorized door check still recognizes the phone.`,
    );
  });
  let stopping = false;
  process.on("unhandledRejection", (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    if (stopping && message === "Connection is closed.") {
      console.error("Redis", message);
      return;
    }
    console.error(error);
    process.exit(1);
  });
  const stop = () => {
    if (stopping) return;
    stopping = true;
    clearInterval(clock);
    server.close(() => {
      void bus
        .close()
        .then(() => pool.end())
        .catch((error: unknown) => {
          console.error(
            "Stop",
            error instanceof Error ? error.message : error,
          );
        });
    });
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
