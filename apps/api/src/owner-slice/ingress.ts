import { createHmac, timingSafeEqual } from "node:crypto";

export type CameraAlert = Readonly<{
  source: "CAMERA";
  kind: "PERSON_PRESENT" | "BAD_ACTOR" | "CAMERA_OFFLINE";
  subject: string;
}>;

export type CameraMap = CameraAlert | "IGNORE" | "UNKNOWN";

const PERSON = new Set([
  "MOTION_HUMAN",
  "FACE_UNIDENTIFIED",
  "FACE_BLACKLISTED",
  "FACE_ALERT",
  "HUMAN_ENTER",
]);
const SAFETY = new Set([
  "TAMPER",
  "VISUAL_TAMPER",
  "MOTION_TAMPER",
  "POSE_FALL",
  "POSE_ANOMALOUS",
  "BADGE_UNAUTHORIZED",
  "BADGE_UNAUTHORIZED_V2",
  "BADGE_FORCED_OPEN",
  "BADGE_TAMPER",
  "IOT_TAMPER",
  "GUN_DETECT_EVENT",
  "SOUND_GUN_SHOT",
]);

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function fromActivities(
  activities: readonly string[],
  device: string,
): CameraMap {
  const names = activities
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean);
  if (names.some((name) => SAFETY.has(name)))
    return { source: "CAMERA", kind: "BAD_ACTOR", subject: device };
  if (names.some((name) => PERSON.has(name)))
    return { source: "CAMERA", kind: "PERSON_PRESENT", subject: device };
  if (names.length > 0) return "IGNORE";
  return "UNKNOWN";
}

