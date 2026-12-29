import { createHmac, randomBytes, randomUUID } from "node:crypto";

export type FixtureName = "single-store" | "two-tenants" | "onboarding-store";

interface Person {
  id: string;
  email: string;
  phone: string;
}

export interface SpecSeed {
  orgs: { A?: { id: string }; B?: { id: string } };
  locations: Record<
    string,
    { id: string; publicId: string; orgId: string; timezone: string }
  >;
  machines: Record<string, Record<string, string>>;
  people: Record<string, Person | undefined>;
  camera: {
    connectionId: string;
    secret: string;
    orgUuid: string;
    locationUuids: Record<string, string>;
    devices: Record<string, string>;
    instances: Record<
      string,
      {
        ruleUuid: string;
        promptUuid: string;
        state: "ACTIVE" | "SHADOW";
        intervalSeconds: number;
      }
    >;
  };
}

interface Place {
  id: string;
  publicId: string;
  orgId: string;
  name: string;
  city: string;
  timezone: string;
  activated: boolean;
  open: string;
  close: string;
}

interface Verification {
  id: string;
  publicId: string;
  firstName: string;
  phone: string;
  code: string;
  createdAt: number;
  attempts: number;
  voided: boolean;
}

interface Visitor {
  id: string;
  firstName: string;
  publicId: string;
  phone: string;
}

interface OutboxMessage {
  id: string;
  channel: "SMS" | "EMAIL" | "VOICE";
  to: string;
  body: string;
  createdAt: string;
  deliveryState: "QUEUED";
  caseId?: string;
}

interface TimelineEntry {
  at: string;
  actor: {
    type: "PERSON" | "FREEBYRD" | "SYSTEM" | "CUSTOMER" | "PROVIDER";
    personId?: string;
  };
  action: string;
  reason?: string;
}

interface CaseRecord {
  caseId: string;
  caseRef: string;
  locationId: string;
  kind: string;
  family: string;
  machineId?: string;
  queue: "OPERATIONS" | "SECURITY";
  priority: "P0" | "P1" | "P2" | "P3";
  openedAt: string;
  title: string;
  lifecycleState: "NEW" | "IN_PROGRESS" | "CLOSED";
  ownerStatus: string;
  accepted: boolean;
  assigneeId?: string;
  visitorId: string | null;
  conversationId: string | null;
  relatedCaseIds: string[];
  timeline: TimelineEntry[];
  notes: string[];
  evidence: { type: string; note?: string }[];
  closure?: { disposition: string };
  facts: { source: string; verified: boolean; text: string }[];
  refund?: {
    refundRequestId: string;
    amountCents: number;
    reason: string;
    state: string;
    visitorId: string;
  };
  configRevision: number;
}

interface StoredCommand {
  body: string;
  status: number;
  payload: unknown;
}

interface Conversation {
  conversationId: string;
  caseRef: string | null;
  visitorId: string | null;
  locationId: string;
  messages: {
    messageId: string;
    speaker: "CUSTOMER" | "FREEBYRD" | "STAFF";
    displayName: string;
    text: string;
    templateKey?: string;
    at: string;
  }[];
}

interface UnlockRecord {
  requestId: string;
  body: string;
  result: string;
}

let nowMs = Date.parse("2026-12-01T15:00:00.000Z");
let seed: SpecSeed | null = null;
let places: Place[] = [];
const peopleById = new Map<string, { key: string; person: Person }>();
const verifications = new Map<string, Verification>();
const visitors = new Map<string, Visitor>();
const phoneStarts = new Map<string, number>();
const outbox: OutboxMessage[] = [];
const cases: CaseRecord[] = [];
const commands = new Map<string, StoredCommand>();
const refundsByVisitor = new Map<string, number>();
let locationRefundCents = 0;
const cameraEvents: { status: string; source: string; uuid: string }[] = [];
const quarantine: { id: string; reason: string; receivedAt: string }[] = [];
const pendingCamera: {
  uuid: string;
  ruleUuid: string;
  deviceUuid: string;
  locationUuid: string;
}[] = [];
const conversations = new Map<string, Conversation>();
const providers = new Map<string, string>();
const unlocks = new Map<string, UnlockRecord>();

function clearData() {
  seed = null;
  places = [];
  peopleById.clear();
  verifications.clear();
  visitors.clear();
  phoneStarts.clear();
  outbox.length = 0;
  cases.length = 0;
  conversations.clear();
  providers.clear();
  unlocks.clear();
  commands.clear();
  refundsByVisitor.clear();
  locationRefundCents = 0;
  cameraEvents.length = 0;
  quarantine.length = 0;
  pendingCamera.length = 0;
}

export function resetSpecWorld() {
  nowMs = Date.parse("2026-12-01T15:00:00.000Z");
  clearData();
}

