/**
 * U6-foundation provider-capability-health additive contracts. Field names mirror the PostgreSQL composite types
 * in db/migrations/unit6/202610010401_unit6_connection_capability_credential.sql exactly. LOCAL_SYNTHETIC only:
 * FUTURE_REAL is a non-executable modeled state; no credential, endpoint, SDK or provider effect exists.
 */
export const U6_HEALTH_CLAIM_CEILING = "LOCAL_SYNTHETIC" as const;
export const U6_HEALTH_SCHEMA = "freebyrd_provider_capability_health" as const;

/** D2: exactly two static adapter identities seeded by M401. */
export const U6_STATIC_ADAPTER_IDENTITIES = Object.freeze({
  NULL_READ_ADAPTER: "b6000000-0000-4000-8000-000000000001",
  LOCAL_SYNTHETIC_READ_ADAPTER: "b6000000-0000-4000-8000-000000000002",
} as const);

export const U6_HEALTH_CONTRACTS = Object.freeze({
  connectionRegistration: {
    name: "freebyrd.u6.provider-connection-registration",
    version: "1",
  },
  syntheticCapabilitySnapshot: {
    name: "freebyrd.u6.synthetic-capability-snapshot",
    version: "1",
  },
  connectionRevocation: {
    name: "freebyrd.u6.provider-connection-revocation",
    version: "1",
  },
  /** N2 §3.2: a single literal contract string (no separate version field). */
  lifecycleFactRead: "freebyrd.u6-provider-connection-lifecycle-fact-read/1",
} as const);

export const U6_HEALTH_FUNCTIONS = Object.freeze({
  read_provider_connection_lifecycle_fact_v1: {
    argType: "fb_u6_provider_connection_lifecycle_fact_read_request_v1",
    grantees: ["fb_provider_adapters_definer"],
  },
  register_provider_connection_v1: {
    argType: "fb_u6_provider_connection_registration_request_v1",
    grantees: ["fb_provider_capability_setup_runtime"],
  },
  record_synthetic_capability_snapshot_v1: {
    argType: "fb_u6_synthetic_capability_snapshot_request_v1",
    grantees: ["fb_provider_capability_setup_runtime"],
  },
  revoke_provider_connection_v1: {
    argType: "fb_u6_provider_connection_revocation_request_v1",
    grantees: ["fb_provider_capability_setup_runtime"],
  },
} as const);

export const U6_CONNECTION_KINDS = Object.freeze([
  "LOCAL_SYNTHETIC",
  "NULL",
  "FUTURE_REAL",
] as const);
export const U6_CONNECTION_LIFECYCLES = Object.freeze([
  "DRAFT",
  "OBSERVING",
  "CERTIFIED",
  "SUSPENDED",
  "REVOKED",
] as const);
/** N2: CURRENT_LOCAL_SYNTHETIC derives only from registry identity + these lifecycles + fence equality. */
export const U6_CURRENT_LOCAL_LIFECYCLES = Object.freeze([
  "DRAFT",
  "OBSERVING",
  "CERTIFIED",
] as const);
export const U6_CONNECTION_FACT_CLASSES = Object.freeze([
  "CURRENT_LOCAL_SYNTHETIC",
  "REVOKED",
  "UNKNOWN",
] as const);
/** N2 §3.1: the nine literal provider_connection source fields (the health definer's only SELECT columns). */
export const U6_N2_SOURCE_FIELDS = Object.freeze([
  "provider_connection_id",
  "tenant_id",
  "location_id",
  "scope_kind",
  "adapter_registry_id",
  "connection_kind",
  "connection_lifecycle",
  "connection_configuration_digest",
  "connection_version",
] as const);

type Envelope = {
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
};

export type U6ProviderConnectionRegistrationRequestV1 = Envelope & {
  adapter_registry_id: string;
  provider_family_code: string;
  connection_kind: (typeof U6_CONNECTION_KINDS)[number];
  configuration_input_digest: Buffer;
  credential_reference_id: string | null;
  expected_absence_digest: Buffer;
};
export type U6SyntheticCapabilitySnapshotRequestV1 = Envelope & {
  provider_connection_id: string;
  expected_connection_version: number;
  capability_manifest_id: string;
  capability_code: string;
  target_type: string;
  target_id: string;
  target_digest: Buffer;
  health_state: "UNKNOWN" | "HEALTHY" | "DEGRADED" | "STALE" | "UNAVAILABLE";
  observed_at_utc: Date;
  freshness_deadline_utc: Date;
  evidence_digest: Buffer;
  fixture_digest: Buffer;
};
export type U6ProviderConnectionRevocationRequestV1 = Envelope & {
  provider_connection_id: string;
  expected_connection_version: number;
  reason_code: string;
  evidence_digest: Buffer;
  effective_at_utc: Date;
};
/** N2 §3.2 exact request (no caller lifecycle, revocation, eligibility or fact assertion). */
export type U6ProviderConnectionLifecycleFactReadRequestV1 = {
  contract_name: string;
  request_id: string;
  idempotency_key: string;
  tenant_id: string;
  location_id: string | null;
  scope_kind: "TENANT" | "LOCATION";
  principal_id: string;
  correlation_id: string;
  causation_id: string;
  provider_connection_id: string;
  expected_connection_digest: Buffer;
  expected_connection_version: number;
};