export function secretMatches(
  given: string | undefined,
  secret: string | undefined,
) {
  if (!secret || secret.length < 16 || !given) return false;
  const left = Buffer.from(given);
  const right = Buffer.from(secret);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function hmacHex(secret: string, payload: string, algorithm: "sha256" | "sha1" = "sha256") {
  return createHmac(algorithm, secret).update(payload).digest("hex");
}

/** Headers a Rhombus webhook would send. The dummy desk uses this; the ingress checks it. */
export function signRhombusBody(
  secret: string,
  raw: string,
  nowMs = Date.now(),
) {
  const timestamp = String(Math.floor(nowMs / 1000));
  return {
    timestamp,
    signature: hmacHex(secret, raw),
    timestampSignature: hmacHex(secret, `${timestamp}.${raw}`),
  };
}

function signed(
  given: string | undefined,
  secret: string,
  payload: string,
  algorithm: "sha256" | "sha1" = "sha256",
) {
  if (!given) return false;
  return secretMatches(
    given
      .trim()
      .toLowerCase()
      .replace(/^sha256=/, "")
      .replace(/^sha1=/, ""),
    hmacHex(secret, payload, algorithm),
  );
}

/**
 * Our shared secret, the sha256 headers this desk already signs, or the
 * sha1 body signature described in the public webhook notes.
 * A timestamp header also has to match, and it has to be within five minutes.
 * sha1 has no documented timestamp, so a matching sha1 is accepted and replay
 * is stopped by storing each body once. Several webhook secrets may be comma-separated.
 */
export function ingressAllowed(input: {
  sharedHeader: string | undefined;
  sharedSecret: string | undefined;
  signatureHeader: string | undefined;
  signatureSecret: string | undefined;
  sha1Header?: string | undefined;
  timestamp?: string | undefined;
  timestampSignature?: string | undefined;
  rawBody: string;
  nowMs?: number;
}) {
  if (secretMatches(input.sharedHeader, input.sharedSecret)) return true;
  const secrets = (input.signatureSecret ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length >= 16);
  const now = input.nowMs ?? Date.now();
  return secrets.some((secret) => {
    if (signed(input.signatureHeader, secret, input.rawBody)) {
      if (!input.timestamp && !input.timestampSignature) return true;
      if (!input.timestamp || !/^\d+$/.test(input.timestamp)) return false;
      const age = Math.abs(now / 1000 - Number(input.timestamp));
      if (age > 300) return false;
      return signed(
        input.timestampSignature,
        secret,
        `${input.timestamp}.${input.rawBody}`,
      );
    }
    return signed(input.sha1Header, secret, input.rawBody, "sha1");
  });
}

/**
 * Organization webhook from the camera vendor.
 * Human motion becomes a person. Tamper, a fall, or an unauthorized badge becomes a safety alert.
 * Offline becomes a camera alert. Ordinary motion, vehicles, and a camera coming back are noise.
 */
export function mapCameraWebhook(value: unknown): CameraMap {
  if (typeof value !== "object" || value === null) return "UNKNOWN";
  const body = value as Record<string, unknown>;
  const device = text(body.deviceUuid);
  if (!device || device.length > 80) return "UNKNOWN";
  const summary = text(body.summary).toLowerCase();
  const activity = text(body.activityTrigger).toUpperCase();
  const diagnostic = text(body.diagnosticTrigger).toUpperCase();
  if (summary.includes("now online")) return "IGNORE";
  if (
    summary.includes("camera offline") ||
    (diagnostic.includes("CAMERA") && summary.includes("offline"))
  )
    return { source: "CAMERA", kind: "CAMERA_OFFLINE", subject: device };
  if (
    summary.includes("tamper") ||
    summary.includes("unauthorized") ||
    summary.includes("someone fell")
  )
    return { source: "CAMERA", kind: "BAD_ACTOR", subject: device };
  const fromTrigger = fromActivities(activity.split(","), device);
  if (fromTrigger !== "UNKNOWN") return fromTrigger;
  if (summary.includes("human motion") || summary.includes("unidentified face"))
    return { source: "CAMERA", kind: "PERSON_PRESENT", subject: device };
  if (activity || diagnostic || summary) return "IGNORE";
  return "UNKNOWN";
}

const RUUID = /^[A-Za-z0-9_-]{22}$/;
/** A camera identifier, with the optional view suffix Rhombus appends (for example ".v0"). */
const DEVICE_UUID = /^[A-Za-z0-9_-]{22}(\.[A-Za-z0-9_-]{1,16})?$/;
const ACTIVITY = /^[A-Z0-9_]{1,60}$/;

function ruuid(value: unknown) {
  return typeof value === "string" && RUUID.test(value) ? value : null;
}

function millis(value: unknown) {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value > 946684800000 &&
    value < 10000000000000
    ? value
    : null;
}

function activityNames(values: readonly unknown[]) {
  const names: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const name = value.trim().toUpperCase();
    if (ACTIVITY.test(name) && !names.includes(name)) names.push(name);
    if (names.length === 10) break;
  }
  return names;
}

/** True when the text is a camera identifier the vendor API accepts. */
export function isCameraUuid(value: string | null | undefined) {
  return typeof value === "string" && DEVICE_UUID.test(value);
}

/** The camera identifier without its view suffix. Camera names are filed under this. */
export function cameraBase(value: string) {
  return value.split(".")[0] ?? value;
}

/** One line of text with no control characters, cut to a length. */
export function plainLine(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  let out = "";
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    out += code <= 31 || code === 127 ? " " : char;
  }
  return out.replace(/\s+/g, " ").trim().slice(0, max).trim();
}

/** What a signed camera delivery says happened, whichever of the two shapes it came in. */
export type CameraFacts = Readonly<{
  shape: "RULE" | "ORGANIZATION";
  ruleUuid: string | null;
  /** The rule firing, the alert, or the diagnostic event. */
  eventUuid: string | null;
  /** Set only when the delivery names an alert that can be looked up. */
  alertUuid: string | null;
  deviceUuid: string | null;
  activities: readonly string[];
  summary: string | null;
  /** When the camera saw it. */
  atMs: number | null;
  /** When the rule fired. Null for a delivery that is not a rule firing. */
  firedAtMs: number | null;
}>;