export function specNow() {
  return nowMs;
}

export function setSpecClock(iso?: string, advanceMs?: number) {
  if (iso) {
    const parsed = Date.parse(iso);
    if (Number.isNaN(parsed)) return false;
    nowMs = parsed;
  }
  if (typeof advanceMs === "number") nowMs += advanceMs;
  return true;
}

export function currentSeed() {
  return seed;
}

function placeRecord(
  orgId: string,
  name: string,
  city: string,
  activated: boolean,
): Place {
  return {
    id: randomUUID(),
    publicId: randomBytes(8).toString("hex"),
    orgId,
    name,
    city,
    timezone: "America/Chicago",
    activated,
    open: "06:00",
    close: "22:00",
  };
}

function person(email: string, phone: string): Person {
  return { id: randomUUID(), email, phone };
}

function machines() {
  return {
    W1: randomUUID(),
    W2: randomUUID(),
    W3: randomUUID(),
    D1: randomUUID(),
    D2: randomUUID(),
  };
}

function instance(state: "ACTIVE" | "SHADOW") {
  return {
    ruleUuid: randomUUID(),
    promptUuid: randomUUID(),
    state,
    intervalSeconds: 300,
  };
}

export function seedSpecWorld(fixture: FixtureName): SpecSeed {
  const clock = nowMs;
  clearData();
  nowMs = clock;
  const orgA = randomUUID();
  const orgB = fixture === "two-tenants" ? randomUUID() : undefined;
  const l1 = placeRecord(orgA, "Austin", "Austin", true);
  places.push(l1);
  const locations: SpecSeed["locations"] = {
    L1: {
      id: l1.id,
      publicId: l1.publicId,
      orgId: orgA,
      timezone: l1.timezone,
    },
  };
  if (fixture === "two-tenants" && orgB) {
    const l2 = placeRecord(orgB, "Dallas", "Dallas", true);
    places.push(l2);
    locations.L2 = {
      id: l2.id,
      publicId: l2.publicId,
      orgId: orgB,
      timezone: l2.timezone,
    };
  }
  if (fixture === "onboarding-store") {
    const l9 = placeRecord(orgA, "Unopened", "Austin", false);
    places.push(l9);
    locations.L9 = {
      id: l9.id,
      publicId: l9.publicId,
      orgId: orgA,
      timezone: l9.timezone,
    };
  }
  const roster: Record<string, Person | undefined> = {
    ownerA: person("owner-a@example.test", "+15125551001"),
    managerA: person("manager-a@example.test", "+15125551002"),
    attendantA: person("attendant-a@example.test", "+15125551003"),
    csA: person("cs-a@example.test", "+15125551004"),
    opsStaff: person("ops@example.test", "+15125551005"),
    ownerB:
      fixture === "two-tenants"
        ? person("owner-b@example.test", "+15125551006")
        : undefined,
  };
  for (const [key, value] of Object.entries(roster)) {
    if (value) peopleById.set(value.id, { key, person: value });
  }
  seed = {
    orgs: { A: { id: orgA }, B: orgB ? { id: orgB } : undefined },
    locations,
    machines: { L1: machines() },
    people: roster,
    camera: {
      connectionId: randomBytes(16).toString("hex"),
      secret: randomBytes(24).toString("hex"),
      orgUuid: randomUUID(),
      locationUuids: { L1: randomUUID() },
      devices: { "L1.floor": randomUUID() },
      instances: {
        DOOR_PROPPED: instance("ACTIVE"),
        PERSON_AFTER_HOURS: instance("ACTIVE"),
        TRASH_OVERFLOW: instance("SHADOW"),
      },
    },
  };
  return seed;
}

export function claimsFor(personId: string) {
  const found = peopleById.get(personId);
  if (!found || !seed) return null;
  const orgA = seed.orgs.A?.id;
  const orgB = seed.orgs.B?.id;
  const l1 = seed.locations.L1?.id ?? null;
  const l2 = seed.locations.L2?.id ?? null;
  if (found.key === "ownerA" && orgA) {
    return {
      tenantId: orgA,
      principalId: personId,
      locationId: l1,
      accountKind: "OPERATOR" as const,
    };
  }
  if (found.key === "ownerB" && orgB) {
    return {
      tenantId: orgB,
      principalId: personId,
      locationId: l2,
      accountKind: "OPERATOR" as const,
    };
  }
  if (!orgA) return null;
  return {
    tenantId: orgA,
    principalId: personId,
    locationId: l1,
    accountKind: "STAFF" as const,
  };
}

export function placeByPublicId(publicId: string) {
  return places.find((place) => place.publicId === publicId) ?? null;
}

export function placeById(id: string) {
  return places.find((place) => place.id === id) ?? null;
}

