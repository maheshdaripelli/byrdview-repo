import {
  canonicalDigest,
  hexPart,
  intPart,
  sha256Utf8,
  timestampPart,
  uuidPart,
  type CanonicalPart,
} from "./canonical.js";
import {
  U6_M403_LOCAL_SYNTHETIC_IMPLEMENTATION_LITERAL,
  U6_M403_SEALED_LITERALS,
  type U6AdapterInboundVerificationRequestV1,
  type U6AdapterReadResultRequestV1,
  type U6AdapterRegistryFactReadRequestV1,
  type U6NestedRawIngressEnvelope,
} from "./m403-contracts.js";

/** Server UTC timestamp part: canonical text as returned by the server, or a millisecond-precision Date. */
export const serverTimestampPart = (
  value: Date | string | null,
): CanonicalPart => (typeof value === "string" ? value : timestampPart(value));

/** M403 §4.1 prefix: "<contract-name>|1|". */
const m403Prefix = (contractName: string): string => `${contractName}|1|`;

export const u6M403Digest = (
  contractName: string,
  parts: readonly CanonicalPart[],
): Buffer => canonicalDigest(m403Prefix(contractName), parts);

export const U6_M403_SEALED_DIGESTS = Object.freeze({
  adapterFixture: sha256Utf8(U6_M403_SEALED_LITERALS.adapterFixture),
  transportClaim: sha256Utf8(U6_M403_SEALED_LITERALS.transportClaim),
  rateWindow: sha256Utf8(U6_M403_SEALED_LITERALS.rateWindow),
  localSyntheticImplementation: sha256Utf8(
    U6_M403_LOCAL_SYNTHETIC_IMPLEMENTATION_LITERAL,
  ),
});

export function inboundVerificationRequestDigest(
  r: Omit<U6AdapterInboundVerificationRequestV1, "request_digest">,
): Buffer {
  return u6M403Digest(r.contract_name, [
    r.contract_name,
    r.contract_version,
    uuidPart(r.request_id),
    uuidPart(r.idempotency_key),
    uuidPart(r.tenant_id),
    uuidPart(r.location_id),
    r.scope_kind,
    uuidPart(r.principal_ref),
    uuidPart(r.actor_ref),
    uuidPart(r.correlation_id),
    uuidPart(r.causation_id),
    uuidPart(r.provider_connection_id),
    hexPart(r.expected_connection_digest),
    intPart(r.expected_connection_version),
    uuidPart(r.adapter_registry_id),
    hexPart(r.adapter_implementation_digest),
    uuidPart(r.adapter_mapping_revision_id),
    hexPart(r.mapping_revision_digest),
    hexPart(r.transport_auth_claim_digest),
    hexPart(r.message_digest),
    hexPart(r.local_fixture_digest),
  ]);
}

/** Server record digest = M403 result digest over the return fields except itself. */
export function inboundVerificationRecordDigest(row: {
  request_id: string;
  adapter_inbound_verification_id: string;
  verification_result: string;
  classification: string;
  reason_code: string;
  recorded_at_utc: Date | string;
}): Buffer {
  return u6M403Digest("freebyrd.u6.adapter-inbound-verification", [
    uuidPart(row.request_id),
    uuidPart(row.adapter_inbound_verification_id),
    row.verification_result,
    row.classification,
    row.reason_code,
    serverTimestampPart(row.recorded_at_utc),
  ]);
}

/** M301 literal U5 envelope digest, recomputed independently by the submit port. */
export function nestedRawIngressEnvelopeDigest(
  e: Omit<U6NestedRawIngressEnvelope, "request_digest">,
): Buffer {
  return canonicalDigest("freebyrd.u5.raw-ingress-envelope/1|", [
    uuidPart(e.tenant_id),
    uuidPart(e.location_id),
    e.scope_kind,
    uuidPart(e.principal_ref),
    uuidPart(e.actor_ref),
    hexPart(e.provenance_digest),
    e.classification,
    timestampPart(e.occurred_at_utc),
    timestampPart(e.received_at_utc),
    e.source_kind,
    e.source_system_code,
    hexPart(e.source_delivery_key_hash),
    e.claimed_source_reference,
    e.claimed_source_schema,
    e.claimed_source_time_text,
    e.opaque_reference_class,
    e.opaque_storage_reference,
    hexPart(e.content_sha256),
    intPart(e.content_byte_length),
    e.redaction_profile_version,
  ]);
}

