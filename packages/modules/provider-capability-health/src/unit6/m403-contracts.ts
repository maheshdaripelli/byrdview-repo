/**
 * U6 M403 provider-capability-health contracts. Field names and order mirror the PostgreSQL composite types and return
 * tables in db/migrations/unit6-m403/202610010403_unit6_ports_acl_catalog_assertions.sql exactly. LOCAL_SYNTHETIC only.
 */
export const U6_M403_SEALED_HEALTH_LITERALS = Object.freeze({
  readbackFixture: "freebyrd.u6.m403.local-synthetic-readback-fixture/1",
  capabilityProfile: "freebyrd.u6.m403.local-synthetic-capability-profile/1",
} as const);
export const U6_M403_LOCAL_PROFILE_CODE =
  "U6_LOCAL_SYNTHETIC_CAPABILITY_PROFILE_V1" as const;

export const U6_M403_HEALTH_CONTRACTS = Object.freeze({
  reconciliationReadback: {
    name: "freebyrd.u6.reconciliation-readback",
    version: "1",
  },
  u4CapabilityFactRead: {
    name: "freebyrd.u6-u4-capability-fact-read",
    version: "1",
  },
} as const);

export const U6_M403_HEALTH_FUNCTIONS = Object.freeze({
  record_reconciliation_readback_v1: {
    argType: "fb_u6_reconciliation_readback_request_v1",
    grantees: ["fb_verification"],
  },
  read_u4_restrictive_capability_fact_v1: {
    argType: "fb_u6_u4_capability_fact_read_request_v1",
    grantees: ["fb_action_ledger_delivery_definer"],
  },
} as const);

export const U6_READBACK_OUTCOMES = Object.freeze([
  "FOUND",
  "NOT_FOUND",
  "UNAVAILABLE",
  "STALE",
  "CONTRADICTORY",
  "UNKNOWN",
] as const);
export type U6ReadbackOutcome = (typeof U6_READBACK_OUTCOMES)[number];
export const U6_U4_FACT_CLASSES = Object.freeze([
  "LOCAL_CAPABILITY_ELIGIBLE",
  "BLOCKED",
  "UNKNOWN",
] as const);
export const U6_U4_FACT_REASONS = Object.freeze([
  "U6_LOCAL_CAPABILITY_ELIGIBLE",
  "U6_CAPABILITY_FACT_UNAVAILABLE",
  "U6_CAPABILITY_FACT_STALE",
  "U6_CAPABILITY_FACT_REVOKED",
  "U6_CAPABILITY_FACT_UNSUPPORTED",
] as const);

type ScopeEnvelope = {
  contract_name: string;
  contract_version: string;
  request_id: string;
  idempotency_key: string;
  tenant_id: string;
  location_id: string | null;
  scope_kind: "TENANT" | "LOCATION";
  correlation_id: string;
  causation_id: string;
  request_digest: Buffer;
};

export type U6ReconciliationReadbackRequestV1 = ScopeEnvelope & {
  principal_ref: string;
  actor_ref: string;
  provider_connection_id: string;
  expected_connection_digest: Buffer;
  expected_connection_version: number;
  reconciliation_capability_id: string;
  readback_contract_name: string;
  readback_contract_version: string;
  capability_manifest_id: string;
  capability_manifest_digest: Buffer;
  related_action_ref: string | null;
  related_action_digest: Buffer | null;
  related_ingress_ref: string | null;
  related_ingress_digest: Buffer | null;
  related_source_observation_ref: string | null;
  related_source_observation_digest: Buffer | null;
  query_key_digest: Buffer;
  result_digest: Buffer;
  readback_outcome: U6ReadbackOutcome;
  observed_at_utc: Date;
  local_fixture_digest: Buffer;
  evidence_digest: Buffer;
  expected_capability_version: number;
  freshness_deadline_utc: Date;
};

export type U6U4CapabilityFactReadRequestV1 = ScopeEnvelope & {
  principal_id: string;
  action_id: string;
  action_intent_digest: Buffer;
  u6_capability_reference_id: string;
  u6_capability_reference_digest: Buffer;
  provider_connection_id: string;
  expected_connection_digest: Buffer;
  expected_connection_version: number;
  expected_adapter_registry_id: string;
  expected_adapter_implementation_digest: Buffer;
  capability_manifest_id: string;
  capability_descriptor_digest: Buffer;
  target_digest: Buffer;
  capability_certification_id: string;
  certification_evidence_digest: Buffer;
  reconciliation_readback_id: string | null;
  readback_result_digest: Buffer | null;
  required_freshness_deadline_utc: Date;
  local_profile_code: string;
  local_profile_digest: Buffer;
};

export const U6_READBACK_RESULT_FIELDS = Object.freeze([
  "request_id",
  "reconciliation_readback_id",
  "readback_record_digest",
  "readback_outcome",
  "classification",
  "reason_code",
  "recorded_at_utc",
] as const);
export const U6_U4_FACT_RESULT_FIELDS = Object.freeze([
  "request_id",
  "server_read_at_utc",
  "action_id",
  "action_intent_digest",
  "provider_connection_id",
  "connection_lifecycle_fact_digest",
  "adapter_registry_fact_digest",
  "capability_manifest_id",
  "capability_descriptor_digest",
  "capability_certification_id",
  "certification_evidence_digest",
  "capability_health_observation_id",
  "health_evidence_digest",
  "freshness_deadline_utc",
  "reconciliation_readback_id",
  "readback_result_digest",
  "fact_class",
  "reason_code",
  "result_digest",
] as const);