export function orgVisible(tenantId: string, orgId: string) {
  return tenantId === orgId;
}

export function setProviderMode(provider: string, mode: string) {
  providers.set(provider, mode);
}

export function providerMode(provider: string) {
  return providers.get(provider) ?? "OK";
}

export function listOutbox(filter: { to?: string; channel?: string }) {
  return outbox.filter((message) => {
    if (filter.to && message.to !== filter.to) return false;
    if (filter.channel && message.channel !== filter.channel) return false;
    return true;
  });
}

function chicagoMinutes(ms: number) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);
  return hour * 60 + minute;
}

export function withinHours(place: Place, ms = nowMs) {
  const minute = chicagoMinutes(ms);
  const [openH, openM] = place.open.split(":").map(Number);
  const [closeH, closeM] = place.close.split(":").map(Number);
  const open = openH * 60 + openM;
  const close = closeH * 60 + closeM;
  return minute >= open && minute < close;
}

export function publicLocation(place: Place) {
  const ids = seed?.machines.L1;
  const rows = [
    ["W1", "Washer 1", "WASHER"],
    ["W2", "Washer 2", "WASHER"],
    ["W3", "Washer 3", "WASHER"],
    ["D1", "Dryer 1", "DRYER"],
    ["D2", "Dryer 2", "DRYER"],
  ] as const;
  return {
    name: place.name,
    city: place.city,
    timezone: place.timezone,
    hours: place.activated ? { open: place.open, close: place.close } : null,
    machines: place.activated
      ? rows.map(([key, name, kind]) => ({
          machineId: ids?.[key] ?? key,
          name,
          kind,
          customerStatus: cases.some(
            (item) =>
              item.family === "MACHINE_HEALTH" &&
              item.machineId === ids?.[key] &&
              item.lifecycleState !== "CLOSED",
          )
            ? ("SUSPECTED_OUT_OF_SERVICE" as const)
            : ("AVAILABLE" as const),
        }))
      : [],
  };
}

function queueSms(phone: string, body: string, caseId?: string) {
  outbox.push({
    id: randomUUID(),
    channel: "SMS",
    to: phone,
    body,
    createdAt: new Date(nowMs).toISOString(),
    deliveryState: "QUEUED",
    caseId,
  });
}

export function startAccess(input: {
  publicId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}) {
  const place = placeByPublicId(input.publicId);
  if (!place) return { status: 404 as const, code: "NOT_FOUND" };
  if (!input.firstName.trim() || !input.phone.trim())
    return { status: 400 as const, code: "INVALID_INPUT" };
  if (!input.email.trim()) return { status: 400 as const, code: "EMAIL_REQUIRED" };
  if (!place.activated)
    return { status: 409 as const, code: "LOCATION_NOT_ACTIVE" };
  const prior = phoneStarts.get(input.phone) ?? 0;
  if (prior >= 5) return { status: 429 as const, code: "RATE_LIMITED" };
  phoneStarts.set(input.phone, prior + 1);
  const code = String(100000 + (randomBytes(2).readUInt16BE(0) % 900000));
  const id = randomUUID();
  verifications.set(id, {
    id,
    publicId: place.publicId,
    firstName: input.firstName.trim(),
    phone: input.phone,
    code,
    createdAt: nowMs,
    attempts: 0,
    voided: false,
  });
  queueSms(input.phone, `Your code is ${code}`);
  return {
    status: 202 as const,
    body: {
      verificationId: id,
      state: "VERIFICATION_STARTED",
      channel: "SMS",
    },
  };
}

export function verifyAccess(verificationId: string, code: string) {
  const row = verifications.get(verificationId);
  if (!row) return { status: 400 as const, code: "VERIFICATION_FAILED" };
  if (nowMs - row.createdAt > 10 * 60 * 1000)
    return { status: 400 as const, code: "VERIFICATION_EXPIRED" };
  if (row.voided) return { status: 429 as const, code: "RATE_LIMITED" };
  if (row.code !== code) {
    row.attempts += 1;
    if (row.attempts >= 5) {
      row.voided = true;
      return { status: 429 as const, code: "RATE_LIMITED" };
    }
    return { status: 400 as const, code: "VERIFICATION_FAILED" };
  }
  const visitor: Visitor = {
    id: randomUUID(),
    firstName: row.firstName,
    publicId: row.publicId,
    phone: row.phone,
  };
  visitors.set(visitor.id, visitor);
  const place = placeByPublicId(row.publicId);
  return {
    status: 200 as const,
    visitor,
    body: {
      state: place && withinHours(place) ? "ACCESS_READY" : "VERIFIED",
      firstName: visitor.firstName,
      locationPublicId: visitor.publicId,
    },
  };
}

