import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runner } from "node-pg-migrate";
import type { ClientBase, Pool } from "pg";
import {
  applyUnit6FoundationMigrations,
  expectedUnit6FoundationMigrationNames,
  unit6FoundationMigrationsTable,
  verifyUnit6FoundationMigrationManifest,
} from "./unit6.js";

/**
 * Unit 5 / U6-foundation combined tranche runner: exact manifests, the Rev-5 executable order
 * M301 -> M401 -> M402 -> M302 -> M303 -> M304, and the fail-closed catalog verifier. Unit 1-4 runner bytes,
 * manifests and directories are never modified. U6 M403 is excluded.
 */
export const unit5MigrationMode =
  "UNIT_5_U6_FOUNDATION_LOCAL_SYNTHETIC_ONLY" as const;
const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

export const expectedUnit5MigrationNames = [
  "202610010301_unit5_ingress_evidence_foundation.sql",
  "202610010302_unit5_scope_dedup_and_quarantine.sql",
  "202610010303_unit5_canonical_event_ports.sql",
  "202610010304_unit5_acl_rls_catalog_assertions.sql",
] as const;
export const unit5MigrationsTable = "freebyrd_unit5_migrations" as const;
export const expectedTrancheOrder = [
  "202610010301",
  "202610010401",
  "202610010402",
  "202610010302",
  "202610010303",
  "202610010304",
] as const;
export const expectedFrozenLockfileSha256 =
  "2a8c3dd8fd2c96156d41ad0a35248c44365f6c3d5ff6b293a9e0e0bfbabe15c5";

export const unit5U6Definers = [
  "fb_evidence_audit_definer",
  "fb_event_ingress_normalization_definer",
  "fb_provider_capability_health_definer",
  "fb_provider_adapters_definer",
] as const;
export const unit5U6Runtimes = [
  "fb_ingress_runtime",
  "fb_event_ingress_query_runtime",
  "fb_evidence_access_audit_runtime",
  "fb_provider_capability_setup_runtime",
  "fb_provider_adapter_runtime",
] as const;
export const unit5U6Roles = [...unit5U6Definers, ...unit5U6Runtimes] as const;

const SP_INGRESS =
  "search_path=pg_catalog, freebyrd_event_ingress_normalization, freebyrd_control, freebyrd_evidence_audit, pg_temp";
const SP_EVIDENCE =
  "search_path=pg_catalog, freebyrd_evidence_audit, freebyrd_control, pg_temp";
const SP_HEALTH =
  "search_path=pg_catalog, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp";
const SP_N2 =
  "search_path=pg_catalog, freebyrd_provider_capability_health, freebyrd_control, pg_temp";
const SP_XWALK =
  "search_path=pg_catalog, freebyrd_provider_adapters, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp";
const SP_BIND =
  "search_path=pg_catalog, freebyrd_provider_adapters, freebyrd_provider_capability_health, freebyrd_control, pg_temp";

type FunctionSpec = Readonly<{
  schema: string;
  name: string;
  argType: string;
  owner: string;
  searchPath: string;
  grantees: readonly string[];
}>;
const fn = (
  schema: string,
  name: string,
  argType: string,
  owner: string,
  searchPath: string,
  grantees: readonly string[],
): FunctionSpec => ({ schema, name, argType, owner, searchPath, grantees });
const EV = "freebyrd_evidence_audit";
const IN = "freebyrd_event_ingress_normalization";
const HE = "freebyrd_provider_capability_health";
const AD = "freebyrd_provider_adapters";
const EVD = "fb_evidence_audit_definer";
const IND = "fb_event_ingress_normalization_definer";
const HED = "fb_provider_capability_health_definer";
const ADD = "fb_provider_adapters_definer";

