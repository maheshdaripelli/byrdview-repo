import { createHash } from "node:crypto";
import type { Pool } from "pg";

/**
 * A camera webhook is a local synthetic delivery until a work order opens another source kind.
 * Unit 6 submit_adapter_read_result_v1 is the door. That function calls Unit 5 capture_raw_ingress_v1.
 * Unit 4 and Unit 7 are not called: this slice takes no physical action and no agent is the caller.
 */
const ADAPTER_ID = "b6000000-0000-4000-8000-000000000002";
const SOURCE_KIND = "LOCAL_SYNTHETIC" as const;
const SOURCE_SYSTEM = "RHOMBUS_LOCAL_SYNTHETIC" as const;
const REDACTION = "U5_SYNTHETIC_REDACTION_V1" as const;
const OPAQUE_CLASS = "LOCAL_SYNTHETIC_OPAQUE_REFERENCE" as const;
const OCCURRED_AT = new Date("2026-10-01T00:00:00.000Z");
const RECEIVED_AT = new Date("2026-10-01T00:00:01.000Z");

const sha256 = (value: string | Buffer) =>
  createHash("sha256").update(value).digest();

const sealed = (literal: string) => sha256(literal);

export const CAMERA_UNIT_DIGESTS = Object.freeze({
  implementation: sealed(
    "freebyrd.u6.adapter-implementation/LOCAL_SYNTHETIC_READ_ADAPTER/1",
  ),
  adapterFixture: sealed("freebyrd.u6.m403.local-synthetic-adapter-fixture/1"),
  transportClaim: sealed("freebyrd.u6.m403.local-synthetic-transport-claim/1"),
  rateWindow: sealed("freebyrd.u6.m403.local-synthetic-rate-window/1"),
  provenance: sealed("freebyrd.u6.rhombus-local-synthetic-provenance/1"),
});

const CAMERA_REPLAY_REASONS = new Set([
  "U6_SOURCE_OBSERVATION_COLLISION",
  "U6_INBOUND_VERIFICATION_ALREADY_CONSUMED",
  "FB_U6_IDEMPOTENCY_CONFLICT",
]);

/** The port already kept these exact bytes. A second send must not open a second issue. */
export function cameraPortReplay(reason: string) {
  return CAMERA_REPLAY_REASONS.has(reason);
}

type Part = string | null;

function digest(prefix: string, parts: readonly Part[]) {
  let canonical = prefix;
  for (const part of parts) {
    canonical +=
      part === null ? "-1:" : `${Buffer.byteLength(part, "utf8")}:${part}`;
  }
  return sha256(canonical);
}

const uuidText = (value: string) => value.toLowerCase();
const hexText = (value: Buffer) => value.toString("hex");
const timeText = (value: Date) => value.toISOString().replace(/Z$/, "000Z");

