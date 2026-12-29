import type { IngressLog, IngressRecord } from "./webhooks.ts";
import type { TenantContext } from "./context.ts";
import { resolveTenant } from "./context.ts";
import { RhombusIntegrationError } from "./errors.ts";
import { RUUID_PATTERN, WSS_ENDPOINTS, type Region } from "./register.ts";

export type OrgPlacement = "header" | "query";

export type StompSession = {
  endpoint: string;
  placement: OrgPlacement;
  connectFrame: string;
  subscribed: boolean;
  lastActivityMs?: number;
  closed: boolean;
};

const HEARTBEAT_MS = 10_000;

export function openStompSession(input: {
  context: TenantContext;
  placement: OrgPlacement;
  region?: Region;
}): StompSession {
  const tenant = resolveTenant(input.context);
  if (input.context.credential.mode !== "partner-api-token") {
    throw new RhombusIntegrationError(
      "The published WebSocket handshake uses an API token. OAuth on this socket is not a confirmed contract.",
      "INVALID_TENANT",
    );
  }
  if (!RUUID_PATTERN.test(tenant.clientRuuid)) {
    throw new RhombusIntegrationError(
      "WebSocket org must be a RUUID, not a name.",
      "INVALID_TENANT",
    );
  }
  const token = input.context.credential.apiKey;
  const region = input.region ?? tenant.region;
  const headers = [
    "accept-version:1.2",
    "heart-beat:10000,10000",
    `x-auth-apikey:${token}`,
    "x-auth-scheme:partner-api-token",
  ];
  if (input.placement === "header")
    headers.push(`x-auth-org:${tenant.clientRuuid}`);
  const frame = `CONNECT\n${headers.join("\n")}\n\n\0`;
  const endpoint = new URL(WSS_ENDPOINTS[region]);
  endpoint.searchParams.set("x-auth-scheme", "partner-api-token");
  if (input.placement === "query")
    endpoint.searchParams.set("x-auth-org", tenant.clientRuuid);
  return {
    endpoint: endpoint.toString(),
    placement: input.placement,
    connectFrame: frame,
    subscribed: false,
    closed: false,
  };
}

export type StompFrame = {
  command: string;
  headers: Record<string, string>;
  body: string;
};

export function parseStompFrame(raw: string): StompFrame | undefined {
  const trimmed = raw.replace(/\0$/, "");
  if (!trimmed.trim()) return undefined;
  const split = trimmed.split("\n\n");
  const head = split[0] ?? "";
  const body = split.slice(1).join("\n\n");
  const lines = head.split("\n").filter((line) => line.length > 0);
  const command = lines[0];
  if (!command || command.includes(":")) return undefined;
  const headers: Record<string, string> = {};
  for (const line of lines.slice(1)) {
    const index = line.indexOf(":");
    if (index > 0) headers[line.slice(0, index)] = line.slice(index + 1);
  }
  return { command, headers, body };
}

export function subscribeFrame(context: TenantContext): string {
  const tenant = resolveTenant(context);
  return `SUBSCRIBE\nid:safespin24\ndestination:/topic/change/${tenant.clientRuuid}\nack:auto\n\n\0`;
}

export function noteActivity(session: StompSession, atMs: number) {
  session.lastActivityMs = atMs;
  session.subscribed = true;
}

/** A missed heartbeat is a visible gap. It does not invent a replay cursor. */
export function recordHeartbeatGap(
  session: StompSession,
  log: IngressLog,
  atMs: number,
): IngressRecord | undefined {
  if (session.closed || session.lastActivityMs === undefined) return undefined;
  if (atMs - session.lastActivityMs < HEARTBEAT_MS) return undefined;
  session.closed = true;
  const record: IngressRecord = {
    id: `shiftfree:stomp-gap:${atMs}`,
    transport: "stomp",
    kind: "gap",
    authoritative: false,
    duplicate: false,
    receiptTimeMs: atMs,
    authenticity: "uncertified",
    physicalProof: false,
    reason:
      "Heartbeat lost. No resume cursor is available. Unrecovered gap cannot authorize an action.",
  };
  log.records.push(record);
  return record;
}

export function ingestStompMessage(input: {
  context: TenantContext;
  frame: StompFrame;
  log: IngressLog;
  now: number;
}): IngressRecord {
  const tenant = resolveTenant(input.context);
  let payload: Record<string, unknown> | undefined;
  try {
    const parsed = JSON.parse(input.frame.body) as unknown;
    if (parsed && typeof parsed === "object")
      payload = parsed as Record<string, unknown>;
  } catch {
    payload = undefined;
  }
  const org =
    payload && typeof payload.orgUuid === "string"
      ? payload.orgUuid
      : undefined;
  if (!payload || (org && org !== tenant.clientRuuid)) {
    const rejected: IngressRecord = {
      id: `shiftfree:stomp-reject:${input.now}`,
      transport: "stomp",
      kind: "rejected",
      authoritative: false,
      duplicate: false,
      receiptTimeMs: input.now,
      authenticity: "rejected",
      physicalProof: false,
      orgUuid: org,
      reason: payload
        ? "STOMP org does not match the bound client."
        : "STOMP body is not JSON.",
    };
    input.log.records.push(rejected);
    return rejected;
  }
  const id =
    typeof payload.uuid === "string"
      ? payload.uuid
      : `shiftfree:stomp:${input.now}`;
  const duplicate =
    typeof payload.uuid === "string" && input.log.seenIds.has(payload.uuid);
  if (typeof payload.uuid === "string") input.log.seenIds.add(payload.uuid);
  const record: IngressRecord = {
    id: duplicate ? `dup:${id}` : id,
    transport: "stomp",
    kind: duplicate ? "gap" : "triggered-event",
    authoritative: false,
    duplicate,
    orgUuid: org ?? tenant.clientRuuid,
    deviceId:
      typeof payload.deviceUuid === "string" ? payload.deviceUuid : undefined,
    receiptTimeMs: input.now,
    sourceTimeMs:
      typeof payload.timestampMs === "number" ? payload.timestampMs : undefined,
    authenticity: "uncertified",
    physicalProof: false,
    reason:
      "STOMP replay and Custom Event coverage are unconfirmed. Message cannot authorize an action by itself.",
  };
  input.log.records.push(record);
  return record;
}