export function visitorById(id: string) {
  return visitors.get(id) ?? null;
}

export function forgetVisitor(id: string) {
  visitors.delete(id);
}

const REF = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function caseRef() {
  const bytes = randomBytes(6);
  let tail = "";
  for (const byte of bytes) tail += REF[byte % REF.length];
  return `BW-${tail}`;
}

export function addReport(input: {
  visitorId: string | null;
  publicId: string;
  kind: string;
  text: string;
  machineId?: string;
}) {
  const place = placeByPublicId(input.publicId);
  if (!place) return { status: 404 as const, code: "NOT_FOUND" };
  const anonymous = ["WET_FLOOR", "CANNOT_GET_IN", "UNSAFE"].includes(input.kind);
  if (!input.visitorId && !anonymous)
    return { status: 401 as const, code: "UNAUTHENTICATED" };
  if (input.machineId) {
    const known = Object.values(seed?.machines.L1 ?? {});
    if (!known.includes(input.machineId))
      return { status: 404 as const, code: "NOT_FOUND" };
  }
  const ref = caseRef();
  const openedAt = new Date(nowMs).toISOString();
  const priority =
    input.kind === "UNSAFE"
      ? "P0"
      : input.kind === "WET_FLOOR" || input.kind === "CANNOT_GET_IN"
        ? "P1"
        : "P2";
  const opened = blankCase({
    locationId: place.id,
    kind: input.kind,
    family: "CUSTOMER_REPORT",
    machineId: input.machineId,
    queue: "OPERATIONS",
    priority,
    title: input.text.slice(0, 80) || input.kind,
    visitorId: input.visitorId,
    text: input.text,
  });
  opened.caseRef = ref;
  opened.openedAt = openedAt;
  cases.push(opened);
  const conversationId = randomUUID();
  opened.conversationId = conversationId;
  const reply = {
    messageId: randomUUID(),
    speaker: "FREEBYRD" as const,
    displayName: "FreeByrd",
    text: `You told us ${input.text}. We've recorded that. Reference ${ref}.`,
    templateKey:
      input.kind === "CARD_NO_START"
        ? "REPORT_RECEIVED_PAYMENT"
        : "REPORT_RECEIVED_MACHINE",
    at: openedAt,
  };
  conversations.set(conversationId, {
    conversationId,
    caseRef: ref,
    visitorId: input.visitorId,
    locationId: place.id,
    messages: [reply],
  });
  return {
    status: 201 as const,
    body: { caseRef: ref, conversationId, reply },
  };
}

function blankCase(input: {
  locationId: string;
  kind: string;
  family: string;
  machineId?: string;
  queue: "OPERATIONS" | "SECURITY";
  priority: "P0" | "P1" | "P2" | "P3";
  title: string;
  visitorId: string | null;
  text: string;
}): CaseRecord {
  const at = new Date(nowMs).toISOString();
  return {
    caseId: randomUUID(),
    caseRef: caseRef(),
    locationId: input.locationId,
    kind: input.kind,
    family: input.family,
    machineId: input.machineId,
    queue: input.queue,
    priority: input.priority,
    openedAt: at,
    title: input.title,
    lifecycleState: "NEW",
    ownerStatus: "NEEDS_YOU",
    accepted: false,
    visitorId: input.visitorId,
    conversationId: null,
    relatedCaseIds: [],
    timeline: [{ at, actor: { type: "FREEBYRD" }, action: "CREATED" }],
    notes: [],
    evidence: [],
    facts: input.text
      ? [{ source: "CUSTOMER_REPORT", verified: false, text: input.text }]
      : [],
    configRevision: 1,
  };
}

function detail(row: CaseRecord) {
  return {
    caseId: row.caseId,
    caseRef: row.caseRef,
    locationId: row.locationId,
    kind: row.kind,
    family: row.family,
    machineId: row.machineId ?? null,
    queue: row.queue,
    priority: row.priority,
    lifecycleState: row.lifecycleState,
    ownerStatus: row.ownerStatus,
    responsibility: {
      party: row.assigneeId ? "DELEGATE" : "OWNER",
      personId: row.assigneeId,
      accepted: row.accepted,
    },
    timeline: row.timeline,
    availableActions:
      row.queue === "SECURITY"
        ? [{ action: "ACKNOWLEDGE", allowed: true }]
        : [
            { action: "ACKNOWLEDGE", allowed: true },
            { action: "CLOSE", allowed: true },
          ],
    customerConversationIds: row.conversationId ? [row.conversationId] : [],
    relatedCaseIds: row.relatedCaseIds,
    facts: row.facts,
    evidence: row.evidence,
    closure: row.closure ?? null,
    configRevision: row.configRevision,
    decisionRequest: row.refund
      ? {
          decisionId: row.refund.refundRequestId,
          action: "REFUND",
          state: row.refund.state === "PENDING_APPROVAL" ? "OPEN" : "DECIDED",
          costCents: row.refund.amountCents,
        }
      : null,
    refundRequests: row.refund
      ? [
          {
            refundRequestId: row.refund.refundRequestId,
            state: row.refund.state,
            amountCents: row.refund.amountCents,
          },
        ]
      : [],
  };
}

