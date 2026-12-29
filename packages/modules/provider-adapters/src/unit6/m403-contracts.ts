/**
 * U6 M403 provider-adapters contracts. Field names and order mirror the PostgreSQL composite types and return tables
 * in db/migrations/unit6-m403/202610010403_unit6_ports_acl_catalog_assertions.sql exactly. LOCAL_SYNTHETIC only.
 */
export const U6_M403_LOCAL_SYNTHETIC_ADAPTER_ID =
  "b6000000-0000-4000-8000-000000000002" as const;
export const U6_M403_LOCAL_SYNTHETIC_IMPLEMENTATION_LITERAL =
  "freebyrd.u6.adapter-implementation/LOCAL_SYNTHETIC_READ_ADAPTER/1" as const;
/** Sealed acceptance-binding literals; each digest is sha256(UTF-8 literal). */
export const U6_M403_SEALED_LITERALS = Object.freeze({
  adapterFixture: "freebyrd.u6.m403.local-synthetic-adapter-fixture/1",
  transportClaim: "freebyrd.u6.m403.local-synthetic-transport-claim/1",
  rateWindow: "freebyrd.u6.m403.local-synthetic-rate-window/1",
} as const);

export const U6_M403_ADAPTERS_CONTRACTS = Object.freeze({
  inboundVerification: {
    name: "freebyrd.u6.adapter-inbound-verification",
    version: "1",
  },
  readResult: { name: "freebyrd.u6.adapter-read-result", version: "1" },
  registryFactRead: {
    name: "freebyrd.u6.adapter-registry-fact-read",
    version: "1",
  },
} as const);

export const U6_M403_ADAPTERS_FUNCTIONS = Object.freeze({
  record_adapter_inbound_verification_v1: {
    argType: "fb_u6_adapter_inbound_verification_request_v1",
    grantees: ["fb_provider_adapter_runtime"],
  },
  submit_adapter_read_result_v1: {
    argType: "fb_u6_adapter_read_result_request_v1",
    grantees: ["fb_provider_adapter_runtime"],
  },
  read_adapter_registry_fact_v1: {
    argType: "fb_u6_adapter_registry_fact_read_request_v1",
    grantees: ["fb_provider_capability_health_definer"],
  },
} as const);

export const U6_VERIFICATION_RESULTS = Object.freeze([
  "VERIFIED",
  "REJECTED",
  "UNKNOWN",
] as const);
export const U6_REGISTRY_FACT_CLASSES = Object.freeze([
  "CURRENT_LOCAL_SYNTHETIC",
  "REVOKED",
  "UNKNOWN",
] as const);
/** The local atomic submit path writes only these M402 observation states (work order §6.1). */
export const U6_M403_SUBMIT_WRITE_STATES = Object.freeze([
  "SUBMITTED_TO_U5",
  "RESTRICTED",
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

export type U6AdapterInboundVerificationRequestV1 = ScopeEnvelope & {
  principal_ref: string;
  actor_ref: string;
  provider_connection_id: string;
  expected_connection_digest: Buffer;
  expected_connection_version: number;
  adapter_registry_id: string;
  adapter_implementation_digest: Buffer;
  adapter_mapping_revision_id: string;
  mapping_revision_digest: Buffer;
  transport_auth_claim_digest: Buffer;
  message_digest: Buffer;
  local_fixture_digest: Buffer;
};

/** Structural mirror of U5 fb_u5_raw_ingress_envelope_v1 (no cross-module import; U5 owns the type). */
export type U6NestedRawIngressEnvelope = {
  contract_name: string;
  contract_version: string;
  request_id: string;
  idempotency_key: string;
  tenant_id: string;
  location_id: string | null;
  scope_kind: "TENANT" | "LOCATION";
  principal_ref: string;
  actor_ref: string | null;
  correlation_id: string;
  causation_id: string | null;
  request_digest: Buffer;
  provenance_digest: Buffer;
  classification: string;
  occurred_at_utc: Date | null;
  received_at_utc: Date | null;
  source_kind: string;
  source_system_code: string;
  source_delivery_key_hash: Buffer;
  claimed_source_reference: string | null;
  claimed_source_schema: string | null;
  claimed_source_time_text: string | null;
  opaque_reference_class: string;
  opaque_storage_reference: string;
  content_sha256: Buffer;
  content_byte_length: number;
  redaction_profile_version: string;
};

export type U6AdapterReadResultRequestV1 = ScopeEnvelope & {
  principal_ref: string;
  actor_ref: string;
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
  raw_ingress_envelope: U6NestedRawIngressEnvelope;
  local_fixture_digest: Buffer;
  rate_window_reference_digest: Buffer;
};

export type U6AdapterRegistryFactReadRequestV1 = ScopeEnvelope & {
  principal_id: string;
  adapter_registry_id: string;
  expected_implementation_digest: Buffer;
};

/** Return-table field order (the digest field is excluded from its own digest). */
export const U6_INBOUND_VERIFICATION_RESULT_FIELDS = Object.freeze([
  "request_id",
  "adapter_inbound_verification_id",
  "verification_record_digest",
  "verification_result",
  "classification",
  "reason_code",
  "recorded_at_utc",
] as const);
export const U6_READ_RESULT_FIELDS = Object.freeze([
  "request_id",
  "adapter_source_observation_id",
  "source_observation_digest",
  "adapter_inbound_verification_id",
  "verification_record_digest",
  "lineage_id",
  "evidence_reference_id",
  "evidence_reference_digest",
  "lineage_state",
  "classification",
  "reason_code",
  "recorded_at_utc",
  "cursor_next_sequence",
  "cursor_expected_version",
  "cursor_state",
  "server_result_digest",
] as const);
/** The eight contiguous fields reproduced verbatim from capture_raw_ingress_v1 (ruling §3.2 item 3). */
export const U6_U5_CAPTURE_FIELDS = Object.freeze([
  "request_id",
  "lineage_id",
  "evidence_reference_id",
  "evidence_reference_digest",
  "lineage_state",
  "classification",
  "reason_code",
  "recorded_at_utc",
] as const);
export const U6_REGISTRY_FACT_FIELDS = Object.freeze([
  "request_id",
  "server_read_at_utc",
  "adapter_registry_id",
  "adapter_code",
  "adapter_version",
  "adapter_class",
  "contract_name",
  "contract_version",
  "implementation_digest",
  "supported_capability_digest",
  "registry_state",
  "registry_fact_class",
  "reason_code",
  "registry_fact_digest",
] as const);
