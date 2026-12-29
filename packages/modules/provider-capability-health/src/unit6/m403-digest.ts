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
  U6_M403_SEALED_HEALTH_LITERALS,
  type U6ReconciliationReadbackRequestV1,
  type U6U4CapabilityFactReadRequestV1,
} from "./m403-contracts.js";

/** M403 §4.1: sha256("<contract-name>|1|" || ordered length-prefixed fields). */
export const u6M403HealthDigest = (
  contractName: string,
  parts: readonly CanonicalPart[],
): Buffer => canonicalDigest(`${contractName}|1|`, parts);

const serverTimestampPart = (value: Date | string | null): CanonicalPart =>
  typeof value === "string" ? value : timestampPart(value);

export const U6_M403_SEALED_HEALTH_DIGESTS = Object.freeze({
  readbackFixture: sha256Utf8(U6_M403_SEALED_HEALTH_LITERALS.readbackFixture),
  capabilityProfile: sha256Utf8(
    U6_M403_SEALED_HEALTH_LITERALS.capabilityProfile,
  ),
});

export function reconciliationReadbackRequestDigest(
  r: Omit<U6ReconciliationReadbackRequestV1, "request_digest">,
): Buffer {
  return u6M403HealthDigest(r.contract_name, [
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
    uuidPart(r.reconciliation_capability_id),
    r.readback_contract_name,
    r.readback_contract_version,
    uuidPart(r.capability_manifest_id),
    hexPart(r.capability_manifest_digest),
    uuidPart(r.related_action_ref),
    hexPart(r.related_action_digest),
    uuidPart(r.related_ingress_ref),
    hexPart(r.related_ingress_digest),
    uuidPart(r.related_source_observation_ref),
    hexPart(r.related_source_observation_digest),
    hexPart(r.query_key_digest),
    hexPart(r.result_digest),
    r.readback_outcome,
    timestampPart(r.observed_at_utc),
    hexPart(r.local_fixture_digest),
    hexPart(r.evidence_digest),
    intPart(r.expected_capability_version),
    timestampPart(r.freshness_deadline_utc),
  ]);
}

export function reconciliationReadbackRecordDigest(row: {
  request_id: string;
  reconciliation_readback_id: string;
  readback_outcome: string;
  classification: string;
  reason_code: string;
  recorded_at_utc: Date | string;
}): Buffer {
  return u6M403HealthDigest("freebyrd.u6.reconciliation-readback", [
    uuidPart(row.request_id),
    uuidPart(row.reconciliation_readback_id),
    row.readback_outcome,
    row.classification,
    row.reason_code,
    serverTimestampPart(row.recorded_at_utc),
  ]);
}

export function u4CapabilityFactRequestDigest(
  r: Omit<U6U4CapabilityFactReadRequestV1, "request_digest">,
): Buffer {
  return u6M403HealthDigest(r.contract_name, [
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
    uuidPart(r.action_id),
    hexPart(r.action_intent_digest),
    uuidPart(r.u6_capability_reference_id),
    hexPart(r.u6_capability_reference_digest),
    uuidPart(r.provider_connection_id),
    hexPart(r.expected_connection_digest),
    intPart(r.expected_connection_version),
    uuidPart(r.expected_adapter_registry_id),
    hexPart(r.expected_adapter_implementation_digest),
    uuidPart(r.capability_manifest_id),
    hexPart(r.capability_descriptor_digest),
    hexPart(r.target_digest),
    uuidPart(r.capability_certification_id),
    hexPart(r.certification_evidence_digest),
    uuidPart(r.reconciliation_readback_id),
    hexPart(r.readback_result_digest),
    timestampPart(r.required_freshness_deadline_utc),
    r.local_profile_code,
    hexPart(r.local_profile_digest),
  ]);
}

export function u4CapabilityFactResultDigest(row: {
  request_id: string;
  server_read_at_utc: Date | string;
  action_id: string;
  action_intent_digest: Buffer;
  provider_connection_id: string;
  connection_lifecycle_fact_digest: Buffer | null;
  adapter_registry_fact_digest: Buffer | null;
  capability_manifest_id: string | null;
  capability_descriptor_digest: Buffer | null;
  capability_certification_id: string | null;
  certification_evidence_digest: Buffer | null;
  capability_health_observation_id: string | null;
  health_evidence_digest: Buffer | null;
  freshness_deadline_utc: Date | string | null;
  reconciliation_readback_id: string | null;
  readback_result_digest: Buffer | null;
  fact_class: string;
  reason_code: string;
}): Buffer {
  return u6M403HealthDigest("freebyrd.u6-u4-capability-fact-read", [
    uuidPart(row.request_id),
    serverTimestampPart(row.server_read_at_utc),
    uuidPart(row.action_id),
    hexPart(row.action_intent_digest),
    uuidPart(row.provider_connection_id),
    hexPart(row.connection_lifecycle_fact_digest),
    hexPart(row.adapter_registry_fact_digest),
    uuidPart(row.capability_manifest_id),
    hexPart(row.capability_descriptor_digest),
    uuidPart(row.capability_certification_id),
    hexPart(row.certification_evidence_digest),
    uuidPart(row.capability_health_observation_id),
    hexPart(row.health_evidence_digest),
    serverTimestampPart(row.freshness_deadline_utc),
    uuidPart(row.reconciliation_readback_id),
    hexPart(row.readback_result_digest),
    row.fact_class,
    row.reason_code,
  ]);
}
