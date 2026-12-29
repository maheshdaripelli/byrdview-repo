import {
  canonicalDigest,
  hexPart,
  intPart,
  sha256Utf8,
  timestampPart,
  uuidPart,
} from "./canonical.js";
import type {
  U5CanonicalDeliverySubscriptionRequestV1,
  U5CanonicalFactInputV1,
  U5IngressNormalizationRequestV1,
  U5IngressReadRequestV1,
  U5RawIngressEnvelopeV1,
} from "./contracts.js";

type Unsigned<T> = Omit<T, "request_digest">;

/** Mirrors capture_raw_ingress_v1's request-digest recomputation (M301). */
export function rawIngressEnvelopeDigest(
  r: Unsigned<U5RawIngressEnvelopeV1>,
): Buffer {
  return canonicalDigest("freebyrd.u5.raw-ingress-envelope/1|", [
    uuidPart(r.tenant_id),
    uuidPart(r.location_id),
    r.scope_kind,
    uuidPart(r.principal_ref),
    uuidPart(r.actor_ref),
    hexPart(r.provenance_digest),
    r.classification,
    timestampPart(r.occurred_at_utc),
    timestampPart(r.received_at_utc),
    r.source_kind,
    r.source_system_code,
    hexPart(r.source_delivery_key_hash),
    r.claimed_source_reference,
    r.claimed_source_schema,
    r.claimed_source_time_text,
    r.opaque_reference_class,
    r.opaque_storage_reference,
    hexPart(r.content_sha256),
    intPart(r.content_byte_length),
    r.redaction_profile_version,
  ]);
}

/** numeric(20,6)::text form of a decimal string (at most six fraction digits). */
export function numericText(value: string): string {
  const match = /^(-?)(\d+)(?:\.(\d{1,6}))?$/.exec(value);
  if (!match) throw new Error("FB_U5_NUMERIC_FACT_FORMAT");
  const integer = match[2]!.replace(/^0+(?=\d)/, "");
  const fraction = (match[3] ?? "").padEnd(6, "0");
  const zero = /^0+$/.test(integer + fraction);
  return `${match[1] && !zero ? "-" : ""}${integer}.${fraction}`;
}

/** Canonical text of a fact's single typed value, exactly as the server renders it. */
export function factValueText(fact: U5CanonicalFactInputV1): string {
  switch (fact.value_kind) {
    case "TEXT":
      return fact.text_value ?? "";
    case "INTEGER":
      return String(fact.integer_value);
    case "NUMERIC":
      return numericText(fact.numeric_value ?? "");
    case "BOOLEAN":
      return fact.boolean_value ? "true" : "false";
    case "TIMESTAMP":
      return timestampPart(fact.timestamp_value) ?? "";
    case "UUID":
      return (fact.uuid_value ?? "").toLowerCase();
    case "DIGEST":
      return hexPart(fact.digest_value) ?? "";
  }
}

export function canonicalFactDigest(fact: U5CanonicalFactInputV1): Buffer {
  return canonicalDigest("freebyrd.u5.canonical-fact/1|", [
    String(fact.fact_ordinal),
    fact.field_code,
    fact.value_kind,
    factValueText(fact),
    fact.field_classification,
  ]);
}

export function canonicalPayloadDigest(
  facts: readonly U5CanonicalFactInputV1[],
): Buffer {
  return sha256Utf8(
    "freebyrd.u5.canonical-payload/1|" +
      facts.map((fact) => canonicalFactDigest(fact).toString("hex")).join(""),
  );
}

export type U5CanonicalEventDigestInput = {
  tenant_id: string;
  location_id: string | null;
  scope_kind: string;
  canonical_contract_name: string;
  canonical_contract_version: string;
  canonical_event_type: string;
  canonical_object_type: string;
  canonical_object_id: string;
  lineage_id: string;
  source_system_code: string;
  parsed_source_reference_hash: Buffer;
  content_sha256: Buffer;
  classification: string;
  payload_digest: Buffer;
};