/** Outer submit digest; the nested envelope is represented by its own recomputed request digest. */
export function readResultRequestDigest(
  r: Omit<U6AdapterReadResultRequestV1, "request_digest">,
): Buffer {
  return u6M403Digest(r.contract_name, [
    r.contract_name,
    r.contract_version,
    uuidPart(r.request_id),
    uuidPart(r.idempotency_key),
    uuidPart(r.tenant_id),
    uuidPart(r.location_id),
    r.scope_kind,
    uuidPart(r.principal_ref),
    uuidPart(r.actor_ref),
    uuidPart(r.correlation_id),
    uuidPart(r.causation_id),
    uuidPart(r.provider_connection_id),
    hexPart(r.expected_connection_digest),
    intPart(r.expected_connection_version),
    uuidPart(r.adapter_registry_id),
    hexPart(r.adapter_implementation_digest),
    uuidPart(r.adapter_mapping_revision_id),
    hexPart(r.mapping_revision_digest),
    uuidPart(r.adapter_read_cursor_id),
    r.cursor_partition_code,
    intPart(r.expected_cursor_version),
    intPart(r.expected_next_sequence),
    intPart(r.lease_generation),
    hexPart(r.lease_token_hash),
    intPart(r.source_sequence),
    uuidPart(r.adapter_inbound_verification_id),
    hexPart(r.verification_record_digest),
    hexPart(r.raw_ingress_envelope.request_digest),
    hexPart(r.local_fixture_digest),
    hexPart(r.rate_window_reference_digest),
  ]);
}

type ReadResultRow = {
  request_id: string;
  adapter_source_observation_id: string | null;
  source_observation_digest: Buffer | null;
  adapter_inbound_verification_id: string | null;
  verification_record_digest: Buffer | null;
  lineage_id: string | null;
  evidence_reference_id: string | null;
  evidence_reference_digest: Buffer | null;
  lineage_state: string | null;
  classification: string;
  reason_code: string;
  recorded_at_utc: Date | string;
  cursor_next_sequence: number | null;
  cursor_expected_version: number | null;
  cursor_state: string | null;
};

/** Digest over the eight verbatim U5 capture fields (stored as u5_capture_result_digest). */
export function u5CaptureResultDigest(
  row: Pick<
    ReadResultRow,
    | "request_id"
    | "lineage_id"
    | "evidence_reference_id"
    | "evidence_reference_digest"
    | "lineage_state"
    | "classification"
    | "reason_code"
    | "recorded_at_utc"
  >,
): Buffer {
  return u6M403Digest("freebyrd.u6.u5-capture-result", [
    uuidPart(row.request_id),
    uuidPart(row.lineage_id),
    uuidPart(row.evidence_reference_id),
    hexPart(row.evidence_reference_digest),
    row.lineage_state,
    row.classification,
    row.reason_code,
    serverTimestampPart(row.recorded_at_utc),
  ]);
}

/** source_observation_digest: return fields except itself and server_result_digest. */
export function sourceObservationDigest(row: ReadResultRow): Buffer {
  return u6M403Digest("freebyrd.u6.adapter-source-observation", [
    uuidPart(row.request_id),
    uuidPart(row.adapter_source_observation_id),
    uuidPart(row.adapter_inbound_verification_id),
    hexPart(row.verification_record_digest),
    uuidPart(row.lineage_id),
    uuidPart(row.evidence_reference_id),
    hexPart(row.evidence_reference_digest),
    row.lineage_state,
    row.classification,
    row.reason_code,
    serverTimestampPart(row.recorded_at_utc),
    intPart(row.cursor_next_sequence),
    intPart(row.cursor_expected_version),
    row.cursor_state,
  ]);
}

/** server_result_digest: every return field except itself. */
export function readResultServerDigest(row: ReadResultRow): Buffer {
  return u6M403Digest("freebyrd.u6.adapter-read-result", [
    uuidPart(row.request_id),
    uuidPart(row.adapter_source_observation_id),
    hexPart(row.source_observation_digest),
    uuidPart(row.adapter_inbound_verification_id),
    hexPart(row.verification_record_digest),
    uuidPart(row.lineage_id),
    uuidPart(row.evidence_reference_id),
    hexPart(row.evidence_reference_digest),
    row.lineage_state,
    row.classification,
    row.reason_code,
    serverTimestampPart(row.recorded_at_utc),
    intPart(row.cursor_next_sequence),
    intPart(row.cursor_expected_version),
    row.cursor_state,
  ]);
}

export function registryFactReadRequestDigest(
  r: Omit<U6AdapterRegistryFactReadRequestV1, "request_digest">,
): Buffer {
  return u6M403Digest(r.contract_name, [
    r.contract_name,
    r.contract_version,
    uuidPart(r.request_id),
    uuidPart(r.idempotency_key),
    uuidPart(r.tenant_id),
    uuidPart(r.location_id),
    r.scope_kind,
    uuidPart(r.principal_id),
    uuidPart(r.correlation_id),
    uuidPart(r.causation_id),
    uuidPart(r.adapter_registry_id),
    hexPart(r.expected_implementation_digest),
  ]);
}