/** Effective roster: ten U5 functions (work order §8.1 + D1-D6 annex §2.1) and six U6 functions (§8.2 + N2). */
export const unit5U6FunctionRoster: readonly FunctionSpec[] = [
  fn(
    EV,
    "record_raw_evidence_reference_v1",
    "fb_u5_raw_evidence_reference_write_request_v1",
    EVD,
    SP_EVIDENCE,
    [IND],
  ),
  fn(
    EV,
    "record_evidence_access_v1",
    "fb_u5_evidence_access_request_v1",
    EVD,
    SP_EVIDENCE,
    ["fb_evidence_access_audit_runtime", IND],
  ),
  fn(
    IN,
    "capture_raw_ingress_v1",
    "fb_u5_raw_ingress_envelope_v1",
    IND,
    SP_INGRESS,
    ["fb_ingress_runtime", ADD],
  ),
  fn(
    IN,
    "resolve_and_normalize_ingress_v1",
    "fb_u5_ingress_normalization_request_v1",
    IND,
    SP_INGRESS,
    ["fb_ingress_runtime"],
  ),
  fn(
    IN,
    "request_canonical_event_publication_v1",
    "fb_u5_publication_request_v1",
    IND,
    SP_INGRESS,
    [],
  ),
  fn(
    IN,
    "read_ingress_disposition_v1",
    "fb_u5_ingress_read_request_v1",
    IND,
    SP_INGRESS,
    ["fb_event_ingress_query_runtime"],
  ),
  fn(
    IN,
    "publish_canonical_event_v1",
    "fb_u5_canonical_event_publication_request_v1",
    IND,
    SP_INGRESS,
    [],
  ),
  fn(
    IN,
    "subscribe_canonical_delivery_v1",
    "fb_u5_canonical_delivery_subscription_request_v1",
    IND,
    SP_INGRESS,
    [],
  ),
  fn(
    IN,
    "read_canonical_delivery_status_v1",
    "fb_u5_canonical_delivery_status_request_v1",
    IND,
    SP_INGRESS,
    [],
  ),
  fn(
    IN,
    "replay_canonical_delivery_v1",
    "fb_u5_canonical_delivery_replay_request_v1",
    IND,
    SP_INGRESS,
    [],
  ),
  fn(
    HE,
    "read_provider_connection_lifecycle_fact_v1",
    "fb_u6_provider_connection_lifecycle_fact_read_request_v1",
    HED,
    SP_N2,
    [ADD],
  ),
  fn(
    HE,
    "register_provider_connection_v1",
    "fb_u6_provider_connection_registration_request_v1",
    HED,
    SP_HEALTH,
    ["fb_provider_capability_setup_runtime"],
  ),
  fn(
    HE,
    "record_synthetic_capability_snapshot_v1",
    "fb_u6_synthetic_capability_snapshot_request_v1",
    HED,
    SP_HEALTH,
    ["fb_provider_capability_setup_runtime"],
  ),
  fn(
    HE,
    "revoke_provider_connection_v1",
    "fb_u6_provider_connection_revocation_request_v1",
    HED,
    SP_HEALTH,
    ["fb_provider_capability_setup_runtime"],
  ),
  fn(
    AD,
    "register_provider_crosswalk_v1",
    "fb_u6_provider_crosswalk_registration_request_v1",
    ADD,
    SP_XWALK,
    [],
  ),
  fn(
    AD,
    "read_provider_entity_crosswalk_binding_v1",
    "fb_u6_provider_entity_crosswalk_binding_read_request_v1",
    ADD,
    SP_BIND,
    [IND],
  ),
];
export const signatureOf = (f: FunctionSpec): string =>
  `${f.schema}.${f.name}(${f.schema}.${f.argType})`;

/** Composite type → non-owner USAGE grantees among the nine U5/U6 roles. */
export const unit5U6TypeUsage: Readonly<Record<string, readonly string[]>> = {
  [`${EV}.fb_u5_raw_evidence_reference_write_request_v1`]: [EVD, IND],
  [`${EV}.fb_u5_evidence_access_request_v1`]: [
    EVD,
    IND,
    "fb_evidence_access_audit_runtime",
  ],
  [`${IN}.fb_u5_raw_ingress_envelope_v1`]: [IND, "fb_ingress_runtime", ADD],
  [`${IN}.fb_u5_ingress_normalization_request_v1`]: [IND, "fb_ingress_runtime"],
  [`${IN}.fb_u5_canonical_fact_input_v1`]: [IND, "fb_ingress_runtime"],
  [`${IN}.fb_u5_ingress_read_request_v1`]: [
    IND,
    "fb_event_ingress_query_runtime",
  ],
  [`${IN}.fb_u5_publication_request_v1`]: [IND],
  [`${IN}.fb_u5_canonical_event_publication_request_v1`]: [IND],
  [`${IN}.fb_u5_canonical_delivery_subscription_request_v1`]: [IND],
  [`${IN}.fb_u5_canonical_delivery_status_request_v1`]: [IND],
  [`${IN}.fb_u5_canonical_delivery_replay_request_v1`]: [IND],
  [`${IN}.fb_u5_canonical_delivery_fact_v1`]: [IND],
  [`${IN}.fb_u5_canonical_delivery_v1`]: [IND],
  [`${HE}.fb_u6_provider_connection_registration_request_v1`]: [
    HED,
    "fb_provider_capability_setup_runtime",
  ],
  [`${HE}.fb_u6_synthetic_capability_snapshot_request_v1`]: [
    HED,
    "fb_provider_capability_setup_runtime",
  ],
  [`${HE}.fb_u6_provider_connection_revocation_request_v1`]: [
    HED,
    "fb_provider_capability_setup_runtime",
  ],
  [`${HE}.fb_u6_provider_connection_lifecycle_fact_read_request_v1`]: [
    HED,
    ADD,
  ],
  [`${AD}.fb_u6_provider_crosswalk_registration_request_v1`]: [ADD],
  [`${AD}.fb_u6_provider_entity_crosswalk_binding_read_request_v1`]: [ADD, IND],
};