function visibleCase(caseId: string, tenantId: string) {
  const row = cases.find((item) => item.caseId === caseId);
  if (!row) return null;
  const place = placeById(row.locationId);
  if (!place || place.orgId !== tenantId) return null;
  return row;
}

export function caseFor(caseId: string, tenantId: string) {
  const row = visibleCase(caseId, tenantId);
  return row ? detail(row) : null;
}

export function acknowledgeCase(caseId: string, tenantId: string, personId: string) {
  const row = visibleCase(caseId, tenantId);
  if (!row) return { status: 404 as const, code: "NOT_FOUND" };
  row.timeline.push({
    at: new Date(nowMs).toISOString(),
    actor: { type: "PERSON", personId },
    action: "ACKNOWLEDGED",
  });
  return { status: 200 as const };
}

export function assignCase(
  caseId: string,
  tenantId: string,
  personId: string,
  assigneeId: string,
) {
  const row = visibleCase(caseId, tenantId);
  if (!row) return { status: 404 as const, code: "NOT_FOUND" };
  row.assigneeId = assigneeId;
  row.accepted = false;
  row.lifecycleState = "IN_PROGRESS";
  row.timeline.push({
    at: new Date(nowMs).toISOString(),
    actor: { type: "PERSON", personId },
    action: "ASSIGNED",
  });
  return { status: 200 as const };
}

export function acceptCase(caseId: string, tenantId: string, personId: string) {
  const row = visibleCase(caseId, tenantId);
  if (!row) return { status: 404 as const, code: "NOT_FOUND" };
  if (row.assigneeId !== personId)
    return { status: 403 as const, code: "NOT_ASSIGNEE" };
  row.accepted = true;
  row.timeline.push({
    at: new Date(nowMs).toISOString(),
    actor: { type: "PERSON", personId },
    action: "ACCEPTED",
  });
  return { status: 200 as const };
}

export function closeCase(
  caseId: string,
  tenantId: string,
  personId: string,
  accountKind: string,
  body: Record<string, unknown>,
  raw: string,
  idempotencyKey: string,
) {
  if (accountKind !== "OPERATOR")
    return { status: 403 as const, code: "NOT_CLOSER" };
  const stored = commands.get(`close:${idempotencyKey}`);
  if (stored) {
    if (stored.body !== raw)
      return { status: 409 as const, code: "IDEMPOTENCY_KEY_REUSED" };
    return { status: stored.status, payload: stored.payload, replay: true };
  }
  const row = visibleCase(caseId, tenantId);
  if (!row) return { status: 404 as const, code: "NOT_FOUND" };
  if (row.lifecycleState === "CLOSED")
    return { status: 409 as const, code: "INVALID_TRANSITION" };
  const disposition = String(body.disposition ?? "");
  const evidence = Array.isArray(body.evidence) ? body.evidence : [];
  if (disposition === "RESOLVED_VERIFIED" && evidence.length === 0)
    return { status: 422 as const, code: "EVIDENCE_REQUIRED" };
  if (
    disposition === "CLOSED_UNRESOLVED_AUTHORIZED" &&
    (!textOf(body.reason) || !textOf(body.uncertainty))
  )
    return { status: 422 as const, code: "UNCERTAINTY_REQUIRED" };
  if (row.conversationId && body.customerCommunication == null)
    return { status: 422 as const, code: "COMMUNICATION_OWNER_REQUIRED" };
  row.lifecycleState = "CLOSED";
  row.ownerStatus =
    disposition === "RESOLVED_VERIFIED" ? "COMPLETED" : "WORTH_KNOWING";
  row.closure = { disposition };
  row.evidence = evidence.map((item) => {
    const record = item as Record<string, unknown>;
    return { type: textOf(record.type), note: textOf(record.note) };
  });
  row.timeline.push({
    at: new Date(nowMs).toISOString(),
    actor: { type: "PERSON", personId },
    action: "CLOSED",
    reason: textOf(body.reason) || textOf(body.resolutionNote),
  });
  const payload = { ok: true };
  commands.set(`close:${idempotencyKey}`, { body: raw, status: 200, payload });
  return { status: 200 as const, payload, replay: false };
}

function textOf(value: unknown) {
  return typeof value === "string" ? value : "";
}

