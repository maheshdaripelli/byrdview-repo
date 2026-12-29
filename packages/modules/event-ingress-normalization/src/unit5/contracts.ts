/**
 * Unit 5 event-ingress-normalization additive contracts. Field names mirror the PostgreSQL composite types in
 * db/migrations/unit5/202610010301_*.sql and 202610010303_*.sql exactly. LOCAL_SYNTHETIC only; canonical
 * publication/delivery is U5-owned and never a U4 ledger/outbox reference.
 */
export const U5_INGRESS_CLAIM_CEILING = "LOCAL_SYNTHETIC" as const;
export const U5_INGRESS_SCHEMA =
  "freebyrd_event_ingress_normalization" as const;

export const U5_INGRESS_CONTRACTS = Object.freeze({
  rawIngressEnvelope: {
    name: "freebyrd.u5.raw-ingress-envelope",
    version: "1",
  },
  ingressNormalization: {
    name: "freebyrd.u5.ingress-normalization",
    version: "1",
  },
  publicationRequest: { name: "freebyrd.u5.publication-request", version: "1" },
  canonicalPublication: {
    name: "freebyrd.u5.canonical-publication",
    version: "1",
  },
  ingressDispositionRead: {
    name: "freebyrd.u5.ingress-disposition-read",
    version: "1",
  },
  canonicalDelivery: { name: "freebyrd.canonical-delivery", version: "1" },
} as const);

/** The nine work-order §8.1 functions owned by the ingress definer and their literal direct grantees. */
export const U5_INGRESS_FUNCTIONS = Object.freeze({
  capture_raw_ingress_v1: {
    argType: "fb_u5_raw_ingress_envelope_v1",
    grantees: ["fb_ingress_runtime", "fb_provider_adapters_definer"],
  },
  resolve_and_normalize_ingress_v1: {
    argType: "fb_u5_ingress_normalization_request_v1",
    grantees: ["fb_ingress_runtime"],
  },
  request_canonical_event_publication_v1: {
    argType: "fb_u5_publication_request_v1",
    grantees: [],
  },
  read_ingress_disposition_v1: {
    argType: "fb_u5_ingress_read_request_v1",
    grantees: ["fb_event_ingress_query_runtime"],
  },
  publish_canonical_event_v1: {
    argType: "fb_u5_canonical_event_publication_request_v1",
    grantees: [],
  },
  subscribe_canonical_delivery_v1: {
    argType: "fb_u5_canonical_delivery_subscription_request_v1",
    grantees: [],
  },
  read_canonical_delivery_status_v1: {
    argType: "fb_u5_canonical_delivery_status_request_v1",
    grantees: [],
  },
  replay_canonical_delivery_v1: {
    argType: "fb_u5_canonical_delivery_replay_request_v1",
    grantees: [],
  },
} as const satisfies Record<
  string,
  { argType: string; grantees: readonly string[] }
>);

export const U5_LINEAGE_STATES = Object.freeze([
  "RECEIVED",
  "RAW_RECORDED",
  "SCOPE_RESOLVED",
  "CANONICALIZED",
  "PUBLICATION_REQUESTED",
  "PUBLICATION_UNCONFIRMED",
  "DUPLICATE",
  "QUARANTINED",
  "RESTRICTED",
] as const);
export type U5LineageState = (typeof U5_LINEAGE_STATES)[number];

export const U5_RESPONSE_CLASSES = Object.freeze([
  "SUCCESS",
  "DUPLICATE_SUCCESS",
  "REJECTED",
  "RESTRICTED",
  "UNKNOWN_TARGET_OUTCOME",
] as const);

export const U5_FACT_VALUE_KINDS = Object.freeze([
  "TEXT",
  "INTEGER",
  "NUMERIC",
  "BOOLEAN",
  "TIMESTAMP",
  "UUID",
  "DIGEST",
] as const);
export type U5FactValueKind = (typeof U5_FACT_VALUE_KINDS)[number];
export type U5FieldClassification =
  "PUBLIC" | "INTERNAL" | "CONFIDENTIAL" | "RESTRICTED";
export type U5Scope = "TENANT" | "LOCATION";