export function canonicalEventDigest(e: U5CanonicalEventDigestInput): Buffer {
  return canonicalDigest("freebyrd.u5.canonical-event/1|", [
    uuidPart(e.tenant_id),
    uuidPart(e.location_id),
    e.scope_kind,
    e.canonical_contract_name,
    e.canonical_contract_version,
    e.canonical_event_type,
    e.canonical_object_type,
    uuidPart(e.canonical_object_id),
    uuidPart(e.lineage_id),
    e.source_system_code,
    hexPart(e.parsed_source_reference_hash),
    hexPart(e.content_sha256),
    e.classification,
    hexPart(e.payload_digest),
  ]);
}

export function publicationKey(tenantId: string, eventDigest: Buffer): Buffer {
  return sha256Utf8(
    `freebyrd.u5.publication-key/1|${tenantId.toLowerCase()}|${eventDigest.toString("hex")}`,
  );
}

/** Mirrors resolve_and_normalize_ingress_v1's request-digest recomputation (M303); facts are bound via the payload digest. */
export function ingressNormalizationDigest(
  r: Unsigned<U5IngressNormalizationRequestV1>,
): Buffer {
  return canonicalDigest("freebyrd.u5.ingress-normalization/1|", [
    uuidPart(r.tenant_id),
    uuidPart(r.location_id),
    r.scope_kind,
    uuidPart(r.principal_ref),
    uuidPart(r.actor_ref),
    hexPart(r.provenance_digest),
    r.classification,
    timestampPart(r.occurred_at_utc),
    timestampPart(r.received_at_utc),
    uuidPart(r.lineage_id),
    intPart(r.expected_lineage_state_version),
    uuidPart(r.provider_connection_id),
    hexPart(r.expected_connection_digest),
    intPart(r.expected_connection_version),
    r.source_entity_type,
    hexPart(r.source_key_hash),
    r.canonical_object_type,
    uuidPart(r.canonical_object_id),
    hexPart(r.canonical_object_digest),
    uuidPart(r.adapter_mapping_revision_id),
    hexPart(r.adapter_mapping_revision_digest),
    uuidPart(r.ingress_mapping_revision_id),
    hexPart(r.ingress_mapping_digest),
    hexPart(r.parsed_source_reference_hash),
    r.parsed_source_schema,
    timestampPart(r.parsed_observed_at_utc),
    timestampPart(r.parsed_provider_created_at_utc),
    r.canonical_event_type,
    hexPart(r.canonical_payload_digest),
    hexPart(r.canonical_event_digest),
  ]);
}

/** Mirrors read_ingress_disposition_v1's request-digest recomputation (M303). */
export function ingressDispositionReadDigest(
  r: Unsigned<U5IngressReadRequestV1>,
): Buffer {
  return canonicalDigest("freebyrd.u5.ingress-disposition-read/1|", [
    uuidPart(r.tenant_id),
    uuidPart(r.location_id),
    r.scope_kind,
    uuidPart(r.principal_ref),
    uuidPart(r.actor_ref),
    uuidPart(r.lineage_id),
    r.purpose_code,
    r.permitted_redaction_profile_version,
  ]);
}

/** Mirrors subscribe_canonical_delivery_v1's request-digest recomputation (M303). */
export function deliverySubscriptionDigest(
  r: Unsigned<U5CanonicalDeliverySubscriptionRequestV1>,
): Buffer {
  return canonicalDigest("freebyrd.canonical-delivery/1|subscribe|", [
    uuidPart(r.tenant_id),
    uuidPart(r.location_id),
    r.scope_kind,
    uuidPart(r.principal_ref),
    r.subscriber_code,
    r.max_classification,
    r.redaction_profile_version,
    r.event_type_filter,
  ]);
}

/** Producer checkpoint genesis and chain step (M303 publish_canonical_event_v1). */
export const producerCheckpointGenesis = (tenantId: string): Buffer =>
  sha256Utf8(
    `freebyrd.u5.producer-checkpoint/1|genesis|${tenantId.toLowerCase()}`,
  );
export function producerCheckpointDigest(
  tenantId: string,
  sequence: number,
  previous: Buffer,
  eventDigest: Buffer,
): Buffer {
  return canonicalDigest("freebyrd.u5.producer-checkpoint/1|", [
    uuidPart(tenantId),
    String(sequence),
    hexPart(previous),
    hexPart(eventDigest),
  ]);
}
