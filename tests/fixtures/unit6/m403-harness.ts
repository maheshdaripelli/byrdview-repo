/**
 * Unit 6 M403 local/synthetic integration harness (non-evidence development use and the later authorized G4 only).
 * Disposable PostgreSQL; synthetic identifiers and digests only; no provider, credential, endpoint, network or real
 * data. The cursor row and the capability certification/reconciliation/health facts have no product write port in this
 * tranche, so the disposable bootstrap administrator seeds them inside one fully scoped transaction (work order §7
 * G2). Every M403 port is exercised only through its literal grantee role.
 */
import type { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { exportUnit5U6Catalog } from "../../../apps/migration/src/unit5.js";
import * as adapters from "../../../packages/modules/provider-adapters/src/unit6/index.js";
import * as health from "../../../packages/modules/provider-capability-health/src/unit6/index.js";
import { unit6 as kit6 } from "../../../packages/testkit/src/index.js";
import { applyUnit6M403Migration } from "../../../apps/migration/src/unit6-m403.js";
import {
  AD,
  asFixtureAdministrator,
  asScope,
  buildCaptureEnvelope,
  callPort,
  HE,
  inScope,
  seedScenario,
  startU5Database,
  type U5Database,
  type U5Scenario,
  type U5Scope,
} from "../unit5/harness.js";

export * from "../unit5/harness.js";

export const ADAPTER_RUNTIME = "fb_provider_adapter_runtime" as const;
export const VERIFICATION_RUNTIME = "fb_verification" as const;
export const U4_DEFINER = "fb_action_ledger_delivery_definer" as const;
export const LOCAL_ADAPTER = adapters.U6_M403_LOCAL_SYNTHETIC_ADAPTER_ID;
export const LOCAL_IMPLEMENTATION =
  adapters.U6_M403_SEALED_DIGESTS.localSyntheticImplementation;

export type U6M403Database = U5Database &
  Readonly<{
    m403Before: Record<string, readonly Record<string, unknown>[]>;
    m403After: Record<string, readonly Record<string, unknown>[]>;
  }>;

/** Metadata-only catalog export (no table data) for the later authorized G4 evidence directory, if one is set. */
async function writeM403CatalogExport(
  label: string,
  stage: string,
  exported: Record<string, readonly Record<string, unknown>[]>,
): Promise<void> {
  const directory = process.env.FREEBYRD_U6_CATALOG_EXPORT_DIR;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await writeFile(
    resolve(directory, `${label}-${stage}.json`),
    `${JSON.stringify(exported, null, 2)}\n`,
  );
}

/** Fresh disposable database with Units 2-5, M401, M402, then the isolated M403 runner. */
export async function startU6M403Database(
  label?: string,
): Promise<U6M403Database> {
  const db = await startU5Database(label);
  const client = await db.pool.connect();
  try {
    const m403Before = await exportUnit5U6Catalog(client);
    await applyUnit6M403Migration(client);
    const m403After = await exportUnit5U6Catalog(client);
    if (label) {
      await writeM403CatalogExport(label, "pre-m403", m403Before);
      await writeM403CatalogExport(label, "post-m403", m403After);
    }
    return { ...db, m403Before, m403After };
  } finally {
    client.release();
  }
}

export type U6Cursor = Readonly<{
  cursorId: string;
  partition: string;
  leaseGeneration: number;
  leaseTokenHash: Buffer;
}>;

export type U6M403Scenario = U5Scenario & Readonly<{ cursor: U6Cursor }>;

/** Administrator-seeded UNINITIALIZED cursor with a live synthetic lease (no product cursor-creation port exists). */
export async function seedCursor(
  pool: Pool,
  scenario: U5Scenario,
  overrides: Partial<{
    state: string;
    nextSequence: number;
    version: number;
    leaseExpiresInSeconds: number;
    partition: string;
  }> = {},
): Promise<U6Cursor> {
  const partition = overrides.partition ?? kit6.U6_M403_CURSOR_PARTITION;
  const cursorId = randomUUID();
  const leaseTokenHash = kit6.syntheticLeaseTokenHash(cursorId);
  await asFixtureAdministrator(pool, scenario.scope, (c) =>
    c.query(
      `INSERT INTO ${AD}.adapter_read_cursor(adapter_read_cursor_id, provider_connection_id, adapter_mapping_revision_id,
         tenant_id, location_id, cursor_partition_code, next_sequence, lease_generation, lease_token_hash,
         lease_expires_at_utc, cursor_state, expected_version)
       VALUES ($1,$2,$3,$4,$5,$6,$7,1,$8,clock_timestamp() + make_interval(secs => $9),$10,$11)`,
      [
        cursorId,
        scenario.connection.providerConnectionId,
        scenario.mapping.adapterMappingId,
        scenario.scope.tenantId,
        scenario.scope.locationId,
        partition,
        overrides.nextSequence ?? 0,
        leaseTokenHash,
        overrides.leaseExpiresInSeconds ?? 3600,
        overrides.state ?? "UNINITIALIZED",
        overrides.version ?? 1,
      ],
    ),
  );
  return {
    cursorId,
    partition,
    leaseGeneration: 1,
    leaseTokenHash,
  };
}

export async function seedM403Scenario(
  pool: Pool,
  withLocation = false,
): Promise<U6M403Scenario> {
  const scenario = await seedScenario(pool, withLocation);
  const cursor = await seedCursor(pool, scenario);
  return { ...scenario, cursor };
}

// ---------- inbound verification ----------
export function buildVerification(
  s: U5Scenario,
  correlationId: string,
  messageDigest: Buffer,
  overrides: Partial<adapters.U6AdapterInboundVerificationRequestV1> = {},
): adapters.U6AdapterInboundVerificationRequestV1 {
  const unsigned = {
    contract_name: "freebyrd.u6.adapter-inbound-verification",
    contract_version: "1",
    request_id: randomUUID(),
    idempotency_key: randomUUID(),
    tenant_id: s.scope.tenantId,
    location_id: s.scope.locationId,
    scope_kind: s.scope.scopeKind,
    principal_ref: s.scope.principalId,
    actor_ref: s.scope.principalId,
    correlation_id: correlationId,
    causation_id: randomUUID(),
    provider_connection_id: s.connection.providerConnectionId,
    expected_connection_digest: s.connection.connectionDigest,
    expected_connection_version: s.connection.connectionVersion,
    adapter_registry_id: LOCAL_ADAPTER,
    adapter_implementation_digest: LOCAL_IMPLEMENTATION,
    adapter_mapping_revision_id: s.mapping.adapterMappingId,
    mapping_revision_digest: s.mapping.adapterMappingDigest,
    transport_auth_claim_digest: adapters.U6_M403_SEALED_DIGESTS.transportClaim,
    message_digest: messageDigest,
    local_fixture_digest: adapters.U6_M403_SEALED_DIGESTS.adapterFixture,
    ...overrides,
  };
  const { request_digest: provided, ...rest } = unsigned as typeof unsigned & {
    request_digest?: Buffer;
  };
  return {
    ...rest,
    request_digest: provided ?? adapters.inboundVerificationRequestDigest(rest),
  };
}

export const verificationPort = (
  c: PoolClient,
  request: adapters.U6AdapterInboundVerificationRequestV1,
) =>
  callPort(
    c,
    `${AD}.record_adapter_inbound_verification_v1`,
    `${AD}.fb_u6_adapter_inbound_verification_request_v1`,
    request,
  );

export async function verifyInbound(
  pool: Pool,
  s: U5Scenario,
  messageDigest: Buffer,
  overrides: Partial<adapters.U6AdapterInboundVerificationRequestV1> = {},
  role: string = ADAPTER_RUNTIME,
): Promise<{
  row: Record<string, unknown>;
  request: adapters.U6AdapterInboundVerificationRequestV1;
}> {
  return inScope(pool, role, asScope(s.scope), async (c, correlationId) => {
    const request = buildVerification(s, correlationId, messageDigest, {
      ...overrides,
    });
    return { row: (await verificationPort(c, request))[0]!, request };
  });
}

// ---------- read-result submit ----------
export type SubmitInput = Readonly<{
  label: string;
  verificationId: string;
  verificationDigest: Buffer;
  sequence: number;
  cursorVersion: number;
  envelopeOverrides?: Record<string, unknown>;
  overrides?: Partial<adapters.U6AdapterReadResultRequestV1>;
}>;

export function buildSubmit(
  s: U6M403Scenario,
  correlationId: string,
  input: SubmitInput,
): adapters.U6AdapterReadResultRequestV1 {
  const requestId =
    (input.overrides?.request_id as string | undefined) ?? randomUUID();
  const idempotencyKey =
    (input.overrides?.idempotency_key as string | undefined) ?? randomUUID();
  const causationId =
    (input.overrides?.causation_id as string | undefined) ?? randomUUID();
  const envelope = buildCaptureEnvelope(s.scope, correlationId, input.label, {
    request_id: requestId,
    idempotency_key: idempotencyKey,
    actor_ref: s.scope.principalId,
    causation_id: causationId,
    ...(input.envelopeOverrides ?? {}),
  }) as unknown as adapters.U6NestedRawIngressEnvelope;
  const unsigned = {
    contract_name: "freebyrd.u6.adapter-read-result",
    contract_version: "1",
    request_id: requestId,
    idempotency_key: idempotencyKey,
    tenant_id: s.scope.tenantId,
    location_id: s.scope.locationId,
    scope_kind: s.scope.scopeKind,
    principal_ref: s.scope.principalId,
    actor_ref: s.scope.principalId,
    correlation_id: correlationId,
    causation_id: causationId,
    provider_connection_id: s.connection.providerConnectionId,
    expected_connection_digest: s.connection.connectionDigest,
    expected_connection_version: s.connection.connectionVersion,
    adapter_registry_id: LOCAL_ADAPTER,
    adapter_implementation_digest: LOCAL_IMPLEMENTATION,
    adapter_mapping_revision_id: s.mapping.adapterMappingId,
    mapping_revision_digest: s.mapping.adapterMappingDigest,
    adapter_read_cursor_id: s.cursor.cursorId,
    cursor_partition_code: s.cursor.partition,
    expected_cursor_version: input.cursorVersion,
    expected_next_sequence: input.sequence,
    lease_generation: s.cursor.leaseGeneration,
    lease_token_hash: s.cursor.leaseTokenHash,
    source_sequence: input.sequence,
    adapter_inbound_verification_id: input.verificationId,
    verification_record_digest: input.verificationDigest,
    raw_ingress_envelope: envelope,
    local_fixture_digest: adapters.U6_M403_SEALED_DIGESTS.adapterFixture,
    rate_window_reference_digest: adapters.U6_M403_SEALED_DIGESTS.rateWindow,
    ...(input.overrides ?? {}),
  };
  const { request_digest: provided, ...rest } = unsigned as typeof unsigned & {
    request_digest?: Buffer;
  };
  return {
    ...rest,
    request_digest: provided ?? adapters.readResultRequestDigest(rest),
  };
}

export const submitPort = (
  c: PoolClient,
  request: adapters.U6AdapterReadResultRequestV1,
) =>
  callPort(
    c,
    `${AD}.submit_adapter_read_result_v1`,
    `${AD}.fb_u6_adapter_read_result_request_v1`,
    request,
  );

/** Message digest the verification must bind: the nested envelope content_sha256 for `label`. */
export function messageDigestFor(s: U5Scenario, label: string): Buffer {
  return buildCaptureEnvelope(s.scope, randomUUID(), label).content_sha256;
}

/** Verify then submit one sequence through the adapter runtime (two separate transactions). */
export async function verifyAndSubmit(
  pool: Pool,
  s: U6M403Scenario,
  label: string,
  sequence: number,
  cursorVersion: number,
  submitOverrides: Partial<SubmitInput> = {},
): Promise<{
  verification: Record<string, unknown>;
  row: Record<string, unknown>;
  request: adapters.U6AdapterReadResultRequestV1;
}> {
  const { row: verification } = await verifyInbound(
    pool,
    s,
    messageDigestFor(s, label),
  );
  return inScope(
    pool,
    ADAPTER_RUNTIME,
    asScope(s.scope),
    async (c, correlationId) => {
      const request = buildSubmit(s, correlationId, {
        label,
        verificationId: String(verification.adapter_inbound_verification_id),
        verificationDigest: verification.verification_record_digest as Buffer,
        sequence,
        cursorVersion,
        ...submitOverrides,
      });
      return {
        verification,
        row: (await submitPort(c, request))[0]!,
        request,
      };
    },
  );
}

// ---------- capability facts (administrator fixture) ----------
export type U6CapabilityFacts = Readonly<{
  manifestId: string;
  descriptorDigest: Buffer;
  targetDigest: Buffer;
  certificationId: string;
  certificationEvidence: Buffer;
  reconciliationCapabilityId: string;
  healthObservationId: string;
}>;

export async function seedCapabilityFacts(
  pool: Pool,
  s: U5Scenario,
  options: Partial<{
    certificationStatus: string;
    certificationExpiresInSeconds: number;
    healthState: string;
    healthFreshSeconds: number;
    manifestState: string;
    capabilityState: string;
    maxAgeSeconds: number;
  }> = {},
): Promise<U6CapabilityFacts> {
  const manifestId = randomUUID();
  const targetId = randomUUID();
  const targetDigest = kit6.u6SyntheticDigest(`target|${targetId}`);
  const descriptorDigest = kit6.u6SyntheticDigest(`descriptor|${manifestId}`);
  const certificationId = randomUUID();
  const certificationEvidence = kit6.u6SyntheticDigest(
    `certification|${certificationId}`,
  );
  const reconciliationCapabilityId = randomUUID();
  const healthObservationId = randomUUID();
  await asFixtureAdministrator(pool, s.scope, async (c) => {
    await c.query(
      `INSERT INTO ${HE}.capability_manifest(capability_manifest_id, provider_connection_id, tenant_id, location_id,
         capability_code, target_type, target_id, target_digest, contract_name, contract_version, descriptor_digest,
         effective_from_utc, manifest_state)
       VALUES ($1,$2,$3,$4,'LOCAL_SYNTHETIC_READBACK','SYNTHETIC_TARGET',$5,$6,'freebyrd.u6.synthetic-capability','1',$7,
         clock_timestamp() - interval '1 minute',$8)`,
      [
        manifestId,
        s.connection.providerConnectionId,
        s.scope.tenantId,
        s.scope.locationId,
        targetId,
        targetDigest,
        descriptorDigest,
        options.manifestState ?? "CERTIFIED",
      ],
    );
    await c.query(
      `INSERT INTO ${HE}.capability_certification(capability_certification_id, capability_manifest_id, tenant_id,
         location_id, certification_contract_name, certification_contract_version, verifier_reference_id,
         evidence_digest, certification_status, effective_from_utc, expires_at_utc)
       VALUES ($1,$2,$3,$4,'freebyrd.u6.synthetic-certification','1',$5,$6,$7,clock_timestamp() - interval '1 minute',
         clock_timestamp() + make_interval(secs => $8))`,
      [
        certificationId,
        manifestId,
        s.scope.tenantId,
        s.scope.locationId,
        randomUUID(),
        certificationEvidence,
        options.certificationStatus ?? "VALID",
        options.certificationExpiresInSeconds ?? 3600,
      ],
    );
    await c.query(
      `INSERT INTO ${HE}.reconciliation_capability(reconciliation_capability_id, capability_manifest_id, tenant_id,
         location_id, readback_contract_name, readback_contract_version, query_key_schema_digest, max_age_seconds,
         rate_window_seconds, capability_certification_id, capability_state, effective_from_utc)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,60,$9,$10,clock_timestamp() - interval '1 minute')`,
      [
        reconciliationCapabilityId,
        manifestId,
        s.scope.tenantId,
        s.scope.locationId,
        kit6.U6_M403_READBACK_CONTRACT.name,
        kit6.U6_M403_READBACK_CONTRACT.version,
        kit6.u6SyntheticDigest("query-key-schema"),
        options.maxAgeSeconds ?? 600,
        certificationId,
        options.capabilityState ?? "VALID",
      ],
    );
    await c.query(
      `INSERT INTO ${HE}.capability_health_observation(capability_health_observation_id, provider_connection_id,
         capability_manifest_id, tenant_id, location_id, health_state, observed_at_utc, freshness_deadline_utc,
         evidence_digest, fixture_digest, observer_kind, correlation_id, idempotency_key, request_digest)
       VALUES ($1,$2,$3,$4,$5,$6,clock_timestamp() - interval '1 second',
         clock_timestamp() + make_interval(secs => $7),$8,$9,'LOCAL_SYNTHETIC_FIXTURE',$10,$11,$12)`,
      [
        healthObservationId,
        s.connection.providerConnectionId,
        manifestId,
        s.scope.tenantId,
        s.scope.locationId,
        options.healthState ?? "HEALTHY",
        options.healthFreshSeconds ?? 3600,
        kit6.u6SyntheticDigest(`health|${healthObservationId}`),
        kit6.u6SyntheticDigest("health-fixture"),
        randomUUID(),
        randomUUID(),
        kit6.u6SyntheticDigest(`health-request|${healthObservationId}`),
      ],
    );
  });
  return {
    manifestId,
    descriptorDigest,
    targetDigest,
    certificationId,
    certificationEvidence,
    reconciliationCapabilityId,
    healthObservationId,
  };
}

/** Adds a later health observation (immutable facts: a change is a new row). */
export async function addHealthObservation(
  pool: Pool,
  s: U5Scenario,
  facts: U6CapabilityFacts,
  state: string,
  freshSeconds: number,
): Promise<string> {
  const id = randomUUID();
  await asFixtureAdministrator(pool, s.scope, (c) =>
    c.query(
      `INSERT INTO ${HE}.capability_health_observation(capability_health_observation_id, provider_connection_id,
         capability_manifest_id, tenant_id, location_id, health_state, observed_at_utc, freshness_deadline_utc,
         evidence_digest, fixture_digest, observer_kind, correlation_id, idempotency_key, request_digest)
       VALUES ($1,$2,$3,$4,$5,$6,clock_timestamp() - interval '2 seconds',
         clock_timestamp() + make_interval(secs => $7),$8,$9,'LOCAL_SYNTHETIC_FIXTURE',$10,$11,$12)`,
      [
        id,
        s.connection.providerConnectionId,
        facts.manifestId,
        s.scope.tenantId,
        s.scope.locationId,
        state,
        freshSeconds,
        kit6.u6SyntheticDigest(`health|${id}`),
        kit6.u6SyntheticDigest("health-fixture"),
        randomUUID(),
        randomUUID(),
        kit6.u6SyntheticDigest(`health-request|${id}`),
      ],
    ),
  );
  return id;
}

// ---------- reconciliation readback ----------
export function buildReadback(
  s: U5Scenario,
  correlationId: string,
  facts: U6CapabilityFacts,
  overrides: Partial<health.U6ReconciliationReadbackRequestV1> = {},
): health.U6ReconciliationReadbackRequestV1 {
  const now = Date.now();
  const unsigned = {
    contract_name: "freebyrd.u6.reconciliation-readback",
    contract_version: "1",
    request_id: randomUUID(),
    idempotency_key: randomUUID(),
    tenant_id: s.scope.tenantId,
    location_id: s.scope.locationId,
    scope_kind: s.scope.scopeKind,
    principal_ref: s.scope.principalId,
    actor_ref: s.scope.principalId,
    correlation_id: correlationId,
    causation_id: randomUUID(),
    provider_connection_id: s.connection.providerConnectionId,
    expected_connection_digest: s.connection.connectionDigest,
    expected_connection_version: s.connection.connectionVersion,
    reconciliation_capability_id: facts.reconciliationCapabilityId,
    readback_contract_name: kit6.U6_M403_READBACK_CONTRACT.name,
    readback_contract_version: kit6.U6_M403_READBACK_CONTRACT.version,
    capability_manifest_id: facts.manifestId,
    capability_manifest_digest: facts.descriptorDigest,
    related_action_ref: null,
    related_action_digest: null,
    related_ingress_ref: randomUUID(),
    related_ingress_digest: kit6.u6SyntheticDigest(`ingress|${randomUUID()}`),
    related_source_observation_ref: null,
    related_source_observation_digest: null,
    query_key_digest: kit6.u6SyntheticDigest(`query|${randomUUID()}`),
    result_digest: kit6.u6SyntheticDigest(`result|${randomUUID()}`),
    readback_outcome: "FOUND" as health.U6ReadbackOutcome,
    observed_at_utc: new Date(now - 5_000),
    local_fixture_digest: health.U6_M403_SEALED_HEALTH_DIGESTS.readbackFixture,
    evidence_digest: kit6.u6SyntheticDigest(`evidence|${randomUUID()}`),
    expected_capability_version: 1,
    freshness_deadline_utc: new Date(now + 300_000),
    ...overrides,
  };
  const { request_digest: provided, ...rest } = unsigned as typeof unsigned & {
    request_digest?: Buffer;
  };
  return {
    ...rest,
    request_digest:
      provided ?? health.reconciliationReadbackRequestDigest(rest),
  };
}

export const readbackPort = (
  c: PoolClient,
  request: health.U6ReconciliationReadbackRequestV1,
) =>
  callPort(
    c,
    `${HE}.record_reconciliation_readback_v1`,
    `${HE}.fb_u6_reconciliation_readback_request_v1`,
    request,
  );

export async function recordReadback(
  pool: Pool,
  s: U5Scenario,
  facts: U6CapabilityFacts,
  overrides: Partial<health.U6ReconciliationReadbackRequestV1> = {},
  role: string = VERIFICATION_RUNTIME,
): Promise<{
  row: Record<string, unknown>;
  request: health.U6ReconciliationReadbackRequestV1;
}> {
  return inScope(pool, role, asScope(s.scope), async (c, correlationId) => {
    const request = buildReadback(s, correlationId, facts, overrides);
    return { row: (await readbackPort(c, request))[0]!, request };
  });
}

// ---------- U4 restrictive capability fact ----------
export function buildU4Fact(
  s: U5Scenario,
  correlationId: string,
  facts: U6CapabilityFacts,
  overrides: Partial<health.U6U4CapabilityFactReadRequestV1> = {},
): health.U6U4CapabilityFactReadRequestV1 {
  const unsigned = {
    contract_name: "freebyrd.u6-u4-capability-fact-read",
    contract_version: "1",
    request_id: randomUUID(),
    idempotency_key: randomUUID(),
    tenant_id: s.scope.tenantId,
    location_id: s.scope.locationId,
    scope_kind: s.scope.scopeKind,
    principal_id: s.scope.principalId,
    correlation_id: correlationId,
    causation_id: randomUUID(),
    action_id: randomUUID(),
    action_intent_digest: kit6.u6SyntheticDigest(`intent|${randomUUID()}`),
    u6_capability_reference_id: facts.manifestId,
    u6_capability_reference_digest: facts.descriptorDigest,
    provider_connection_id: s.connection.providerConnectionId,
    expected_connection_digest: s.connection.connectionDigest,
    expected_connection_version: s.connection.connectionVersion,
    expected_adapter_registry_id: LOCAL_ADAPTER,
    expected_adapter_implementation_digest: LOCAL_IMPLEMENTATION,
    capability_manifest_id: facts.manifestId,
    capability_descriptor_digest: facts.descriptorDigest,
    target_digest: facts.targetDigest,
    capability_certification_id: facts.certificationId,
    certification_evidence_digest: facts.certificationEvidence,
    reconciliation_readback_id: null,
    readback_result_digest: null,
    required_freshness_deadline_utc: new Date(Date.now() + 60_000),
    local_profile_code: health.U6_M403_LOCAL_PROFILE_CODE,
    local_profile_digest:
      health.U6_M403_SEALED_HEALTH_DIGESTS.capabilityProfile,
    ...overrides,
  };
  const { request_digest: provided, ...rest } = unsigned as typeof unsigned & {
    request_digest?: Buffer;
  };
  return {
    ...rest,
    request_digest: provided ?? health.u4CapabilityFactRequestDigest(rest),
  };
}

export const u4FactPort = (
  c: PoolClient,
  request: health.U6U4CapabilityFactReadRequestV1,
) =>
  callPort(
    c,
    `${HE}.read_u4_restrictive_capability_fact_v1`,
    `${HE}.fb_u6_u4_capability_fact_read_request_v1`,
    request,
  );

export async function readU4Fact(
  pool: Pool,
  s: U5Scenario,
  facts: U6CapabilityFacts,
  overrides: Partial<health.U6U4CapabilityFactReadRequestV1> = {},
  role: string = U4_DEFINER,
): Promise<{
  row: Record<string, unknown>;
  request: health.U6U4CapabilityFactReadRequestV1;
}> {
  return inScope(pool, role, asScope(s.scope), async (c, correlationId) => {
    const request = buildU4Fact(s, correlationId, facts, overrides);
    return { row: (await u4FactPort(c, request))[0]!, request };
  });
}

// ---------- adapter-registry fact (health-definer owner session only) ----------
export function buildRegistryFact(
  scope: U5Scope,
  correlationId: string,
  overrides: Partial<adapters.U6AdapterRegistryFactReadRequestV1> = {},
): adapters.U6AdapterRegistryFactReadRequestV1 {
  const unsigned = {
    contract_name: "freebyrd.u6.adapter-registry-fact-read",
    contract_version: "1",
    request_id: randomUUID(),
    idempotency_key: randomUUID(),
    tenant_id: scope.tenantId,
    location_id: scope.locationId,
    scope_kind: scope.scopeKind,
    principal_id: scope.principalId,
    correlation_id: correlationId,
    causation_id: randomUUID(),
    adapter_registry_id: LOCAL_ADAPTER,
    expected_implementation_digest: LOCAL_IMPLEMENTATION,
    ...overrides,
  };
  const { request_digest: provided, ...rest } = unsigned as typeof unsigned & {
    request_digest?: Buffer;
  };
  return {
    ...rest,
    request_digest: provided ?? adapters.registryFactReadRequestDigest(rest),
  };
}

export const registryFactPort = (
  c: PoolClient,
  request: adapters.U6AdapterRegistryFactReadRequestV1,
) =>
  callPort(
    c,
    `${AD}.read_adapter_registry_fact_v1`,
    `${AD}.fb_u6_adapter_registry_fact_read_request_v1`,
    request,
  );

export async function readRegistryFact(
  pool: Pool,
  scope: U5Scope,
  overrides: Partial<adapters.U6AdapterRegistryFactReadRequestV1> = {},
  role = "fb_provider_capability_health_definer",
): Promise<Record<string, unknown>> {
  return inScope(
    pool,
    role,
    asScope(scope),
    async (c, correlationId) =>
      (
        await registryFactPort(
          c,
          buildRegistryFact(scope, correlationId, overrides),
        )
      )[0]!,
  );
}

/** Superuser text read of a timestamptz column in canonical digest form (microsecond precision). */
export async function utcText(
  pool: Pool,
  value: string | Date,
): Promise<string> {
  return String(
    (
      await pool.query(
        `SELECT to_char($1::timestamptz AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS t`,
        [value instanceof Date ? value.toISOString() : value],
      )
    ).rows[0].t,
  );
}

// ---------- fixture-confined DML (D2/D3: U6 relation writes appear only under tests/fixtures/unit6/**) ----------
/** Direct-DML probes used only to prove denial (they must fail for the calling role). */
export const M403_DIRECT_DML_PROBES = Object.freeze({
  cursorAdvance: `UPDATE ${AD}.adapter_read_cursor SET next_sequence = 9`,
  readbackRewrite: `UPDATE ${HE}.reconciliation_readback SET readback_outcome = 'NOT_FOUND'`,
  readbackInsert: `INSERT INTO ${HE}.reconciliation_readback(reconciliation_readback_id) VALUES (gen_random_uuid())`,
  registryRevoke: `UPDATE ${AD}.adapter_registry SET registry_state = 'REVOKED', revoked_at_utc = clock_timestamp(),
    revocation_reason_code = 'X' WHERE adapter_registry_id = 'b6000000-0000-4000-8000-000000000002'`,
} as const);

/** Administrator-seeded LOCAL_SYNTHETIC_ONLY mapping revision that is not yet effective. */
export async function seedFutureMapping(
  pool: Pool,
  s: U5Scenario,
): Promise<{ adapterMappingId: string; adapterMappingDigest: Buffer }> {
  const adapterMappingId = randomUUID();
  const adapterMappingDigest = kit6.u6SyntheticDigest(
    `future-mapping|${adapterMappingId}`,
  );
  await asFixtureAdministrator(pool, s.scope, (c) =>
    c.query(
      `INSERT INTO ${AD}.adapter_mapping_revision(adapter_mapping_revision_id, provider_connection_id, tenant_id,
         location_id, scope_kind, adapter_contract_version, inbound_schema_version, canonical_u5_mapping_ref,
         canonical_u5_mapping_digest, mapping_digest, mapping_status, effective_from_utc, approval_basis_ref)
       VALUES ($1,$2,$3,$4,$5,'1','FUTURE_SCHEMA',$6,$7,$8,'LOCAL_SYNTHETIC_ONLY',clock_timestamp() + interval '1 day',$9)`,
      [
        adapterMappingId,
        s.connection.providerConnectionId,
        s.scope.tenantId,
        s.scope.locationId,
        s.scope.scopeKind,
        s.mapping.ingressMappingId,
        s.mapping.ingressMappingDigest,
        adapterMappingDigest,
        randomUUID(),
      ],
    ),
  );
  return { adapterMappingId, adapterMappingDigest };
}

/**
 * Administrator insert of an observation row with a chosen state and no U5 acknowledgement, used only to prove that
 * the M403 acknowledgement check and the unchanged M402 state check reject it.
 */
export async function insertUnacknowledgedObservation(
  pool: Pool,
  s: U6M403Scenario,
  verificationId: string,
  state: "SUBMITTED_TO_U5" | "UNKNOWN",
): Promise<void> {
  await asFixtureAdministrator(pool, s.scope, (c) =>
    c.query(
      `INSERT INTO ${AD}.adapter_source_observation(adapter_source_observation_id, provider_connection_id,
         adapter_mapping_revision_id, adapter_read_cursor_id, adapter_inbound_verification_id, tenant_id, location_id,
         source_sequence, cursor_fence, raw_ingress_reference_id, raw_ingress_hash, observation_state, correlation_id,
         request_id, idempotency_key, request_digest, source_observation_digest)
       VALUES ($1,$2,$3,$4,$5,$6,$7,0,1,$8,$9,$10,$11,$12,$13,$14,$14)`,
      [
        randomUUID(),
        s.connection.providerConnectionId,
        s.mapping.adapterMappingId,
        s.cursor.cursorId,
        verificationId,
        s.scope.tenantId,
        s.scope.locationId,
        state === "SUBMITTED_TO_U5" ? randomUUID() : null,
        kit6.u6SyntheticDigest(`raw|${randomUUID()}`),
        state,
        randomUUID(),
        randomUUID(),
        randomUUID(),
        kit6.u6SyntheticDigest(`digest|${randomUUID()}`),
      ],
    ),
  );
}

/** Administrator-seeded capability revocation for one manifest (append-only fixture fact). */
export async function seedCapabilityRevocation(
  pool: Pool,
  s: U5Scenario,
  manifestId: string,
): Promise<void> {
  await asFixtureAdministrator(pool, s.scope, (c) =>
    c.query(
      `INSERT INTO ${HE}.capability_revocation(capability_revocation_id, provider_connection_id, capability_manifest_id,
         tenant_id, location_id, reason_code, evidence_digest, effective_at_utc, actor_principal_ref, correlation_id,
         idempotency_key, request_digest, prior_connection_version, resulting_connection_version)
       VALUES ($1,$2,$3,$4,$5,'SYNTHETIC_CAPABILITY_REVOKED',$6,clock_timestamp() - interval '1 second',$7,$8,$9,$10,1,2)`,
      [
        randomUUID(),
        s.connection.providerConnectionId,
        manifestId,
        s.scope.tenantId,
        s.scope.locationId,
        kit6.u6SyntheticDigest("revocation-evidence"),
        s.scope.principalId,
        randomUUID(),
        randomUUID(),
        kit6.u6SyntheticDigest(`revocation-request|${randomUUID()}`),
      ],
    ),
  );
}