/** New schemas → non-owner USAGE grantees. */
export const unit5U6SchemaUsage: Readonly<Record<string, readonly string[]>> = {
  [IN]: [IND, "fb_event_ingress_query_runtime", "fb_ingress_runtime", ADD],
  [HE]: [ADD, HED, "fb_provider_capability_setup_runtime"],
  [AD]: [IND, ADD],
};

/** Module ownership of tranche relations (used for cross-module isolation checks). */
export const unit5U6Relations: Readonly<Record<string, readonly string[]>> = {
  [EVD]: [`${EV}.raw_evidence_reference`, `${EV}.evidence_access_audit`],
  [IND]: [
    "ingress_lineage",
    "ingress_scope_binding_snapshot",
    "ingress_dedup_key",
    "ingress_scope_resolution",
    "ingress_quarantine",
    "ingress_mapping_revision",
    "canonical_event_envelope",
    "canonical_event_fact",
    "canonical_event_publication_request",
    "canonical_event_publication_attempt",
    "canonical_producer_checkpoint",
    "canonical_publication_log",
    "canonical_delivery_subscription",
    "publication_fault_fixture",
  ].map((t) => `${IN}.${t}`),
  [HED]: [
    "provider_connection",
    "provider_credential_reference",
    "capability_manifest",
    "capability_health_observation",
    "capability_certification",
    "capability_revocation",
    "reconciliation_capability",
    "reconciliation_readback",
  ].map((t) => `${HE}.${t}`),
  [ADD]: [
    "adapter_registry",
    "adapter_mapping_revision",
    "provider_entity_crosswalk",
    "adapter_read_cursor",
    "adapter_inbound_verification",
    "adapter_source_observation",
  ].map((t) => `${AD}.${t}`),
};
export const unit5U6MetadataTables = [
  `${IN}.unit5_migration_metadata`,
  `${HE}.unit6_foundation_migration_metadata`,
] as const;

type ManifestEntry = Readonly<{ name: string; sha256: string }>;
export type Unit5MigrationManifest = Readonly<{
  schemaVersion: 1;
  algorithm: "SHA-256";
  stage: "U5_INGRESS_CANONICAL_V1";
  roleFixture: ManifestEntry;
  migrations: readonly ManifestEntry[];
}>;

function failure(reason: string): never {
  throw new Error(`FB_UNIT5_MIGRATION_MANIFEST_MISMATCH:${reason}`);
}
const sha256File = async (path: string): Promise<string> =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");