export function reopenCase(
  caseId: string,
  tenantId: string,
  personId: string,
  reason: string,
) {
  const row = visibleCase(caseId, tenantId);
  if (!row) return { status: 404 as const, code: "NOT_FOUND" };
  row.lifecycleState = "IN_PROGRESS";
  row.ownerStatus = "NEEDS_YOU";
  row.closure = undefined;
  row.timeline.push({
    at: new Date(nowMs).toISOString(),
    actor: { type: "PERSON", personId },
    action: "REOPENED",
    reason,
  });
  return { status: 200 as const };
}

export function correctCase(
  caseId: string,
  tenantId: string,
  personId: string,
  reason: string,
) {
  const reopened = reopenCase(caseId, tenantId, personId, reason);
  if (reopened.status !== 200) return reopened;
  const row = visibleCase(caseId, tenantId);
  if (row) {
    row.timeline.push({
      at: new Date(nowMs).toISOString(),
      actor: { type: "PERSON", personId },
      action: "CORRECTED",
      reason,
    });
  }
  return { status: 200 as const };
}

export function addNote(caseId: string, tenantId: string, text: string) {
  const row = visibleCase(caseId, tenantId);
  if (!row) return { status: 404 as const, code: "NOT_FOUND" };
  row.notes.push(text);
  return { status: 201 as const };
}

export function addStaffMessage(
  caseId: string,
  tenantId: string,
  personId: string,
  text: string,
) {
  const row = visibleCase(caseId, tenantId);
  if (!row) return { status: 404 as const, code: "NOT_FOUND" };
  if (!row.conversationId)
    return { status: 409 as const, code: "NO_CUSTOMER_THREAD" };
  const conv = conversations.get(row.conversationId);
  if (!conv) return { status: 409 as const, code: "NO_CUSTOMER_THREAD" };
  conv.messages.push({
    messageId: randomUUID(),
    speaker: "STAFF",
    displayName: "The store",
    text,
    at: new Date(nowMs).toISOString(),
  });
  row.timeline.push({
    at: new Date(nowMs).toISOString(),
    actor: { type: "PERSON", personId },
    action: "CUSTOMER_MESSAGE",
  });
  return { status: 201 as const };
}

export function addCustomerLine(
  conversationId: string,
  visitorId: string,
  text: string,
) {
  const row = conversations.get(conversationId);
  if (!row || row.visitorId !== visitorId)
    return { status: 404 as const, code: "NOT_FOUND" };
  row.messages.push({
    messageId: randomUUID(),
    speaker: "CUSTOMER",
    displayName: "You",
    text,
    at: new Date(nowMs).toISOString(),
  });
  return { status: 201 as const };
}

export function hoursAnswer(publicId: string, text: string) {
  const place = placeByPublicId(publicId);
  if (!place) return { status: 404 as const, code: "NOT_FOUND" };
  const id = randomUUID();
  return {
    status: 201 as const,
    body: {
      conversationId: id,
      caseRef: null,
      messages: [
        {
          messageId: randomUUID(),
          speaker: "FREEBYRD",
          displayName: "FreeByrd",
          text: /hour|close|open/i.test(text)
            ? "The store closes at 10 PM."
            : "That question is not answered here.",
          at: new Date(nowMs).toISOString(),
        },
      ],
    },
  };
}

const REFUND_REASONS = new Set([
  "NOT_STARTED",
  "INTERRUPTED",
  "DUPLICATE_CHARGE",
  "CAPTURED_NO_SERVICE",
]);

export function requestRefund(
  caseId: string,
  tenantId: string,
  amountCents: unknown,
  reason: string,
  raw: string,
  idempotencyKey: string,
) {
  const stored = commands.get(`refund:${idempotencyKey}`);
  if (stored) {
    if (stored.body !== raw)
      return { status: 409 as const, code: "IDEMPOTENCY_KEY_REUSED" };
    return { status: stored.status, payload: stored.payload, replay: true };
  }
  const row = visibleCase(caseId, tenantId);
  if (!row) return { status: 404 as const, code: "NOT_FOUND" };
  if (typeof amountCents !== "number" || !Number.isInteger(amountCents) || amountCents <= 0)
    return { status: 400 as const, code: "INVALID_AMOUNT" };
  if (amountCents > 1000) return { status: 422 as const, code: "OVER_CEILING" };
  if (!REFUND_REASONS.has(reason))
    return { status: 400 as const, code: "INVALID_REASON" };
  if (row.kind !== "CARD_NO_START")
    return { status: 422 as const, code: "NOT_ELIGIBLE" };
  if (row.refund) return { status: 409 as const, code: "REMEDY_ALREADY_REQUESTED" };
  const visitorId = row.visitorId ?? "";
  const previous = refundsByVisitor.get(visitorId);
  if (previous != null && nowMs - previous < 24 * 60 * 60 * 1000)
    return {
      status: 422 as const,
      code: "LIMIT_EXCEEDED",
      limit: "1 per 24 hours",
    };
  if (locationRefundCents + amountCents > 15000)
    return {
      status: 422 as const,
      code: "LIMIT_EXCEEDED",
      limit: "$150 per day",
    };
  const refundRequestId = randomUUID();
  row.refund = {
    refundRequestId,
    amountCents,
    reason,
    state: "PENDING_APPROVAL",
    visitorId,
  };
  refundsByVisitor.set(visitorId, nowMs);
  locationRefundCents += amountCents;
  const conv = row.conversationId ? conversations.get(row.conversationId) : null;
  conv?.messages.push({
    messageId: randomUUID(),
    speaker: "FREEBYRD",
    displayName: "FreeByrd",
    text: "I've sent this to the authorized reviewer. No decision has been made yet.",
    templateKey: "REFUND_UNDER_REVIEW",
    at: new Date(nowMs).toISOString(),
  });
  const payload = { refundRequestId, state: "PENDING_APPROVAL" };
  commands.set(`refund:${idempotencyKey}`, { body: raw, status: 201, payload });
  return { status: 201 as const, payload, replay: false };
}

