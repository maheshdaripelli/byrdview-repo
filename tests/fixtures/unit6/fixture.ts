/**
 * U6-foundation disposable-cluster fixture (D2 §3.2, D5). Connection/snapshot/revocation go only through the approved
 * setup ports as fb_provider_capability_setup_runtime; manifests and mapping revisions are seeded by the bootstrap
 * administrator under a complete SET LOCAL scope; register_provider_crosswalk_v1 runs only in a scoped owner session.
 * No runtime grant, product port or module path is created here. Local/synthetic only.
 */
import type { Pool } from "pg";
import { randomUUID } from "node:crypto";
import * as health from "../../../packages/modules/provider-capability-health/src/unit6/index.js";
import * as adapters from "../../../packages/modules/provider-adapters/src/unit6/index.js";
import {
  unit5 as kit5,
  unit6 as kit6,
} from "../../../packages/testkit/src/index.js";
import {
  AD,
  asFixtureAdministrator,
  asScope,
  callPort,
  envelopeBase,
  HE,
  inScope,
  type U5Crosswalk,
  type U5Mapping,
  type U5Scope,
  type U6Connection,
} from "../unit5/session.js";

export function buildRegistration(
  scope: U5Scope,
  correlationId: string,
  overrides: Partial<health.U6ProviderConnectionRegistrationRequestV1> = {},
): health.U6ProviderConnectionRegistrationRequestV1 {
  const base = {
    contract_name: "freebyrd.u6.provider-connection-registration",
    contract_version: "1",
    ...envelopeBase(scope, correlationId),
    actor_ref: null,
    adapter_registry_id: kit6.U6_FIXTURE_ADAPTERS.LOCAL_SYNTHETIC_READ_ADAPTER,
    provider_family_code: kit6.U6_SYNTHETIC_PROVIDER_FAMILY,
    connection_kind: "LOCAL_SYNTHETIC" as const,
    configuration_input_digest: kit6.u6SyntheticDigest(
      `config|${scope.tenantId}`,
    ),
    credential_reference_id: null,
    expected_absence_digest: Buffer.alloc(0),
    ...overrides,
  };
  const withAbsence = {
    ...base,
    expected_absence_digest:
      overrides.expected_absence_digest ??
      health.connectionAbsenceDigest(
        base.tenant_id,
        base.location_id,
        base.provider_family_code,
      ),
  };
  const { request_digest: provided, ...rest } =
    withAbsence as typeof withAbsence & { request_digest?: Buffer };
  return {
    ...rest,
    request_digest: provided ?? health.connectionRegistrationDigest(rest),
  };
}

export async function registerConnection(
  pool: Pool,
  scope: U5Scope,
  overrides: Partial<health.U6ProviderConnectionRegistrationRequestV1> = {},
): Promise<Record<string, unknown>> {
  return inScope(
    pool,
    "fb_provider_capability_setup_runtime",
    asScope(scope),
    async (c, correlationId) =>
      (
        await callPort(
          c,
          `${HE}.register_provider_connection_v1`,
          `${HE}.fb_u6_provider_connection_registration_request_v1`,
          buildRegistration(scope, correlationId, overrides),
        )
      )[0]!,
  );
}

export async function revokeConnection(
  pool: Pool,
  scope: U5Scope,
  connection: U6Connection,
  overrides: Partial<health.U6ProviderConnectionRevocationRequestV1> = {},
): Promise<Record<string, unknown>> {
  return inScope(
    pool,
    "fb_provider_capability_setup_runtime",
    asScope(scope),
    async (c, correlationId) => {
      const unsigned = {
        contract_name: "freebyrd.u6.provider-connection-revocation",
        contract_version: "1",
        ...envelopeBase(scope, correlationId),
        actor_ref: null,
        provider_connection_id: connection.providerConnectionId,
        expected_connection_version: connection.connectionVersion,
        reason_code: "SYNTHETIC_REVOCATION",
        evidence_digest: kit6.u6SyntheticDigest(`revocation|${randomUUID()}`),
        effective_at_utc: new Date("2026-10-01T00:00:00.000Z"),
        ...overrides,
      };
      const request = {
        ...unsigned,
        request_digest: health.connectionRevocationDigest(unsigned),
      };
      return (
        await callPort(
          c,
          `${HE}.revoke_provider_connection_v1`,
          `${HE}.fb_u6_provider_connection_revocation_request_v1`,
          request,
        )
      )[0]!;
    },
  );
}