/** Verifies the exact M301-M304 manifest, role-fixture hash, directory contents and frozen lockfile before any DDL. */
export async function verifyUnit5MigrationManifest(
  basePath: string = root,
): Promise<Unit5MigrationManifest> {
  const candidate = JSON.parse(
    await readFile(
      resolve(basePath, "db/schema/unit5-migration-checksums.json"),
      "utf8",
    ),
  ) as {
    schemaVersion?: unknown;
    algorithm?: unknown;
    stage?: unknown;
    roleFixture?: { name?: unknown; sha256?: unknown };
    migrations?: unknown;
  };
  if (
    candidate.schemaVersion !== 1 ||
    candidate.algorithm !== "SHA-256" ||
    candidate.stage !== "U5_INGRESS_CANONICAL_V1"
  )
    failure("HEADER");
  const fixtureName = "tests/fixtures/unit5/u5_u6_role_bootstrap.sql";
  if (
    candidate.roleFixture?.name !== fixtureName ||
    typeof candidate.roleFixture.sha256 !== "string" ||
    (await sha256File(resolve(basePath, fixtureName))) !==
      candidate.roleFixture.sha256
  )
    failure("ROLE_FIXTURE");
  const entries = candidate.migrations;
  if (
    !Array.isArray(entries) ||
    entries.length !== expectedUnit5MigrationNames.length
  )
    failure("ENTRY_COUNT");
  const migrations = (
    entries as Array<{ name?: unknown; sha256?: unknown }>
  ).map((entry, index) => {
    if (entry.name !== expectedUnit5MigrationNames[index])
      failure(`NAME_${index + 1}`);
    if (
      typeof entry.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(entry.sha256)
    )
      failure(`CHECKSUM_FORMAT_${index + 1}`);
    return { name: String(entry.name), sha256: entry.sha256 };
  });
  const directory = resolve(basePath, "db/migrations/unit5");
  const names = (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name)
    .sort();
  if (names.join("|") !== [...expectedUnit5MigrationNames].join("|"))
    failure("DIRECTORY_CONTENT");
  for (const entry of migrations)
    if ((await sha256File(resolve(directory, entry.name))) !== entry.sha256)
      failure(`CHECKSUM_${entry.name}`);
  if (
    (await sha256File(resolve(basePath, "pnpm-lock.yaml"))) !==
    expectedFrozenLockfileSha256
  )
    failure("FROZEN_LOCKFILE");
  return {
    schemaVersion: 1,
    algorithm: "SHA-256",
    stage: "U5_INGRESS_CANONICAL_V1",
    roleFixture: {
      name: fixtureName,
      sha256: String(candidate.roleFixture.sha256),
    },
    migrations,
  };
}

const unit5Runner = (dbClient: ClientBase, count: number) =>
  runner({
    direction: "up",
    count,
    migrationLoaderStrategies: [{ extensions: [".sql"], loader: "legacySql" }],
    migrationsSchema: "public",
    schema: "public",
    checkOrder: true,
    createSchema: false,
    createMigrationsSchema: false,
    singleTransaction: false,
    advisoryLockMode: "fail",
    log: () => undefined,
    dbClient,
    dir: resolve(root, "db/migrations/unit5"),
    migrationsTable: unit5MigrationsTable,
  });

/**
 * Applies the combined tranche in Rev-5 executable order on a disposable local/test database that already
 * holds Units 2-4 and the U5/U6 role fixture: M301, then U6 M401-M402, then M302-M304.
 * onApplied (optional) observes each step for apply evidence.
 */
export async function applyUnit5U6FoundationMigrations(
  dbClient: ClientBase,
  onApplied: (migrationId: string) => void = () => undefined,
): Promise<void> {
  await verifyUnit5MigrationManifest();
  await verifyUnit6FoundationMigrationManifest();
  await unit5Runner(dbClient, 1);
  onApplied("202610010301");
  await applyUnit6FoundationMigrations(dbClient);
  onApplied("202610010401");
  onApplied("202610010402");
  for (const id of ["202610010302", "202610010303", "202610010304"]) {
    await unit5Runner(dbClient, 1);
    onApplied(id);
  }
}

export type Unit5U6CatalogVerification = Readonly<{
  appliedUnit5: readonly string[];
  appliedUnit6: readonly string[];
  metadataIds: readonly string[];
  functions: readonly Record<string, unknown>[];
  executeMatrix: readonly Record<string, unknown>[];
  typeUsage: readonly Record<string, unknown>[];
  tables: readonly Record<string, unknown>[];
}>;

