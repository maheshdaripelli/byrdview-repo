/**
 * U6-foundation provider-adapters additive contracts. Field names mirror the PostgreSQL composite types in
 * db/migrations/unit6/202610010402_unit6_crosswalk_ingress_cursor.sql exactly. No M403 adapter read, cursor,
 * inbound verification, source observation or readback callable exists in this tranche.
 */
export const U6_ADAPTERS_CLAIM_CEILING = "LOCAL_SYNTHETIC" as const;
export const U6_ADAPTERS_SCHEMA = "freebyrd_provider_adapters" as const;

export const U6_ADAPTER_REGISTRY = Object.freeze([
  {
    adapter_registry_id: "b6000000-0000-4000-8000-000000000001",
    adapter_code: "NULL_READ_ADAPTER",
    adapter_class: "NULL_READ_ADAPTER",
  },
  {
    adapter_registry_id: "b6000000-0000-4000-8000-000000000002",
    adapter_code: "LOCAL_SYNTHETIC_READ_ADAPTER",
    adapter_class: "LOCAL_SYNTHETIC_READ_ADAPTER",
  },
] as const);

export const U6_ADAPTERS_CONTRACTS = Object.freeze({
  crosswalkRegistration: {
    name: "freebyrd.u6.provider-crosswalk-registration",
    version: "1",
  },
  bindingRead: {
    name: "freebyrd.u6.provider-entity-crosswalk-binding-read",
    version: "1",
  },
} as const);

export const U6_ADAPTERS_FUNCTIONS = Object.freeze({
  register_provider_crosswalk_v1: {
    argType: "fb_u6_provider_crosswalk_registration_request_v1",
    grantees: [],
  },
  read_provider_entity_crosswalk_binding_v1: {
    argType: "fb_u6_provider_entity_crosswalk_binding_read_request_v1",
    grantees: ["fb_event_ingress_normalization_definer"],
  },
} as const);

/** D4: physical M402 relations with no privilege or callable in this tranche. */
export const U6_INERT_RELATIONS = Object.freeze([
  "freebyrd_provider_adapters.adapter_read_cursor",
  "freebyrd_provider_adapters.adapter_inbound_verification",
  "freebyrd_provider_adapters.adapter_source_observation",
  "freebyrd_provider_capability_health.reconciliation_readback",
] as const);

export const U6_BINDING_STATUSES = Object.freeze([
  "ACTIVE",
  "REVOKED",
  "UNKNOWN",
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
  correlation_id: string;
  causation_id: string | null;
};

export type U6ProviderCrosswalkRegistrationRequestV1 = Envelope & {
  actor_ref: string | null;
  request_digest: Buffer;
  provider_connection_id: string;
  expected_connection_digest: Buffer;
  expected_connection_version: number;
  external_entity_type: string;
  external_key_hash: Buffer;
  canonical_object_type: string;
  canonical_object_id: string;
  canonical_object_digest: Buffer;
  adapter_mapping_revision_id: string;
  mapping_revision_digest: Buffer;
  verification_basis_ref: string;
  verification_basis_digest: Buffer;
};
export type U6ProviderEntityCrosswalkBindingReadRequestV1 = Envelope & {
  provider_connection_id: string;
  expected_connection_digest: Buffer;
  expected_connection_version: number;
  source_entity_type: string;
  source_key_hash: Buffer;
  expected_canonical_object_type: string;
  expected_canonical_object_id: string;
  expected_canonical_object_digest: Buffer;
  adapter_mapping_revision_id: string;
  mapping_revision_digest: Buffer;
};