/** D2 §3.2: administrator-seeded exact capability manifest for a connection (mutable fixture fact, tests only). */
export async function seedCapabilityManifest(
  pool: Pool,
  scope: U5Scope,
  connection: U6Connection,
): Promise<{ manifestId: string; targetId: string; targetDigest: Buffer }> {
  const manifestId = randomUUID();
  const targetId = randomUUID();
  const targetDigest = kit6.u6SyntheticDigest(`target|${targetId}`);
  await asFixtureAdministrator(pool, scope, (c) =>
    c.query(
      `INSERT INTO ${HE}.capability_manifest(capability_manifest_id, provider_connection_id, tenant_id, location_id,
       capability_code, target_type, target_id, target_digest, contract_name, contract_version, descriptor_digest,
       effective_from_utc, manifest_state)
     VALUES ($1,$2,$3,$4,'LOCAL_SYNTHETIC_READ','SYNTHETIC_TARGET',$5,$6,'freebyrd.u6.synthetic-capability','1',$7,
       clock_timestamp() - interval '1 minute','DECLARED')`,
      [
        manifestId,
        connection.providerConnectionId,
        scope.tenantId,
        scope.locationId,
        targetId,
        targetDigest,
        kit6.u6SyntheticDigest(`descriptor|${manifestId}`),
      ],
    ),
  );
  return { manifestId, targetId, targetDigest };
}

/** D2 §3.2: administrator-seeded REVOKED successor row for an adapter mapping revision (never a rewrite). */
export async function revokeAdapterMapping(
  pool: Pool,
  scope: U5Scope,
  connection: U6Connection,
  mapping: U5Mapping,
) {
  await asFixtureAdministrator(pool, scope, (c) =>
    c.query(
      `INSERT INTO ${AD}.adapter_mapping_revision(adapter_mapping_revision_id, provider_connection_id, tenant_id,
       location_id, scope_kind, adapter_contract_version, inbound_schema_version, canonical_u5_mapping_ref,
       canonical_u5_mapping_digest, mapping_digest, mapping_status, supersedes_mapping_revision_id, effective_from_utc,
       approval_basis_ref)
     VALUES ($1,$2,$3,$4,$5,'1',$6,$7,$8,$9,'REVOKED',$10,clock_timestamp() - interval '1 minute',$11)`,
      [
        randomUUID(),
        connection.providerConnectionId,
        scope.tenantId,
        scope.locationId,
        scope.scopeKind,
        kit5.U5_SYNTHETIC_SOURCE_SCHEMA,
        mapping.ingressMappingId,
        mapping.ingressMappingDigest,
        mapping.adapterMappingDigest,
        mapping.adapterMappingId,
        randomUUID(),
      ],
    ),
  );
}

export function buildCrosswalkRegistration(
  scope: U5Scope,
  correlationId: string,
  connection: U6Connection,
  mapping: U5Mapping,
  crosswalk: U5Crosswalk,
  overrides: Partial<adapters.U6ProviderCrosswalkRegistrationRequestV1> = {},
): adapters.U6ProviderCrosswalkRegistrationRequestV1 {
  const unsigned = {
    contract_name: "freebyrd.u6.provider-crosswalk-registration",
    contract_version: "1",
    ...envelopeBase(scope, correlationId),
    actor_ref: null,
    provider_connection_id: connection.providerConnectionId,
    expected_connection_digest: connection.connectionDigest,
    expected_connection_version: connection.connectionVersion,
    external_entity_type: kit6.U6_SYNTHETIC_ENTITY_TYPE,
    external_key_hash: crosswalk.externalKeyHash,
    canonical_object_type: kit6.U6_SYNTHETIC_CANONICAL_OBJECT_TYPE,
    canonical_object_id: crosswalk.canonicalObjectId,
    canonical_object_digest: crosswalk.canonicalObjectDigest,
    adapter_mapping_revision_id: mapping.adapterMappingId,
    mapping_revision_digest: mapping.adapterMappingDigest,
    verification_basis_ref: randomUUID(),
    verification_basis_digest: kit6.u6SyntheticDigest(
      `verification|${randomUUID()}`,
    ),
    ...overrides,
  };
  const { request_digest: provided, ...rest } = unsigned as typeof unsigned & {
    request_digest?: Buffer;
  };
  return {
    ...rest,
    request_digest: provided ?? adapters.crosswalkRegistrationDigest(rest),
  };
}