export function cameraFacts(value: unknown): CameraFacts | null {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const body = value as Record<string, unknown>;
  const ruleUuid = ruuid(body.ruleUuid);
  if (ruleUuid) {
    const events = (Array.isArray(body.deviceEvents) ? body.deviceEvents : [])
      .filter(
        (event): event is Record<string, unknown> =>
          typeof event === "object" && event !== null,
      )
      .slice(0, 10);
    const seen = events.find(
      (event) =>
        typeof event.deviceUuid === "string" && isCameraUuid(event.deviceUuid),
    );
    const firedAtMs = millis(body.triggeredTimestampMs);
    return {
      shape: "RULE",
      ruleUuid,
      eventUuid: ruuid(body.uuid),
      alertUuid: null,
      deviceUuid: seen ? (seen.deviceUuid as string) : null,
      activities: activityNames(
        events.flatMap((event) =>
          Array.isArray(event.activities) ? event.activities : [],
        ),
      ),
      summary: null,
      atMs: millis(seen?.timestampMs) ?? firedAtMs,
      firedAtMs,
    };
  }
  const device = plainLine(body.deviceUuid, 80);
  const alertUuid = ruuid(body.alertUuid);
  const eventUuid = alertUuid ?? ruuid(body.diagnosticUuid);
  if (!device && !eventUuid) return null;
  return {
    shape: "ORGANIZATION",
    ruleUuid: null,
    eventUuid,
    alertUuid,
    deviceUuid: device || null,
    activities: activityNames([
      ...text(body.activityTrigger).split(","),
      ...text(body.diagnosticTrigger).split(","),
    ]),
    summary: plainLine(body.summary, 300) || null,
    atMs: millis(body.timestampMs),
    firedAtMs: null,
  };
}

/**
 * Titles to try for the problem a camera rule opens, most wanted first.
 * A problem title is 3 to 80 characters and no two problems share one.
 */
export function ruleTitles(name: string | null, ruleUuid: string) {
  const clean = plainLine(name, 80);
  const short = ruleUuid.slice(0, 8);
  const base =
    clean.length >= 3
      ? clean
      : clean.length > 0
        ? `Camera rule ${clean}`
        : `Camera rule ${short}`;
  return [
    base,
    `${base.slice(0, 64).trim()} (camera rule)`,
    `${base.slice(0, 55).trim()} (camera rule ${short})`,
  ];
}

/** What the open-work card is called: the rule, and the camera when its name is known. */
export function ruleLabel(rule: string, camera: string | null) {
  const where = plainLine(camera, 60);
  return where ? `${rule} (camera: ${where})` : rule;
}

/**
 * What a person or offline report is called when the camera's name is known.
 * Null when the name is not known or the alert does not use a label; the desk
 * then says "a camera" and never invents a name.
 */
export function cameraAlertLabel(kind: string, camera: string | null) {
  const name = plainLine(camera, 60);
  if (!name) return null;
  if (kind === "PERSON_PRESENT") return `A person on camera: ${name}`;
  if (kind === "CAMERA_OFFLINE") return `Camera ${name}`;
  return null;
}

const EVENT_ID_FIELDS = [
  "version",
  "uuid",
  "alertUuid",
  "diagnosticUuid",
  "orgUuid",
  "ruleUuid",
  "deviceUuid",
  "deviceType",
  "location",
  "locationUuid",
  "activityTrigger",
  "diagnosticTrigger",
  "timestampMs",
  "triggeredTimestampMs",
  "durationSec",
] as const;

const DEVICE_EVENT_ID_FIELDS = [
  "eventUuid",
  "deviceUuid",
  "deviceType",
  "locationUuid",
  "timestampMs",
] as const;

type Printable = string | number | boolean;

function pick(source: Record<string, unknown>, names: readonly string[]) {
  const out: Record<string, Printable> = {};
  for (const name of names) {
    const value = source[name];
    if (typeof value === "string") out[name] = value.slice(0, 120);
    else if (typeof value === "number" && Number.isFinite(value))
      out[name] = value;
    else if (typeof value === "boolean") out[name] = value;
  }
  return out;
}