export function homeView(locationId: string, tenantId: string) {
  const place = placeById(locationId);
  if (!place || place.orgId !== tenantId) return null;
  const open = cases.filter(
    (item) => item.locationId === locationId && item.lifecycleState !== "CLOSED",
  );
  const asItem = (item: CaseRecord) => ({
    caseId: item.caseId,
    caseRef: item.caseRef,
    title: item.title,
    priority: item.priority,
    queue: item.queue,
    status: item.ownerStatus,
    openedAt: item.openedAt,
  });
  const urgent = open.filter((item) =>
    ["WET_FLOOR", "CANNOT_GET_IN", "UNSAFE"].includes(item.kind),
  );
  return {
    locationId,
    asOf: new Date(nowMs).toISOString(),
    headline: "This store is not calm.",
    calm: false,
    coverage: { state: "UNKNOWN" as const, gaps: [] },
    needsYou: [],
    urgent: urgent.map(asItem),
    counts: {
      needsYou: 0,
      urgent: urgent.length,
      beingHandled: 0,
      waitingOnSomeone: 0,
      checking: 0,
    },
  };
}

export function serviceDesk(locationId: string, tenantId: string) {
  const place = placeById(locationId);
  if (!place || place.orgId !== tenantId) return null;
  return cases
    .filter(
      (item) =>
        item.locationId === locationId &&
        item.queue === "OPERATIONS" &&
        item.conversationId,
    )
    .map((item) => ({
      caseId: item.caseId,
      caseRef: item.caseRef,
      title: item.title,
    }));
}

export function notificationSettings() {
  return {
    required: [
      { type: "SAFETY_P0_P1", locked: true },
      { type: "REPEAT_MACHINE", locked: true },
      { type: "APPROVAL_DECISION", locked: true },
      { type: "CANNOT_GET_IN", locked: true },
    ],
    quietHours: null,
  };
}

export function draftChange(changes: Record<string, unknown>) {
  for (const [key, value] of Object.entries(changes)) {
    if (key.startsWith("notifications.required.") && value === false)
      return { status: 422 as const, code: "REQUIRED_NOTICE_LOCKED" };
    if (key.startsWith("routing.") && value === "IGNORE")
      return { status: 422 as const, code: "SAFETY_ROUTE_LOCKED" };
  }
  return {
    status: 201 as const,
    body: { draftId: randomUUID(), state: "DRAFT" },
  };
}

