/**
 * Unit 5 / U6-foundation local/synthetic integration harness. Disposable PostgreSQL only; synthetic identifiers,
 * opaque references and digests only; no provider, credential, endpoint, network or real data. Mutable U6 fixture
 * facts (manifests, mapping revisions) and the D3 fault fixture are seeded here by the disposable bootstrap
 * administrator (D2/D3); owner-only functions are exercised through owner sessions (D5).
 */
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from "@testcontainers/postgresql";
import { Pool, type PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { applyUnit2Migrations } from "../../../apps/migration/src/main.js";
import { applyUnit3Migrations } from "../../../apps/migration/src/unit3.js";
import {
  applyUnit4Migrations,
  exportUnit4Catalog,
} from "../../../apps/migration/src/unit4.js";
import {
  applyUnit5U6FoundationMigrations,
  exportUnit5U6Catalog,
} from "../../../apps/migration/src/unit5.js";
import { provisionU4Roles, U4_POSTGRES_IMAGE } from "../unit4/harness.js";
import {
  asFixtureAdministrator,
  asScope,
  callPort,
  envelopeBase,
  IN,
  inScope,
  type U5Crosswalk,
  type U5Mapping,
  type U5Scope,
  type U6Connection,
} from "./session.js";
import {
  registerConnection,
  registerCrosswalk,
  seedAdapterMapping,
} from "../unit6/fixture.js";
import * as ingress from "../../../packages/modules/event-ingress-normalization/src/unit5/index.js";
import * as evidence from "../../../packages/modules/evidence-audit/src/unit5/index.js";
import {
  unit5 as kit5,
  unit6 as kit6,
} from "../../../packages/testkit/src/index.js";

export const U5_POSTGRES_IMAGE = U4_POSTGRES_IMAGE;
const root = resolve(process.cwd());

export * from "./session.js";
export * from "../unit6/fixture.js";

export type U5Database = Readonly<{
  container: StartedPostgreSqlContainer;
  pool: Pool;
  applied: readonly string[];
  catalogBefore: Record<string, readonly Record<string, unknown>[]>;
  catalogAfter: Record<string, readonly Record<string, unknown>[]>;
  unit4CatalogBefore: Record<string, readonly Record<string, unknown>[]>;
}>;

async function writeCatalogExport(
  label: string,
  stage: string,
  exported: Record<string, readonly Record<string, unknown>[]>,
): Promise<void> {
  const directory = process.env.FREEBYRD_U5_CATALOG_EXPORT_DIR;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await writeFile(
    resolve(directory, `${label}-${stage}.json`),
    `${JSON.stringify(exported, null, 2)}\n`,
  );
}

export async function provisionU5Roles(client: PoolClient): Promise<void> {
  await provisionU4Roles(client);
  await client.query(
    await readFile(
      resolve(root, "tests/fixtures/unit5/u5_u6_role_bootstrap.sql"),
      "utf8",
    ),
  );
}

/** Fresh disposable database: roles, Units 2-4, then M301 -> M401 -> M402 -> M302 -> M303 -> M304. */
export async function startU5Database(label?: string): Promise<U5Database> {
  const container = await new PostgreSqlContainer(U5_POSTGRES_IMAGE).start();
  const pool = new Pool({
    connectionString: container.getConnectionUri(),
    max: 12,
  });
  const client = await pool.connect();
  try {
    await provisionU4Roles(client);
    await applyUnit2Migrations(client);
    await applyUnit3Migrations(client);
    await applyUnit4Migrations(client);
    const unit4CatalogBefore = await exportUnit4Catalog(client);
    await client.query(
      await readFile(
        resolve(root, "tests/fixtures/unit5/u5_u6_role_bootstrap.sql"),
        "utf8",
      ),
    );
    const catalogBefore = await exportUnit5U6Catalog(client);
    const applied: string[] = [];
    await applyUnit5U6FoundationMigrations(client, (id) => applied.push(id));
    const catalogAfter = await exportUnit5U6Catalog(client);
    if (label) {
      await writeCatalogExport(label, "pre-m301-m304", catalogBefore);
      await writeCatalogExport(label, "post-m301-m304", catalogAfter);
    }
    return {
      container,
      pool,
      applied,
      catalogBefore,
      catalogAfter,
      unit4CatalogBefore,
    };
  } finally {
    client.release();
  }
}

export async function seedTenant(
  pool: Pool,
  withLocation = false,
): Promise<U5Scope> {
  const tenantId = randomUUID();
  const principalId = randomUUID();
  const locationId = withLocation ? randomUUID() : null;
  await inScope(
    pool,
    "fb_api_runtime",
    { tenantId, principalId, locationId: null },
    async (c) => {
      await c.query(
        "INSERT INTO freebyrd_tenant_location.tenant(tenant_id,lifecycle_status,schema_version) VALUES($1,'ACTIVE',1)",
        [tenantId],
      );
      await c.query(
        "INSERT INTO freebyrd_identity_scope.principal(tenant_id,principal_id,lifecycle_status,schema_version) VALUES($1,$2,'ACTIVE',1)",
        [tenantId, principalId],
      );
    },
  );
  if (locationId)
    await inScope(
      pool,
      "fb_api_runtime",
      { tenantId, principalId, locationId },
      async (c) => {
        await c.query(
          "INSERT INTO freebyrd_tenant_location.location(tenant_id,location_id,lifecycle_status,schema_version) VALUES($1,$2,'ACTIVE',1)",
          [tenantId, locationId],
        );
      },
    );
  return {
    tenantId,
    principalId,
    locationId,
    scopeKind: locationId ? "LOCATION" : "TENANT",
  };
}

// ---------- U5 capture ----------
export function buildCaptureEnvelope(
  scope: U5Scope,
  correlationId: string,
  label: string,
  overrides: Partial<ingress.U5RawIngressEnvelopeV1> = {},
): ingress.U5RawIngressEnvelopeV1 {
  const content = kit5.syntheticContent(label);
  const unsigned = {
    contract_name: "freebyrd.u5.raw-ingress-envelope",
    contract_version: "1",
    ...envelopeBase(scope, correlationId),
    actor_ref: null,
    provenance_digest: kit5.syntheticDigest(`provenance|${label}`),
    classification: "INTERNAL" as const,
    occurred_at_utc: new Date("2026-10-01T00:00:00.000Z"),
    received_at_utc: new Date("2026-10-01T00:00:01.000Z"),
    source_kind: "LOCAL_SYNTHETIC" as const,
    source_system_code: kit5.U5_SYNTHETIC_SOURCE_SYSTEM,
    source_delivery_key_hash: kit5.syntheticDigest(`delivery|${label}`),
    claimed_source_reference: `synthetic-ref-${label}`,
    claimed_source_schema: kit5.U5_SYNTHETIC_SOURCE_SCHEMA,
    claimed_source_time_text: "2026-10-01T00:00:00Z",
    opaque_reference_class: evidence.U5_OPAQUE_REFERENCE_CLASS,
    opaque_storage_reference: kit5.syntheticOpaqueReference(label),
    content_sha256: content.sha256,
    content_byte_length: content.byteLength,
    redaction_profile_version: kit5.U5_SYNTHETIC_REDACTION_PROFILE,
    ...overrides,
  };
  const { request_digest: provided, ...rest } = unsigned as typeof unsigned & {
    request_digest?: Buffer;
  };
  return {
    ...rest,
    request_digest: provided ?? ingress.rawIngressEnvelopeDigest(rest),
  };
}

export async function capture(
  pool: Pool,
  scope: U5Scope,
  label: string,
  overrides: Partial<ingress.U5RawIngressEnvelopeV1> = {},
  role = "fb_ingress_runtime",
): Promise<{
  row: Record<string, unknown>;
  envelope: ingress.U5RawIngressEnvelopeV1;
}> {
  return inScope(pool, role, asScope(scope), async (c, correlationId) => {
    const envelope = buildCaptureEnvelope(
      scope,
      correlationId,
      label,
      overrides,
    );
    const rows = await callPort(
      c,
      `${IN}.capture_raw_ingress_v1`,
      `${IN}.fb_u5_raw_ingress_envelope_v1`,
      envelope,
    );
    return { row: rows[0]!, envelope };
  });
}

export const U5_FIXTURE_FACT_FIELDS = Object.freeze([
  {
    field_code: "OBSERVED_COUNT",
    value_kind: "INTEGER",
    field_classification: "INTERNAL",
  },
  {
    field_code: "OBSERVED_LABEL",
    value_kind: "TEXT",
    field_classification: "INTERNAL",
  },
  {
    field_code: "OBSERVED_AMOUNT",
    value_kind: "NUMERIC",
    field_classification: "CONFIDENTIAL",
  },
  {
    field_code: "OBSERVED_FLAG",
    value_kind: "BOOLEAN",
    field_classification: "PUBLIC",
  },
] as const);

/** Administrator-seeded U5 ingress mapping revision (U5 fixture fact) plus the U6 adapter mapping revision via the U6 fixture. */
export async function seedMappings(
  pool: Pool,
  scope: U5Scope,
  connection: U6Connection,
): Promise<U5Mapping> {
  const ingressMappingId = randomUUID();
  const ingressMappingDigest = kit5.syntheticDigest(
    `ingress-mapping|${ingressMappingId}`,
  );
  await asFixtureAdministrator(pool, scope, (c) =>
    c.query(
      `INSERT INTO ${IN}.ingress_mapping_revision(ingress_mapping_revision_id, tenant_id, location_id, scope_kind,
       source_system_code, source_schema, canonical_contract_name, canonical_contract_version, canonical_event_type,
       fact_field_codes, fact_value_kinds, fact_classifications, mapping_digest, mapping_status, effective_from_utc,
       approval_basis_ref)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'LOCAL_SYNTHETIC_ONLY',clock_timestamp() - interval '1 minute',$14)`,
      [
        ingressMappingId,
        scope.tenantId,
        scope.locationId,
        scope.scopeKind,
        kit5.U5_SYNTHETIC_SOURCE_SYSTEM,
        kit5.U5_SYNTHETIC_SOURCE_SCHEMA,
        kit5.U5_SYNTHETIC_CANONICAL_CONTRACT.name,
        kit5.U5_SYNTHETIC_CANONICAL_CONTRACT.version,
        kit5.U5_SYNTHETIC_CANONICAL_CONTRACT.eventType,
        U5_FIXTURE_FACT_FIELDS.map((f) => f.field_code),
        U5_FIXTURE_FACT_FIELDS.map((f) => f.value_kind),
        U5_FIXTURE_FACT_FIELDS.map((f) => f.field_classification),
        ingressMappingDigest,
        randomUUID(),
      ],
    ),
  );
  const adapter = await seedAdapterMapping(
    pool,
    scope,
    connection,
    ingressMappingId,
    ingressMappingDigest,
  );
  return {
    ingressMappingId,
    ingressMappingDigest,
    ...adapter,
  };
}

export type U5Scenario = Readonly<{
  scope: U5Scope;
  connection: U6Connection;
  mapping: U5Mapping;
  crosswalk: U5Crosswalk;
}>;

/** Tenant (+ optional location), current LOCAL_SYNTHETIC connection, mappings and one immutable crosswalk. */
export async function seedScenario(
  pool: Pool,
  withLocation = false,
): Promise<U5Scenario> {
  const scope = await seedTenant(pool, withLocation);
  const registered = await registerConnection(pool, scope);
  if (registered.classification !== "SUCCESS")
    throw new Error("FB_TEST_CONNECTION_NOT_REGISTERED");
  const connection: U6Connection = {
    providerConnectionId: String(registered.provider_connection_id),
    connectionDigest: registered.connection_configuration_digest as Buffer,
    connectionVersion: Number(registered.connection_version),
  };
  const mapping = await seedMappings(pool, scope, connection);
  const canonicalObjectId = randomUUID();
  const crosswalk: U5Crosswalk = {
    externalKeyHash: kit6.syntheticExternalKeyHash(randomUUID()),
    canonicalObjectId,
    canonicalObjectDigest: kit6.u6SyntheticDigest(
      `object|${canonicalObjectId}`,
    ),
  };
  const xw = await registerCrosswalk(
    pool,
    scope,
    connection,
    mapping,
    crosswalk,
  );
  if (xw.classification !== "SUCCESS")
    throw new Error("FB_TEST_CROSSWALK_NOT_REGISTERED");
  return { scope, connection, mapping, crosswalk };
}

// ---------- U5 normalization ----------
export function syntheticFacts(
  label: string,
): ingress.U5CanonicalFactInputV1[] {
  const base = {
    text_value: null,
    integer_value: null,
    numeric_value: null,
    boolean_value: null,
    timestamp_value: null,
    uuid_value: null,
    digest_value: null,
  };
  return [
    {
      ...base,
      fact_ordinal: 1,
      field_code: "OBSERVED_COUNT",
      value_kind: "INTEGER",
      integer_value: 42,
      field_classification: "INTERNAL",
    },
    {
      ...base,
      fact_ordinal: 2,
      field_code: "OBSERVED_LABEL",
      value_kind: "TEXT",
      text_value: `synthetic ${label}`,
      field_classification: "INTERNAL",
    },
    {
      ...base,
      fact_ordinal: 3,
      field_code: "OBSERVED_AMOUNT",
      value_kind: "NUMERIC",
      numeric_value: "12.5",
      field_classification: "CONFIDENTIAL",
    },
    {
      ...base,
      fact_ordinal: 4,
      field_code: "OBSERVED_FLAG",
      value_kind: "BOOLEAN",
      boolean_value: true,
      field_classification: "PUBLIC",
    },
  ];
}

export function buildNormalization(
  scenario: U5Scenario,
  correlationId: string,
  lineage: { lineageId: string; stateVersion: number; contentSha256: Buffer },
  label: string,
  overrides: Partial<ingress.U5IngressNormalizationRequestV1> = {},
): ingress.U5IngressNormalizationRequestV1 {
  const { scope, connection, mapping, crosswalk } = scenario;
  const facts = overrides.facts ?? syntheticFacts(label);
  const payload = ingress.canonicalPayloadDigest(facts);
  const parsedRef =
    overrides.parsed_source_reference_hash ??
    kit5.syntheticDigest(`parsed-ref|${label}`);
  const classification = overrides.classification ?? "INTERNAL";
  const objectId = overrides.canonical_object_id ?? crosswalk.canonicalObjectId;
  const eventDigest = ingress.canonicalEventDigest({
    tenant_id: scope.tenantId,
    location_id: scope.locationId,
    scope_kind: scope.scopeKind,
    canonical_contract_name: kit5.U5_SYNTHETIC_CANONICAL_CONTRACT.name,
    canonical_contract_version: kit5.U5_SYNTHETIC_CANONICAL_CONTRACT.version,
    canonical_event_type: kit5.U5_SYNTHETIC_CANONICAL_CONTRACT.eventType,
    canonical_object_type: kit6.U6_SYNTHETIC_CANONICAL_OBJECT_TYPE,
    canonical_object_id: objectId,
    lineage_id: lineage.lineageId,
    source_system_code: kit5.U5_SYNTHETIC_SOURCE_SYSTEM,
    parsed_source_reference_hash: parsedRef,
    content_sha256: lineage.contentSha256,
    classification,
    payload_digest: payload,
  });
  const unsigned = {
    contract_name: "freebyrd.u5.ingress-normalization",
    contract_version: "1",
    ...envelopeBase(scope, correlationId),
    actor_ref: null,
    provenance_digest: kit5.syntheticDigest(`normalize-provenance|${label}`),
    classification,
    occurred_at_utc: new Date("2026-10-01T00:00:00.000Z"),
    received_at_utc: new Date("2026-10-01T00:00:01.000Z"),
    lineage_id: lineage.lineageId,
    expected_lineage_state_version: lineage.stateVersion,
    provider_connection_id: connection.providerConnectionId,
    expected_connection_digest: connection.connectionDigest,
    expected_connection_version: connection.connectionVersion,
    source_entity_type: kit6.U6_SYNTHETIC_ENTITY_TYPE,
    source_key_hash: crosswalk.externalKeyHash,
    canonical_object_type: kit6.U6_SYNTHETIC_CANONICAL_OBJECT_TYPE,
    canonical_object_id: objectId,
    canonical_object_digest: crosswalk.canonicalObjectDigest,
    adapter_mapping_revision_id: mapping.adapterMappingId,
    adapter_mapping_revision_digest: mapping.adapterMappingDigest,
    ingress_mapping_revision_id: mapping.ingressMappingId,
    ingress_mapping_digest: mapping.ingressMappingDigest,
    parsed_source_reference_hash: parsedRef,
    parsed_source_schema: kit5.U5_SYNTHETIC_SOURCE_SCHEMA,
    parsed_observed_at_utc: new Date("2026-10-01T00:00:00.000Z"),
    parsed_provider_created_at_utc: null,
    canonical_event_type: kit5.U5_SYNTHETIC_CANONICAL_CONTRACT.eventType,
    canonical_payload_digest: payload,
    canonical_event_digest: eventDigest,
    facts,
    ...overrides,
  };
  const { request_digest: provided, ...rest } = unsigned as typeof unsigned & {
    request_digest?: Buffer;
  };
  return {
    ...rest,
    request_digest: provided ?? ingress.ingressNormalizationDigest(rest),
  };
}

export async function normalize(
  pool: Pool,
  scenario: U5Scenario,
  lineage: { lineageId: string; stateVersion: number; contentSha256: Buffer },
  label: string,
  overrides: Partial<ingress.U5IngressNormalizationRequestV1> = {},
): Promise<{
  row: Record<string, unknown>;
  request: ingress.U5IngressNormalizationRequestV1;
}> {
  return inScope(
    pool,
    "fb_ingress_runtime",
    asScope(scenario.scope),
    async (c, correlationId) => {
      const request = buildNormalization(
        scenario,
        correlationId,
        lineage,
        label,
        overrides,
      );
      const rows = await callPort(
        c,
        `${IN}.resolve_and_normalize_ingress_v1`,
        `${IN}.fb_u5_ingress_normalization_request_v1`,
        request,
      );
      return { row: rows[0]!, request };
    },
  );
}

/** Replays an exact prior normalization request (same idempotency key and digest) in a new transaction. */
export async function replayNormalization(
  pool: Pool,
  scope: U5Scope,
  request: ingress.U5IngressNormalizationRequestV1,
): Promise<Record<string, unknown>> {
  return inScope(
    pool,
    "fb_ingress_runtime",
    asScope(scope, request.correlation_id),
    async (c) =>
      (
        await callPort(
          c,
          `${IN}.resolve_and_normalize_ingress_v1`,
          `${IN}.fb_u5_ingress_normalization_request_v1`,
          request,
        )
      )[0]!,
  );
}

/** Captures then canonicalizes one synthetic delivery end to end. */
export async function captureAndNormalize(
  pool: Pool,
  scenario: U5Scenario,
  label: string,
  overrides: Partial<ingress.U5IngressNormalizationRequestV1> = {},
) {
  const captured = await capture(pool, scenario.scope, label);
  const lineage = {
    lineageId: String(captured.row.lineage_id),
    stateVersion: 1,
    contentSha256: captured.envelope.content_sha256,
  };
  const normalized = await normalize(pool, scenario, lineage, label, overrides);
  return { captured, lineage, normalized };
}

// ---------- U5 reads / delivery ----------
export async function readDisposition(
  pool: Pool,
  scope: U5Scope,
  lineageId: string,
  overrides: Partial<ingress.U5IngressReadRequestV1> = {},
  role = "fb_event_ingress_query_runtime",
): Promise<Record<string, unknown>> {
  return inScope(pool, role, asScope(scope), async (c, correlationId) => {
    const unsigned = {
      contract_name: "freebyrd.u5.ingress-disposition-read",
      contract_version: "1",
      ...envelopeBase(scope, correlationId),
      actor_ref: null,
      lineage_id: lineageId,
      purpose_code: "U5_SYNTHETIC_DISPOSITION_REVIEW",
      permitted_redaction_profile_version: kit5.U5_SYNTHETIC_REDACTION_PROFILE,
      ...overrides,
    };
    const request = {
      ...unsigned,
      request_digest: ingress.ingressDispositionReadDigest(unsigned),
    };
    return (
      await callPort(
        c,
        `${IN}.read_ingress_disposition_v1`,
        `${IN}.fb_u5_ingress_read_request_v1`,
        request,
      )
    )[0]!;
  });
}

/** D5: owner-only delivery interfaces exercised through an ingress-definer owner session. */
export async function subscribeDelivery(
  pool: Pool,
  scope: U5Scope,
  overrides: Partial<ingress.U5CanonicalDeliverySubscriptionRequestV1> = {},
): Promise<Record<string, unknown>> {
  return inScope(
    pool,
    "fb_event_ingress_normalization_definer",
    asScope(scope),
    async (c, correlationId) => {
      const unsigned = {
        contract_name: "freebyrd.canonical-delivery",
        contract_version: "1",
        ...envelopeBase(scope, correlationId),
        subscriber_code: "LOCAL_SYNTHETIC_TEST" as const,
        max_classification: "RESTRICTED" as const,
        redaction_profile_version: kit5.U5_SYNTHETIC_REDACTION_PROFILE,
        event_type_filter: null,
        ...overrides,
      };
      const request = {
        ...unsigned,
        request_digest: ingress.deliverySubscriptionDigest(unsigned),
      };
      return (
        await callPort(
          c,
          `${IN}.subscribe_canonical_delivery_v1`,
          `${IN}.fb_u5_canonical_delivery_subscription_request_v1`,
          request,
        )
      )[0]!;
    },
  );
}

export async function deliveryStatus(
  pool: Pool,
  scope: U5Scope,
  subscriptionId: string,
) {
  return inScope(
    pool,
    "fb_event_ingress_normalization_definer",
    asScope(scope),
    async (c, correlationId) =>
      (
        await callPort(
          c,
          `${IN}.read_canonical_delivery_status_v1`,
          `${IN}.fb_u5_canonical_delivery_status_request_v1`,
          {
            contract_name: "freebyrd.canonical-delivery",
            contract_version: "1",
            ...envelopeBase(scope, correlationId),
            request_digest: kit5.syntheticDigest(`status|${subscriptionId}`),
            subscription_id: subscriptionId,
          },
        )
      )[0]!,
  );
}

export async function replayDelivery(
  pool: Pool,
  scope: U5Scope,
  subscriptionId: string,
  afterSourceSequence = 0,
  maxDeliveries = 100,
) {
  return inScope(
    pool,
    "fb_event_ingress_normalization_definer",
    asScope(scope),
    async (c, correlationId) =>
      callPort(
        c,
        `${IN}.replay_canonical_delivery_v1`,
        `${IN}.fb_u5_canonical_delivery_replay_request_v1`,
        {
          contract_name: "freebyrd.canonical-delivery",
          contract_version: "1",
          ...envelopeBase(scope, correlationId),
          request_digest: kit5.syntheticDigest(`replay|${subscriptionId}`),
          subscription_id: subscriptionId,
          after_source_sequence: afterSourceSequence,
          max_deliveries: maxDeliveries,
        },
      ),
  );
}

/** D3: the disposable bootstrap administrator arms one sealed fault for an exact origin key/digest. */
export async function armPublicationFault(
  pool: Pool,
  scope: U5Scope,
  lineageId: string,
  originIdempotencyKey: string,
  originRequestDigest: Buffer,
): Promise<string> {
  const id = randomUUID();
  await asFixtureAdministrator(pool, scope, (c) =>
    c.query(
      `INSERT INTO ${IN}.publication_fault_fixture(publication_fault_fixture_id, lineage_id, origin_idempotency_key,
       origin_request_digest, fault_phase, fixture_digest) VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        id,
        lineageId,
        originIdempotencyKey,
        originRequestDigest,
        kit5.U5_PUBLICATION_FAULT_PHASE,
        kit5.syntheticDigest(`fault|${id}`),
      ],
    ),
  );
  return id;
}
