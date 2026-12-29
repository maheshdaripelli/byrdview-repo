import {
  canonicalDigest,
  hexPart,
  intPart,
  timestampPart,
  uuidPart,
} from "./canonical.js";
import type {
  U6ProviderConnectionRegistrationRequestV1,
  U6ProviderConnectionRevocationRequestV1,
  U6SyntheticCapabilitySnapshotRequestV1,
} from "./contracts.js";

type Unsigned<T> = Omit<T, "request_digest">;

export function connectionRegistrationDigest(
  r: Unsigned<U6ProviderConnectionRegistrationRequestV1>,
): Buffer {
  return canonicalDigest("freebyrd.u6.provider-connection-registration/1|", [
    uuidPart(r.tenant_id),
    uuidPart(r.location_id),
    r.scope_kind,
    uuidPart(r.principal_ref),
    uuidPart(r.actor_ref),
    uuidPart(r.adapter_registry_id),
    r.provider_family_code,
    r.connection_kind,
    hexPart(r.configuration_input_digest),
    uuidPart(r.credential_reference_id),
    hexPart(r.expected_absence_digest),
  ]);
}

/** Caller's proof that it expects no current connection for (tenant, location, family). */
export function connectionAbsenceDigest(
  tenantId: string,
  locationId: string | null,
  providerFamilyCode: string,
): Buffer {
  return canonicalDigest("freebyrd.u6.connection-absence/1|", [
    uuidPart(tenantId),
    uuidPart(locationId),
    providerFamilyCode,
  ]);
}

/** Server-derived connection_configuration_digest (the N2 expected_connection_digest). */
export function connectionConfigurationDigest(
  r: Pick<
    U6ProviderConnectionRegistrationRequestV1,
    | "tenant_id"
    | "location_id"
    | "scope_kind"
    | "adapter_registry_id"
    | "provider_family_code"
    | "connection_kind"
    | "configuration_input_digest"
  >,
): Buffer {
  return canonicalDigest("freebyrd.u6.provider-connection-configuration/1|", [
    uuidPart(r.tenant_id),
    uuidPart(r.location_id),
    r.scope_kind,
    uuidPart(r.adapter_registry_id),
    r.provider_family_code,
    r.connection_kind,
    hexPart(r.configuration_input_digest),
  ]);
}

export function syntheticCapabilitySnapshotDigest(
  r: Unsigned<U6SyntheticCapabilitySnapshotRequestV1>,
): Buffer {
  return canonicalDigest("freebyrd.u6.synthetic-capability-snapshot/1|", [
    uuidPart(r.tenant_id),
    uuidPart(r.location_id),
    r.scope_kind,
    uuidPart(r.principal_ref),
    uuidPart(r.actor_ref),
    uuidPart(r.provider_connection_id),
    intPart(r.expected_connection_version),
    uuidPart(r.capability_manifest_id),
    r.capability_code,
    r.target_type,
    uuidPart(r.target_id),
    hexPart(r.target_digest),
    r.health_state,
    timestampPart(r.observed_at_utc),
    timestampPart(r.freshness_deadline_utc),
    hexPart(r.evidence_digest),
    hexPart(r.fixture_digest),
  ]);
}

export function connectionRevocationDigest(
  r: Unsigned<U6ProviderConnectionRevocationRequestV1>,
): Buffer {
  return canonicalDigest("freebyrd.u6.provider-connection-revocation/1|", [
    uuidPart(r.tenant_id),
    uuidPart(r.location_id),
    r.scope_kind,
    uuidPart(r.principal_ref),
    uuidPart(r.actor_ref),
    uuidPart(r.provider_connection_id),
    intPart(r.expected_connection_version),
    r.reason_code,
    hexPart(r.evidence_digest),
    timestampPart(r.effective_at_utc),
  ]);
}

export type U6LifecycleFact = {
  request_id: string;
  server_read_at_utc: Date;
  tenant_id: string;
  location_id: string | null;
  scope_kind: string;
  provider_connection_id: string;
  connection_digest: Buffer | null;
  connection_version: number | null;
  adapter_registry_id: string | null;
  adapter_identity_code: string | null;
  connection_lifecycle: string | null;
  connection_fact_class: string;
  reason_code: string;
};

/** Recomputes the N2 lifecycle_fact_digest from a returned fact (millisecond-truncated server time must be exact). */
export function lifecycleFactDigest(
  fact: U6LifecycleFact,
  serverReadAtText: string,
): Buffer {
  return canonicalDigest("freebyrd.u6.provider-connection-lifecycle-fact/1|", [
    uuidPart(fact.request_id),
    serverReadAtText,
    uuidPart(fact.tenant_id),
    uuidPart(fact.location_id),
    fact.scope_kind,
    uuidPart(fact.provider_connection_id),
    hexPart(fact.connection_digest),
    intPart(fact.connection_version),
    uuidPart(fact.adapter_registry_id),
    fact.adapter_identity_code,
    fact.connection_lifecycle,
    fact.connection_fact_class,
    fact.reason_code,
  ]);
}