/** D5: owner-only crosswalk registration exercised through an owner session (never a runtime grant). */
export async function registerCrosswalk(
  pool: Pool,
  scope: U5Scope,
  connection: U6Connection,
  mapping: U5Mapping,
  crosswalk: U5Crosswalk,
  overrides: Partial<adapters.U6ProviderCrosswalkRegistrationRequestV1> = {},
): Promise<Record<string, unknown>> {
  return inScope(
    pool,
    "fb_provider_adapters_definer",
    asScope(scope),
    async (c, correlationId) =>
      (
        await callPort(
          c,
          `${AD}.register_provider_crosswalk_v1`,
          `${AD}.fb_u6_provider_crosswalk_registration_request_v1`,
          buildCrosswalkRegistration(
            scope,
            correlationId,
            connection,
            mapping,
            crosswalk,
            overrides,
          ),
        )
      )[0]!,
  );
}

/** D2 §3.2: administrator-seeded LOCAL_SYNTHETIC adapter mapping revision bound to a U5 ingress mapping. */
export async function seedAdapterMapping(
  pool: Pool,
  scope: U5Scope,
  connection: U6Connection,
  ingressMappingId: string,
  ingressMappingDigest: Buffer,
): Promise<{ adapterMappingId: string; adapterMappingDigest: Buffer }> {
  const adapterMappingId = randomUUID();
  const adapterMappingDigest = kit6.u6SyntheticDigest(
    `adapter-mapping|${adapterMappingId}`,
  );
  await asFixtureAdministrator(pool, scope, (c) =>
    c.query(
      `INSERT INTO ${AD}.adapter_mapping_revision(adapter_mapping_revision_id, provider_connection_id, tenant_id,
         location_id, scope_kind, adapter_contract_version, inbound_schema_version, canonical_u5_mapping_ref,
         canonical_u5_mapping_digest, mapping_digest, mapping_status, effective_from_utc, approval_basis_ref)
       VALUES ($1,$2,$3,$4,$5,'1',$6,$7,$8,$9,'LOCAL_SYNTHETIC_ONLY',clock_timestamp() - interval '1 minute',$10)`,
      [
        adapterMappingId,
        connection.providerConnectionId,
        scope.tenantId,
        scope.locationId,
        scope.scopeKind,
        kit5.U5_SYNTHETIC_SOURCE_SCHEMA,
        ingressMappingId,
        ingressMappingDigest,
        adapterMappingDigest,
        randomUUID(),
      ],
    ),
  );
  return { adapterMappingId, adapterMappingDigest };
}

/**
 * D2 §3.2: administrator-only lifecycle fixture fact (no M401 port promotes DRAFT -> OBSERVING/CERTIFIED/SUSPENDED in
 * this tranche). Used solely to prove the N2 lifecycle derivation; never a runtime path.
 */
export async function setConnectionLifecycleFixture(
  pool: Pool,
  scope: U5Scope,
  connection: U6Connection,
  lifecycle: "OBSERVING" | "CERTIFIED" | "SUSPENDED",
): Promise<void> {
  await asFixtureAdministrator(pool, scope, (c) =>
    c.query(
      `UPDATE ${HE}.provider_connection SET connection_lifecycle = $2, changed_at_utc = clock_timestamp()
       WHERE provider_connection_id = $1`,
      [connection.providerConnectionId, lifecycle],
    ),
  );
}