function uuidFrom(label: string) {
  const bytes = Buffer.from(sha256(label).subarray(0, 16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export type CameraConnection = Readonly<{
  tenantId: string;
  principalId: string;
  providerConnectionId: string;
  connectionDigest: Buffer;
  connectionVersion: number;
  mappingRevisionId: string;
  mappingDigest: Buffer;
  cursorId: string;
  cursorPartition: string;
  cursorVersion: number;
  nextSequence: number;
  leaseGeneration: number;
  leaseTokenHash: Buffer;
}>;

export type CameraUnitRequest = Readonly<{
  contract_name: "freebyrd.u6.adapter-read-result";
  contract_version: "1";
  request_id: string;
  idempotency_key: string;
  tenant_id: string;
  location_id: string;
  scope_kind: "LOCATION";
  principal_ref: string;
  actor_ref: string;
  correlation_id: string;
  causation_id: string;
  provider_connection_id: string;
  expected_connection_digest: Buffer;
  expected_connection_version: number;
  adapter_registry_id: string;
  adapter_implementation_digest: Buffer;
  adapter_mapping_revision_id: string;
  mapping_revision_digest: Buffer;
  adapter_read_cursor_id: string;
  cursor_partition_code: string;
  expected_cursor_version: number;
  expected_next_sequence: number;
  lease_generation: number;
  lease_token_hash: Buffer;
  source_sequence: number;
  adapter_inbound_verification_id: string;
  verification_record_digest: Buffer;
  raw_ingress_envelope: {
    contract_name: "freebyrd.u5.raw-ingress-envelope";
    contract_version: "1";
    request_id: string;
    idempotency_key: string;
    tenant_id: string;
    location_id: string;
    scope_kind: "LOCATION";
    principal_ref: string;
    actor_ref: string;
    correlation_id: string;
    causation_id: string;
    request_digest: Buffer;
    provenance_digest: Buffer;
    classification: "INTERNAL";
    occurred_at_utc: Date;
    received_at_utc: Date;
    source_kind: "LOCAL_SYNTHETIC";
    source_system_code: "RHOMBUS_LOCAL_SYNTHETIC";
    source_delivery_key_hash: Buffer;
    claimed_source_reference: null;
    claimed_source_schema: null;
    claimed_source_time_text: null;
    opaque_reference_class: "LOCAL_SYNTHETIC_OPAQUE_REFERENCE";
    opaque_storage_reference: string;
    content_sha256: Buffer;
    content_byte_length: number;
    redaction_profile_version: "U5_SYNTHETIC_REDACTION_V1";
  };
  local_fixture_digest: Buffer;
  rate_window_reference_digest: Buffer;
  request_digest: Buffer;
}>;

/** The submit body Unit 6 will recompute. Same raw bytes and connection always produce the same digests. */
export function buildCameraVerification(
  locationId: string,
  raw: string,
  connection: CameraConnection,
  ids: {
    requestId: string;
    idempotencyKey: string;
    correlationId: string;
    causationId: string;
  },
) {
  const message = sha256(raw);
  const unsigned = {
    contract_name: "freebyrd.u6.adapter-inbound-verification" as const,
    contract_version: "1" as const,
    request_id: ids.requestId,
    idempotency_key: ids.idempotencyKey,
    tenant_id: connection.tenantId,
    location_id: locationId,
    scope_kind: "LOCATION" as const,
    principal_ref: connection.principalId,
    actor_ref: connection.principalId,
    correlation_id: ids.correlationId,
    causation_id: ids.causationId,
    provider_connection_id: connection.providerConnectionId,
    expected_connection_digest: connection.connectionDigest,
    expected_connection_version: connection.connectionVersion,
    adapter_registry_id: ADAPTER_ID,
    adapter_implementation_digest: CAMERA_UNIT_DIGESTS.implementation,
    adapter_mapping_revision_id: connection.mappingRevisionId,
    mapping_revision_digest: connection.mappingDigest,
    transport_auth_claim_digest: CAMERA_UNIT_DIGESTS.transportClaim,
    message_digest: message,
    local_fixture_digest: CAMERA_UNIT_DIGESTS.adapterFixture,
  };
  const request_digest = digest("freebyrd.u6.adapter-inbound-verification|1|", [
    unsigned.contract_name,
    unsigned.contract_version,
    uuidText(unsigned.request_id),
    uuidText(unsigned.idempotency_key),
    uuidText(unsigned.tenant_id),
    uuidText(unsigned.location_id),
    unsigned.scope_kind,
    uuidText(unsigned.principal_ref),
    uuidText(unsigned.actor_ref),
    uuidText(unsigned.correlation_id),
    uuidText(unsigned.causation_id),
    uuidText(unsigned.provider_connection_id),
    hexText(unsigned.expected_connection_digest),
    String(unsigned.expected_connection_version),
    uuidText(unsigned.adapter_registry_id),
    hexText(unsigned.adapter_implementation_digest),
    uuidText(unsigned.adapter_mapping_revision_id),
    hexText(unsigned.mapping_revision_digest),
    hexText(unsigned.transport_auth_claim_digest),
    hexText(unsigned.message_digest),
    hexText(unsigned.local_fixture_digest),
  ]);
  return { ...unsigned, request_digest };
}

export function buildCameraUnitRequest(
  locationId: string,
  raw: string,
  connection: CameraConnection,
  verification: { id: string; digest: Buffer },
): CameraUnitRequest {
  const content = sha256(raw);
  const requestId = uuidFrom(
    `freebyrd.camera.request|${locationId}|${hexText(content)}`,
  );
  const idempotencyKey = uuidFrom(
    `freebyrd.camera.idempotency|${locationId}|${hexText(content)}`,
  );
  const correlationId = uuidFrom(
    `freebyrd.camera.correlation|${locationId}|${hexText(content)}`,
  );
  const causationId = uuidFrom(
    `freebyrd.camera.causation|${locationId}|${hexText(content)}`,
  );
  const envelopeDigest = digest("freebyrd.u5.raw-ingress-envelope/1|", [
    uuidText(connection.tenantId),
    uuidText(locationId),
    "LOCATION",
    uuidText(connection.principalId),
    uuidText(connection.principalId),
    hexText(CAMERA_UNIT_DIGESTS.provenance),
    "INTERNAL",
    timeText(OCCURRED_AT),
    timeText(RECEIVED_AT),
    SOURCE_KIND,
    SOURCE_SYSTEM,
    hexText(content),
    null,
    null,
    null,
    OPAQUE_CLASS,
    `opaque:${hexText(content)}`,
    hexText(content),
    String(Buffer.byteLength(raw)),
    REDACTION,
  ]);
  const envelope = {
    contract_name: "freebyrd.u5.raw-ingress-envelope" as const,
    contract_version: "1" as const,
    request_id: requestId,
    idempotency_key: idempotencyKey,
    tenant_id: connection.tenantId,
    location_id: locationId,
    scope_kind: "LOCATION" as const,
    principal_ref: connection.principalId,
    actor_ref: connection.principalId,
    correlation_id: correlationId,
    causation_id: causationId,
    request_digest: envelopeDigest,
    provenance_digest: CAMERA_UNIT_DIGESTS.provenance,
    classification: "INTERNAL" as const,
    occurred_at_utc: OCCURRED_AT,
    received_at_utc: RECEIVED_AT,
    source_kind: SOURCE_KIND,
    source_system_code: SOURCE_SYSTEM,
    source_delivery_key_hash: content,
    claimed_source_reference: null,
    claimed_source_schema: null,
    claimed_source_time_text: null,
    opaque_reference_class: OPAQUE_CLASS,
    opaque_storage_reference: `opaque:${hexText(content)}`,
    content_sha256: content,
    content_byte_length: Buffer.byteLength(raw),
    redaction_profile_version: REDACTION,
  };
  const requestDigest = digest("freebyrd.u6.adapter-read-result|1|", [
    "freebyrd.u6.adapter-read-result",
    "1",
    uuidText(requestId),
    uuidText(idempotencyKey),
    uuidText(connection.tenantId),
    uuidText(locationId),
    "LOCATION",
    uuidText(connection.principalId),
    uuidText(connection.principalId),
    uuidText(correlationId),
    uuidText(causationId),
    uuidText(connection.providerConnectionId),
    hexText(connection.connectionDigest),
    String(connection.connectionVersion),
    uuidText(ADAPTER_ID),
    hexText(CAMERA_UNIT_DIGESTS.implementation),
    uuidText(connection.mappingRevisionId),
    hexText(connection.mappingDigest),
    uuidText(connection.cursorId),
    connection.cursorPartition,
    String(connection.cursorVersion),
    String(connection.nextSequence),
    String(connection.leaseGeneration),
    hexText(connection.leaseTokenHash),
    String(connection.nextSequence),
    uuidText(verification.id),
    hexText(verification.digest),
    hexText(envelopeDigest),
    hexText(CAMERA_UNIT_DIGESTS.adapterFixture),
    hexText(CAMERA_UNIT_DIGESTS.rateWindow),
  ]);
  return {
    contract_name: "freebyrd.u6.adapter-read-result",
    contract_version: "1",
    request_id: requestId,
    idempotency_key: idempotencyKey,
    tenant_id: connection.tenantId,
    location_id: locationId,
    scope_kind: "LOCATION",
    principal_ref: connection.principalId,
    actor_ref: connection.principalId,
    correlation_id: correlationId,
    causation_id: causationId,
    provider_connection_id: connection.providerConnectionId,
    expected_connection_digest: connection.connectionDigest,
    expected_connection_version: connection.connectionVersion,
    adapter_registry_id: ADAPTER_ID,
    adapter_implementation_digest: CAMERA_UNIT_DIGESTS.implementation,
    adapter_mapping_revision_id: connection.mappingRevisionId,
    mapping_revision_digest: connection.mappingDigest,
    adapter_read_cursor_id: connection.cursorId,
    cursor_partition_code: connection.cursorPartition,
    expected_cursor_version: connection.cursorVersion,
    expected_next_sequence: connection.nextSequence,
    lease_generation: connection.leaseGeneration,
    lease_token_hash: connection.leaseTokenHash,
    source_sequence: connection.nextSequence,
    adapter_inbound_verification_id: verification.id,
    verification_record_digest: verification.digest,
    raw_ingress_envelope: envelope,
    local_fixture_digest: CAMERA_UNIT_DIGESTS.adapterFixture,
    rate_window_reference_digest: CAMERA_UNIT_DIGESTS.rateWindow,
    request_digest: requestDigest,
  };
}

export type CameraPortRefusal = Readonly<{
  accepted: false;
  error: "UNIT_PORT_ABSENT" | "UNIT6_CONNECTION_UNBOUND";
  reason: string;
}>;

export type CameraPortDecision =
  | CameraPortRefusal
  | Readonly<{ accepted: true; duplicate: boolean; lineageId: string | null }>;

/** No store is bound to a Unit 6 connection. The sealed migrations do not contain a Rhombus connection. */
export function cameraConnection(): CameraConnection | null {
  return null;
}

export async function cameraSubmitPortPresent(pool: Pool) {
  const result = await pool.query<{ present: boolean }>(
    `SELECT EXISTS (
       SELECT 1
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'freebyrd_provider_adapters'
          AND p.proname = 'submit_adapter_read_result_v1'
     ) AS present`,
  );
  return result.rows[0]?.present === true;
}

export function refuseCameraPort(portPresent: boolean): CameraPortRefusal {
  return portPresent
    ? {
        accepted: false,
        error: "UNIT6_CONNECTION_UNBOUND",
        reason: "UNIT6_CONNECTION_UNBOUND",
      }
    : {
        accepted: false,
        error: "UNIT_PORT_ABSENT",
        reason: "submit_adapter_read_result_v1",
      };
}

export async function decideCameraPort(
  pool: Pool,
): Promise<CameraPortDecision> {
  if (cameraConnection() === null) {
    return refuseCameraPort(await cameraSubmitPortPresent(pool));
  }
  throw new Error("UNIT6_CONNECTION_BINDING_UNWIRED");
}

/** Stores whose simulated camera path has a Provider adapters binding. */
export async function cameraBindingCount(pool: Pool) {
  try {
    const result = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM byrdview.camera_binding`,
    );
    return Number(result.rows[0]?.n ?? 0);
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String(error.code)
        : "";
    if (code === "42P01") return 0;
    throw error;
  }
}

export function cameraBindingLine(count: number) {
  return count > 0
    ? `Camera webhooks follow Provider adapters for ${count} store ${count === 1 ? "binding" : "bindings"}.`
    : "Camera webhooks are closed. No store has a Provider adapters connection.";
}

export function cameraPortLine(refusal: CameraPortRefusal) {
  return refusal.error === "UNIT_PORT_ABSENT"
    ? "Camera webhooks are closed. Unit 6 submit_adapter_read_result_v1 is not on this database."
    : "Camera webhooks are closed. This store has no Unit 6 provider connection.";
}