type Envelope = {
  contract_name: string;
  contract_version: string;
  request_id: string;
  idempotency_key: string;
  tenant_id: string;
  location_id: string | null;
  scope_kind: U5Scope;
  principal_ref: string;
  correlation_id: string;
  causation_id: string | null;
  request_digest: Buffer;
};

export type U5RawIngressEnvelopeV1 = Envelope & {
  actor_ref: string | null;
  provenance_digest: Buffer;
  classification: "TBD" | "PUBLIC" | U5FieldClassification;
  occurred_at_utc: Date | null;
  received_at_utc: Date | null;
  source_kind: "LOCAL_SYNTHETIC" | "FUTURE_ADAPTER";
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

export type U5CanonicalFactInputV1 = {
  fact_ordinal: number;
  field_code: string;
  value_kind: U5FactValueKind;
  text_value: string | null;
  integer_value: bigint | number | null;
  /** Decimal string with at most six fraction digits (numeric(20,6)). */
  numeric_value: string | null;
  boolean_value: boolean | null;
  timestamp_value: Date | null;
  uuid_value: string | null;
  digest_value: Buffer | null;
  field_classification: U5FieldClassification;
};

export type U5IngressNormalizationRequestV1 = Envelope & {
  actor_ref: string | null;
  provenance_digest: Buffer;
  classification: "TBD" | U5FieldClassification;
  occurred_at_utc: Date | null;
  received_at_utc: Date | null;
  lineage_id: string;
  expected_lineage_state_version: number;
  provider_connection_id: string;
  expected_connection_digest: Buffer;
  expected_connection_version: number;
  source_entity_type: string;
  source_key_hash: Buffer;
  canonical_object_type: string;
  canonical_object_id: string;
  canonical_object_digest: Buffer;
  adapter_mapping_revision_id: string;
  adapter_mapping_revision_digest: Buffer;
  ingress_mapping_revision_id: string;
  ingress_mapping_digest: Buffer;
  parsed_source_reference_hash: Buffer;
  parsed_source_schema: string;
  parsed_observed_at_utc: Date | null;
  parsed_provider_created_at_utc: Date | null;
  canonical_event_type: string;
  canonical_payload_digest: Buffer;
  canonical_event_digest: Buffer;
  facts: readonly U5CanonicalFactInputV1[];
};

export type U5IngressReadRequestV1 = Envelope & {
  actor_ref: string | null;
  lineage_id: string;
  purpose_code: string;
  permitted_redaction_profile_version: string;
};

export type U5CanonicalDeliverySubscriptionRequestV1 = Envelope & {
  subscriber_code:
    "U7_AGENT_GATEWAY" | "U9_READ_MODEL_EXPORT" | "LOCAL_SYNTHETIC_TEST";
  max_classification: U5FieldClassification;
  redaction_profile_version: string;
  event_type_filter: string | null;
};
export type U5CanonicalDeliveryStatusRequestV1 = Envelope & {
  subscription_id: string;
};
export type U5CanonicalDeliveryReplayRequestV1 = Envelope & {
  subscription_id: string;
  after_source_sequence: number;
  max_deliveries: number;
};

/** Literal delivery-row composite fields (work order §5 ruling 6). */
export const U5_CANONICAL_DELIVERY_V1_FIELDS = Object.freeze([
  "delivery_status",
  "reason_code",
  "delivery_id",
  "subscription_id",
  "source_sequence",
  "producer_checkpoint_digest",
  "canonical_event_id",
  "canonical_event_digest",
  "canonical_event_type",
  "tenant_id",
  "location_id",
  "scope_kind",
  "canonical_object_type",
  "canonical_object_id",
  "observed_at_utc",
  "received_at_utc",
  "data_classification",
  "redaction_profile_version",
  "facts",
  "correlation_id",
  "causation_id",
  "delivery_digest",
] as const);

/** Fields a canonical envelope/delivery must never carry (no raw content, locator, credential or external ID). */
export const U5_PROHIBITED_CANONICAL_FIELDS = Object.freeze([
  "raw_content",
  "raw_json",
  "payload_json",
  "opaque_storage_reference",
  "claimed_source_reference",
  "external_key",
  "external_id",
  "credential",
  "endpoint",
  "uri",
] as const);