/** Exact catalog assertion set for M301-M304/M401-M402. Throws on any drift. */
export async function verifyUnit5U6DatabaseCatalog(
  db: ClientBase | Pool,
): Promise<Unit5U6CatalogVerification> {
  const fail = (reason: string): never => {
    throw new Error(`FB_UNIT5_CATALOG_MISMATCH:${reason}`);
  };
  const q = async (sql: string, params: unknown[] = []) =>
    (await db.query(sql, params)).rows;
  const appliedUnit5 = (
    await q(`SELECT name FROM public.${unit5MigrationsTable} ORDER BY id`)
  ).map((r) => String(r.name));
  const appliedUnit6 = (
    await q(
      `SELECT name FROM public.${unit6FoundationMigrationsTable} ORDER BY id`,
    )
  ).map((r) => String(r.name));
  if (
    appliedUnit5.join("|") !==
      expectedUnit5MigrationNames
        .map((n) => n.replace(/\.sql$/, ""))
        .join("|") ||
    appliedUnit6.join("|") !==
      expectedUnit6FoundationMigrationNames
        .map((n) => n.replace(/\.sql$/, ""))
        .join("|")
  )
    fail("APPLIED_SET");
  const metadataIds = (
    await q(
      `SELECT migration_id, created_at FROM ${IN}.unit5_migration_metadata UNION ALL SELECT migration_id, created_at FROM ${HE}.unit6_foundation_migration_metadata ORDER BY created_at, migration_id`,
    )
  ).map((r) => String(r.migration_id));
  if (metadataIds.join("|") !== expectedTrancheOrder.join("|"))
    fail("APPLY_ORDER_METADATA");

  const roles = await q(
    "SELECT rolname, rolcanlogin, rolsuper, rolinherit, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_roles WHERE rolname = ANY($1::text[])",
    [[...unit5U6Roles]],
  );
  if (roles.length !== unit5U6Roles.length) fail("ROLE_COUNT");
  for (const r of roles)
    for (const [key, value] of Object.entries(r))
      if (key !== "rolname" && value !== false)
        fail(`ROLE_ATTRIBUTE:${r.rolname}:${key}`);
  const memberships = await q(
    "SELECT p.rolname AS parent, m2.rolname AS member, m.admin_option, m.inherit_option, m.set_option FROM pg_auth_members m JOIN pg_roles p ON p.oid=m.roleid JOIN pg_roles m2 ON m2.oid=m.member WHERE p.rolname = ANY($1::text[]) OR m2.rolname = ANY($1::text[])",
    [[...unit5U6Roles]],
  );
  for (const definer of unit5U6Definers) {
    const rows = memberships.filter((m) => m.parent === definer);
    if (
      rows.length !== 1 ||
      rows[0]!.member !== "fb_migration" ||
      rows[0]!.admin_option ||
      rows[0]!.inherit_option ||
      !rows[0]!.set_option
    )
      fail(`DEFINER_MEMBERSHIP:${definer}`);
  }
  if (memberships.length !== unit5U6Definers.length) fail("EXTRA_MEMBERSHIP");

  const functions = await q(
    `SELECT n.nspname, p.proname, pg_get_userbyid(p.proowner) AS owner, p.prosecdef, p.proconfig, p.pronargs, p.pronargdefaults,
       pg_get_function_identity_arguments(p.oid) AS identity_arguments, has_function_privilege('public',p.oid,'EXECUTE') AS public_execute,
       (SELECT count(*)::int FROM pg_proc o WHERE o.pronamespace=p.pronamespace AND o.proname=p.proname) AS overloads,
       EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.is_grantable AND a.grantee<>p.proowner) AS grant_option
     FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
     WHERE n.nspname IN ($1,$2,$3) OR (n.nspname=$4 AND p.proname IN ('record_raw_evidence_reference_v1','record_evidence_access_v1'))
     ORDER BY n.nspname, p.proname`,
    [IN, HE, AD, EV],
  );
  if (functions.length !== unit5U6FunctionRoster.length) fail("FUNCTION_COUNT");
  for (const spec of unit5U6FunctionRoster) {
    const row = functions.find(
      (r) => r.nspname === spec.schema && r.proname === spec.name,
    );
    if (
      !row ||
      row.owner !== spec.owner ||
      !row.prosecdef ||
      row.pronargs !== 1 ||
      row.pronargdefaults !== 0 ||
      row.overloads !== 1 ||
      row.public_execute ||
      row.grant_option ||
      JSON.stringify(row.proconfig) !== JSON.stringify([spec.searchPath]) ||
      (row.identity_arguments !== `p_request ${spec.schema}.${spec.argType}` &&
        row.identity_arguments !== `p_envelope ${spec.schema}.${spec.argType}`)
    )
      fail(`FUNCTION_CONTRACT:${spec.name}`);
  }
  const allRoles = (
    await q(
      "SELECT rolname FROM pg_roles WHERE rolname LIKE 'fb\\_%' ESCAPE '\\' ORDER BY rolname",
    )
  ).map((r) => String(r.rolname));
  const executeMatrix: Record<string, unknown>[] = [];
  for (const spec of unit5U6FunctionRoster)
    for (const role of allRoles) {
      const granted = (
        await q("SELECT has_function_privilege($1,$2,'EXECUTE') AS g", [
          role,
          signatureOf(spec),
        ])
      )[0]!.g as boolean;
      executeMatrix.push({ function: spec.name, role, granted });
      if (granted !== (role === spec.owner || spec.grantees.includes(role)))
        fail(`EXECUTE_MATRIX:${spec.name}:${role}`);
    }

  const typeUsage: Record<string, unknown>[] = [];
  for (const [type, grantees] of Object.entries(unit5U6TypeUsage)) {
    if (
      (
        await q(
          "SELECT has_type_privilege('public',$1::regtype,'USAGE') AS g",
          [type],
        )
      )[0]!.g
    )
      fail(`TYPE_PUBLIC_USAGE:${type}`);
    for (const role of unit5U6Roles) {
      const granted = (
        await q("SELECT has_type_privilege($1,$2::regtype,'USAGE') AS g", [
          role,
          type,
        ])
      )[0]!.g as boolean;
      typeUsage.push({ type, role, granted });
      if (granted !== grantees.includes(role))
        fail(`TYPE_USAGE:${type}:${role}`);
    }
  }
  for (const [schema, grantees] of Object.entries(unit5U6SchemaUsage))
    for (const role of unit5U6Roles) {
      const facts = (
        await q(
          "SELECT has_schema_privilege($1,$2,'USAGE') AS u, has_schema_privilege($1,$2,'CREATE') AS c",
          [role, schema],
        )
      )[0]!;
      if (facts.c || Boolean(facts.u) !== grantees.includes(role))
        fail(`SCHEMA_USAGE:${schema}:${role}`);
    }

  const ownedBy = new Map<string, string>();
  for (const [owner, relations] of Object.entries(unit5U6Relations))
    for (const relation of relations) ownedBy.set(relation, owner);
  const tables = await q(
    `SELECT n.nspname || '.' || c.relname AS rel, pg_get_userbyid(c.relowner) AS owner, c.relrowsecurity, c.relforcerowsecurity
     FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE c.relkind IN ('r','p') AND (n.nspname IN ($1,$2,$3) OR (n.nspname=$4 AND c.relname IN ('raw_evidence_reference','evidence_access_audit')))
     ORDER BY 1`,
    [IN, HE, AD, EV],
  );
  if (tables.length !== ownedBy.size + unit5U6MetadataTables.length)
    fail("TABLE_COUNT");
  for (const t of tables) {
    const rel = String(t.rel);
    if (
      !ownedBy.has(rel) &&
      !(unit5U6MetadataTables as readonly string[]).includes(rel)
    )
      fail(`UNEXPECTED_TABLE:${rel}`);
    if (
      t.owner !== "fb_migration" ||
      !t.relrowsecurity ||
      !t.relforcerowsecurity
    )
      fail(`TABLE_OWNER_OR_RLS:${rel}`);
    for (const role of unit5U6Roles) {
      const any = (
        await q(
          "SELECT has_table_privilege($1,$2::regclass,'SELECT') OR has_table_privilege($1,$2::regclass,'INSERT') OR has_table_privilege($1,$2::regclass,'UPDATE') OR has_table_privilege($1,$2::regclass,'DELETE') OR has_table_privilege($1,$2::regclass,'TRUNCATE') OR has_table_privilege($1,$2::regclass,'REFERENCES') OR has_table_privilege($1,$2::regclass,'TRIGGER') OR has_any_column_privilege($1,$2::regclass,'SELECT') OR has_any_column_privilege($1,$2::regclass,'UPDATE') AS g",
          [role, rel],
        )
      )[0]!.g as boolean;
      // Runtimes hold no relation privilege; each definer touches only its own module's relations.
      if (any && role !== ownedBy.get(rel))
        fail(`TABLE_PRIVILEGE:${rel}:${role}`);
    }
    if (
      (
        await q(
          "SELECT has_table_privilege('public',$1::regclass,'SELECT') AS g",
          [rel],
        )
      )[0]!.g
    )
      fail(`PUBLIC_SELECT:${rel}`);
  }
  // N2 §4.2: health definer SELECTs only the nine literal provider_connection fields.
  const columns = await q(
    `SELECT attname FROM pg_attribute WHERE attrelid='${HE}.provider_connection'::regclass AND attnum>0 AND NOT attisdropped AND has_column_privilege($1,attrelid,attnum,'SELECT') ORDER BY attname`,
    [HED],
  );
  if (
    columns.map((c) => c.attname).join(",") !==
    "adapter_registry_id,connection_configuration_digest,connection_kind,connection_lifecycle,connection_version,location_id,provider_connection_id,scope_kind,tenant_id"
  )
    fail("N2_COLUMN_SELECT");
  // No U5/U6 role reaches U4 or other evidence-audit relations; no definer/runtime touches U4 callables.
  for (const role of unit5U6Roles) {
    const leaks = (
      await q(
        `SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
         WHERE n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' AND c.relkind IN ('r','p','S','v','m')
           AND NOT (n.nspname IN ($2,$3,$4) OR (n.nspname=$5 AND c.relname IN ('raw_evidence_reference','evidence_access_audit')))
           AND (has_table_privilege($1,c.oid,'SELECT') OR has_table_privilege($1,c.oid,'INSERT') OR has_table_privilege($1,c.oid,'UPDATE') OR has_table_privilege($1,c.oid,'DELETE'))`,
        [role, IN, HE, AD, EV],
      )
    )[0]!.n;
    if (leaks !== 0) fail(`PREDECESSOR_TABLE_PRIVILEGE:${role}`);
    const u4 = (
      await q(
        "SELECT has_schema_privilege($1,'freebyrd_action_ledger_delivery','USAGE') AS u, (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='freebyrd_action_ledger_delivery' AND has_function_privilege($1,p.oid,'EXECUTE')) AS x",
        [role],
      )
    )[0]!;
    if (u4.u || u4.x !== 0) fail(`U4_SURFACE:${role}`);
  }
  const sequences = (
    await q(
      "SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind='S' AND n.nspname IN ($1,$2,$3)",
      [IN, HE, AD],
    )
  )[0]!.n;
  if (sequences !== 0) fail("SEQUENCE_PRESENT");
  const registry = await q(
    `SELECT adapter_registry_id::text AS id, adapter_code, adapter_class FROM ${AD}.adapter_registry ORDER BY 1`,
  );
  if (
    registry
      .map((r) => `${r.id}:${r.adapter_code}:${r.adapter_class}`)
      .join("|") !==
    "b6000000-0000-4000-8000-000000000001:NULL_READ_ADAPTER:NULL_READ_ADAPTER|b6000000-0000-4000-8000-000000000002:LOCAL_SYNTHETIC_READ_ADAPTER:LOCAL_SYNTHETIC_READ_ADAPTER"
  )
    fail("D2_ADAPTER_REGISTRY");
  return {
    appliedUnit5,
    appliedUnit6,
    metadataIds,
    functions,
    executeMatrix,
    typeUsage,
    tables,
  };
}

