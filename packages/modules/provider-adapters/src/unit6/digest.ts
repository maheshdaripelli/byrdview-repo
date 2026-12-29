import { canonicalDigest, hexPart, intPart, uuidPart } from "./canonical.js";
import type { U6ProviderCrosswalkRegistrationRequestV1 } from "./contracts.js";

export function crosswalkRegistrationDigest(
  r: Omit<U6ProviderCrosswalkRegistrationRequestV1, "request_digest">,
): Buffer {
  return canonicalDigest("freebyrd.u6.provider-crosswalk-registration/1|", [
    uuidPart(r.tenant_id),
    uuidPart(r.location_id),
    r.scope_kind,
    uuidPart(r.principal_ref),
    uuidPart(r.actor_ref),
    uuidPart(r.provider_connection_id),
    hexPart(r.expected_connection_digest),
    intPart(r.expected_connection_version),
    r.external_entity_type,
    hexPart(r.external_key_hash),
    r.canonical_object_type,
    uuidPart(r.canonical_object_id),
    hexPart(r.canonical_object_digest),
    uuidPart(r.adapter_mapping_revision_id),
    hexPart(r.mapping_revision_digest),
    uuidPart(r.verification_basis_ref),
    hexPart(r.verification_basis_digest),
  ]);
}

/** Server-assigned immutable crosswalk_digest. */
export function crosswalkDigest(
  crosswalkId: string,
  r: Omit<U6ProviderCrosswalkRegistrationRequestV1, "request_digest">,
): Buffer {
  return canonicalDigest("freebyrd.u6.provider-entity-crosswalk/1|", [
    uuidPart(crosswalkId),
    uuidPart(r.provider_connection_id),
    uuidPart(r.tenant_id),
    uuidPart(r.location_id),
    r.scope_kind,
    r.external_entity_type,
    hexPart(r.external_key_hash),
    r.canonical_object_type,
    uuidPart(r.canonical_object_id),
    hexPart(r.canonical_object_digest),
    uuidPart(r.adapter_mapping_revision_id),
    hexPart(r.mapping_revision_digest),
  ]);
}