/** Rhombus sends a storage region as text. Its API sends the same thing as { region }. */
function region(value: unknown) {
  if (typeof value === "string") return value.slice(0, 120);
  if (typeof value !== "object" || value === null) return undefined;
  const inner = (value as Record<string, unknown>).region;
  return typeof inner === "string" ? inner.slice(0, 120) : undefined;
}

/**
 * The identifiers a later lookup at the camera vendor needs, the summary line,
 * where the thumbnail and each camera's clip are stored, and the names of the
 * fields that arrived.
 */
export function webhookEventIds(value: unknown) {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const body = value as Record<string, unknown>;
  const ids: Record<string, unknown> = pick(body, EVENT_ID_FIELDS);
  if (typeof body.summary === "string")
    ids.summary = body.summary.slice(0, 300);
  const thumbnail = region(body.thumbnailLocation);
  if (thumbnail !== undefined) ids.thumbnailLocation = thumbnail;
  const clips = body.clipLocationMap;
  if (typeof clips === "object" && clips !== null && !Array.isArray(clips)) {
    const map: Record<string, string> = {};
    for (const [device, place] of Object.entries(clips).slice(0, 10)) {
      const stored = region(place);
      if (stored !== undefined) map[device.slice(0, 120)] = stored;
    }
    ids.clipLocationMap = map;
  }
  if (Array.isArray(body.deviceEvents)) {
    ids.deviceEvents = body.deviceEvents.slice(0, 10).map((event) => {
      if (typeof event !== "object" || event === null) return {};
      const row = event as Record<string, unknown>;
      const picked: Record<string, unknown> = pick(row, DEVICE_EVENT_ID_FIELDS);
      if (Array.isArray(row.activities))
        picked.activities = row.activities
          .filter((item): item is string => typeof item === "string")
          .slice(0, 10)
          .map((item) => item.slice(0, 60));
      return picked;
    });
  }
  ids.fields = Object.keys(body)
    .slice(0, 40)
    .map((name) => name.slice(0, 40));
  return ids;
}

export type WebhookLog = Readonly<{
  connectionId: string;
  /** Absent when the request failed with an error the server answers elsewhere. */
  status?: number;
  result: string;
  proof?: "sha256" | "sha1" | "shared";
  bytes?: number;
  alerts?: readonly string[];
  /** Which signature headers arrived. Never their values. */
  signatureHeaders?: Readonly<Record<string, boolean>>;
  /** The parsed body. Pass it only after the signature matched. */
  body?: unknown;
  /** Names looked up at the camera vendor, when a lookup found them. */
  ruleName?: string | null;
  cameraName?: string | null;
}>;

/** One console line per webhook call. It is JSON, so a line break in a value cannot forge a second line. */
export function webhookLogLine(entry: WebhookLog) {
  return `Camera webhook ${JSON.stringify({
    connection: entry.connectionId,
    status: entry.status,
    result: entry.result,
    proof: entry.proof,
    bytes: entry.bytes,
    alerts: entry.alerts,
    signatureHeaders: entry.signatureHeaders,
    ruleName: entry.ruleName ?? undefined,
    cameraName: entry.cameraName ?? undefined,
    event:
      entry.body === undefined
        ? undefined
        : (webhookEventIds(entry.body) ?? undefined),
  })}`;
}

/** A rule webhook carries deviceEvents. An organization webhook is one flat object. */
export function mapRhombusDelivery(value: unknown): CameraMap[] {
  if (typeof value !== "object" || value === null) return ["UNKNOWN"];
  const body = value as Record<string, unknown>;
  if (!Array.isArray(body.deviceEvents)) return [mapCameraWebhook(value)];
  if (body.deviceEvents.length === 0) return ["UNKNOWN"];
  return body.deviceEvents.map((event) => {
    if (typeof event !== "object" || event === null) return "UNKNOWN";
    const device = text((event as Record<string, unknown>).deviceUuid);
    if (!device || device.length > 80) return "UNKNOWN";
    const activities = (event as Record<string, unknown>).activities;
    const list = Array.isArray(activities)
      ? activities.filter((item): item is string => typeof item === "string")
      : [];
    return fromActivities(list, device);
  });
}