/** Normalized metadata-only catalog export queries (no table data) for pre/post G4 evidence. */
export const unit5U6CatalogExportQueries = {
  role_attributes:
    "SELECT rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls FROM pg_roles WHERE rolname LIKE 'fb\\_%' ESCAPE '\\' ORDER BY rolname",
  role_memberships:
    "SELECT parent.rolname AS parent_role, member.rolname AS member_role, m.admin_option, m.inherit_option, m.set_option FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid JOIN pg_roles member ON member.oid=m.member WHERE parent.rolname LIKE 'fb\\_%' ESCAPE '\\' OR member.rolname LIKE 'fb\\_%' ESCAPE '\\' ORDER BY 1,2",
  parameter_acl:
    "SELECT p.parname, CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee, a.privilege_type, a.is_grantable FROM pg_parameter_acl p LEFT JOIN LATERAL aclexplode(p.paracl) a ON true ORDER BY 1,2,3",
  schema_acl:
    "SELECT n.nspname, pg_get_userbyid(n.nspowner) AS owner, CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee, a.privilege_type, a.is_grantable FROM pg_namespace n LEFT JOIN LATERAL aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) a ON true WHERE n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' ORDER BY 1,3,4",
  relation_acl:
    "SELECT n.nspname, c.relname, c.relkind, pg_get_userbyid(c.relowner) AS owner, c.relrowsecurity, c.relforcerowsecurity, CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee, a.privilege_type, a.is_grantable FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 'S'::\"char\" ELSE 'r'::\"char\" END,c.relowner))) a ON true WHERE n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' AND c.relkind IN ('r','p','S','v','m') ORDER BY 1,2,7,8",
  column_acl:
    "SELECT n.nspname, c.relname, att.attname, CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee, a.privilege_type, a.is_grantable FROM pg_attribute att JOIN pg_class c ON c.oid=att.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(att.attacl) a WHERE att.attnum>0 AND NOT att.attisdropped AND n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' ORDER BY 1,2,3,4,5",
  policies:
    "SELECT schemaname, tablename, policyname, permissive, roles::text AS roles, cmd, qual, with_check FROM pg_policies WHERE schemaname LIKE 'freebyrd\\_%' ESCAPE '\\' ORDER BY 1,2,3",
  types:
    "SELECT n.nspname, t.typname, pg_get_userbyid(t.typowner) AS owner, CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee, a.privilege_type FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace LEFT JOIN LATERAL aclexplode(COALESCE(t.typacl,acldefault('T',t.typowner))) a ON true WHERE n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' AND t.typtype='c' AND NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid=t.typrelid AND c.relkind<>'c') ORDER BY 1,2,4",
  functions:
    "SELECT n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS identity_arguments, pg_get_function_result(p.oid) AS result, pg_get_userbyid(p.proowner) AS owner, p.prosecdef, p.proconfig::text AS proconfig, p.pronargdefaults, CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee, a.privilege_type, a.is_grantable FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace LEFT JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a ON true WHERE n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' ORDER BY 1,2,3,9,10",
  indexes:
    "SELECT schemaname, tablename, indexname, indexdef FROM pg_indexes WHERE schemaname LIKE 'freebyrd\\_%' ESCAPE '\\' ORDER BY 1,2,3",
  constraints:
    "SELECT n.nspname, c.relname, con.conname, con.contype, pg_get_constraintdef(con.oid,true) AS definition FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' ORDER BY 1,2,3",
  comments:
    "SELECT n.nspname, c.relname, d.objsubid, d.description FROM pg_description d JOIN pg_class c ON c.oid=d.objoid AND d.classoid='pg_class'::regclass JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' UNION ALL SELECT n.nspname, p.proname, 0, d.description FROM pg_description d JOIN pg_proc p ON p.oid=d.objoid AND d.classoid='pg_proc'::regclass JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' ORDER BY 1,2,3",
  triggers:
    "SELECT n.nspname, c.relname, t.tgisinternal, t.tgenabled, t.tgtype, p.proname AS trigger_function, con.contype, con.conname, cn.nspname AS constraint_nspname, cc.relname AS constraint_relname, rc.relname AS constraint_referenced_relname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid LEFT JOIN pg_constraint con ON con.oid=t.tgconstraint LEFT JOIN pg_class cc ON cc.oid=con.conrelid LEFT JOIN pg_namespace cn ON cn.oid=cc.relnamespace LEFT JOIN pg_class rc ON rc.oid=con.confrelid WHERE n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' ORDER BY 1,2,8,6,5",
  migration_metadata: `SELECT 'unit5' AS register, migration_id, module_owner, validation_ref, created_at FROM ${IN}.unit5_migration_metadata UNION ALL SELECT 'unit6_foundation', migration_id, module_owner, validation_ref, created_at FROM ${HE}.unit6_foundation_migration_metadata ORDER BY created_at, migration_id`,
} as const;

/** Runs every export query; the metadata query returns [] before M401 exists (pre-apply export). */
export async function exportUnit5U6Catalog(
  db: ClientBase | Pool,
): Promise<Record<string, readonly Record<string, unknown>[]>> {
  const exported: Record<string, readonly Record<string, unknown>[]> = {};
  const present = (
    await db.query(
      `SELECT to_regclass('${IN}.unit5_migration_metadata') IS NOT NULL AND to_regclass('${HE}.unit6_foundation_migration_metadata') IS NOT NULL AS present`,
    )
  ).rows[0].present as boolean;
  for (const [name, sql] of Object.entries(unit5U6CatalogExportQueries)) {
    if (name === "migration_metadata" && !present) {
      exported[name] = [];
      continue;
    }
    exported[name] = (await db.query(sql)).rows;
  }
  return exported;
}