export function runSpecJobs() {
  const reports = cases.filter(
    (item) =>
      item.family === "CUSTOMER_REPORT" &&
      item.machineId &&
      (item.kind === "WILL_NOT_START" || item.kind === "CARD_NO_START") &&
      item.lifecycleState !== "CLOSED",
  );
  const grouped = new Map<string, CaseRecord[]>();
  for (const item of reports) {
    const bucket = grouped.get(item.machineId!) ?? [];
    bucket.push(item);
    grouped.set(item.machineId!, bucket);
  }
  for (const [machineId, rows] of grouped) {
    const people = new Set(rows.map((item) => item.visitorId).filter(Boolean));
    if (people.size < 2) continue;
    let incident = cases.find(
      (item) =>
        item.family === "MACHINE_HEALTH" &&
        item.machineId === machineId &&
        item.lifecycleState !== "CLOSED",
    );
    if (!incident) {
      incident = blankCase({
        locationId: rows[0].locationId,
        kind: "MACHINE_HEALTH",
        family: "MACHINE_HEALTH",
        machineId,
        queue: "OPERATIONS",
        priority: "P2",
        title: "Suspected out of service",
        visitorId: null,
        text: "",
      });
      incident.relatedCaseIds = rows.map((item) => item.caseId);
      cases.push(incident);
      const phone = seed?.people.managerA?.phone;
      if (phone)
        queueSms(
          phone,
          "Two customers reported the same machine. Nothing is verified.",
          incident.caseId,
        );
    } else {
      incident.relatedCaseIds = rows.map((item) => item.caseId);
    }
  }
  for (const delivery of pendingCamera.splice(0)) {
    const knownLocation = seed?.camera.locationUuids.L1 === delivery.locationUuid;
    const knownDevice = seed?.camera.devices["L1.floor"] === delivery.deviceUuid;
    const instance = Object.entries(seed?.camera.instances ?? {}).find(
      ([, value]) => value.ruleUuid === delivery.ruleUuid,
    );
    if (!knownLocation || !knownDevice || !instance) {
      quarantine.push({
        id: randomUUID(),
        reason: !knownLocation
          ? "UNKNOWN_LOCATION"
          : !knownDevice
            ? "UNKNOWN_DEVICE"
            : "UNKNOWN_RULE",
        receivedAt: new Date(nowMs).toISOString(),
      });
      continue;
    }
    if (cameraEvents.some((event) => event.uuid === delivery.uuid)) {
      cameraEvents.push({
        status: "DUPLICATE",
        source: "WEBHOOK",
        uuid: delivery.uuid,
      });
      continue;
    }
    const [name, spec] = instance;
    if (spec.state === "SHADOW") {
      cameraEvents.push({
        status: "RECORDED_SHADOW",
        source: "WEBHOOK",
        uuid: delivery.uuid,
      });
      continue;
    }
    const security = name === "PERSON_AFTER_HOURS";
    const opened = blankCase({
      locationId: seed?.locations.L1?.id ?? "",
      kind: name,
      family: security ? "SECURITY" : "CAMERA_OPERATIONAL",
      queue: security ? "SECURITY" : "OPERATIONS",
      priority: "P1",
      title: security ? "Person after hours" : "Door propped",
      visitorId: null,
      text: "",
    });
    opened.facts = [
      { source: "PROVIDER", verified: false, text: "Value is unknown." },
    ];
    cases.push(opened);
    cameraEvents.push({
      status: "CASE_CREATED",
      source: "WEBHOOK",
      uuid: delivery.uuid,
    });
  }
}

export function acceptCamera(connectionId: string, raw: string, signature: string) {
  if (!seed || connectionId !== seed.camera.connectionId)
    return { status: 404 as const, code: "UNKNOWN_CONNECTION" };
  const expected = createHmac("sha1", seed.camera.secret).update(raw).digest("hex");
  const presented = signature.replace(/^sha1=/i, "");
  if (!signature || presented !== expected)
    return { status: 401 as const, code: "BAD_SIGNATURE" };
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return { status: 400 as const, code: "BAD_BODY" };
  }
  pendingCamera.push({
    uuid: textOf(parsed.uuid) || randomUUID(),
    ruleUuid: textOf(parsed.ruleUuid),
    deviceUuid: textOf(parsed.deviceUuid),
    locationUuid: textOf(parsed.locationUuid),
  });
  return { status: 202 as const, body: { accepted: true } };
}

export function providerEvents() {
  return cameraEvents.map((event) => ({ ...event }));
}

export function quarantineItems() {
  return quarantine.map((item) => ({ ...item }));
}

export function conversationFor(id: string, visitorId: string | null) {
  const row = conversations.get(id);
  if (!row || !visitorId || row.visitorId !== visitorId) return null;
  return row;
}

export function openWork(locationId: string, tenantId: string, queue: string) {
  const place = placeById(locationId);
  if (!place || place.orgId !== tenantId) return null;
  return cases
    .filter(
      (item) =>
        item.locationId === locationId &&
        item.queue === queue &&
        item.lifecycleState !== "CLOSED",
    )
    .map((item) => ({
      caseId: item.caseId,
      caseRef: item.caseRef,
      title: item.title,
      priority: item.priority,
      queue: item.queue,
      status: item.ownerStatus,
      responsibility: {
        party: item.assigneeId ? "DELEGATE" : "OWNER",
        accepted: item.accepted,
      },
      openedAt: item.openedAt,
    }));
}

export function rememberUnlock(key: string, rawBody: string, result: string) {
  const existing = unlocks.get(key);
  if (!existing) {
    const requestId = randomUUID();
    unlocks.set(key, { requestId, body: rawBody, result });
    return { replay: false, requestId, result };
  }
  if (existing.body !== rawBody) return { conflict: true as const };
  return {
    replay: true,
    requestId: existing.requestId,
    result: existing.result,
  };
}
