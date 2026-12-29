import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { runner } from "node-pg-migrate";
import type { ClientBase, Pool } from "pg";

export const migrationMode = "UNIT_2_LOCAL_TEST_ONLY" as const;
const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const expectedMigrationNames = [
  "202609300001_unit2_roles_and_schemas.sql",
  "202609300002_unit2_scope_and_rls.sql",
  "202609300003_unit2_append_only_audit.sql",
  "202609300004_unit2_reservation_outbox.sql",
] as const;
const expectedRoles = [
  "fb_api_runtime",
  "fb_migration",
  "fb_worker_runtime",
  "fb_provider_action_runtime",
  "fb_verification",
] as const;
const expectedSchemaTables = [
  ["freebyrd_tenant_location", "tenant"],
  ["freebyrd_tenant_location", "location"],
  ["freebyrd_identity_scope", "principal"],
  ["freebyrd_identity_scope", "principal_scope"],
  ["freebyrd_evidence_audit", "audit_head"],
  ["freebyrd_evidence_audit", "audit_event"],
  ["freebyrd_action_ledger_delivery", "normalized_consequence"],
  ["freebyrd_action_ledger_delivery", "action_reservation"],
  ["freebyrd_action_ledger_delivery", "canonical_event_outbox"],
] as const;

type MigrationManifestEntry = Readonly<{ name: string; sha256: string }>;
export type Unit2MigrationManifest = Readonly<{
  schemaVersion: 1;
  algorithm: "SHA-256";
  migrations: readonly MigrationManifestEntry[];
}>;
export type Unit2DatabaseVerification = Readonly<{
  migrationCount: number;
  scopedTableCount: number;
  metadataCount: number;
  appliedMigrations: readonly string[];
  roles: readonly Record<string, unknown>[];
  scopedTables: readonly Record<string, unknown>[];
  policies: readonly Record<string, unknown>[];
  constraints: readonly Record<string, unknown>[];
  indexes: readonly Record<string, unknown>[];
  functions: readonly Record<string, unknown>[];
  grants: readonly Record<string, unknown>[];
}>;
function manifestFailure(reason: string): never {
  throw new Error(`FB_UNIT2_MIGRATION_MANIFEST_MISMATCH:${reason}`);
}

/** Verifies exact Unit 2 migration names, order, and SHA-256 values before any DDL runs. */
export async function verifyUnit2MigrationManifest(
  basePath: string = root,
): Promise<Unit2MigrationManifest> {
  const candidate = JSON.parse(
    await readFile(
      resolve(basePath, "db/schema/unit2-migration-checksums.json"),
      "utf8",
    ),
  ) as {
    schemaVersion?: unknown;
    algorithm?: unknown;
    migrations?: Array<{ name?: unknown; sha256?: unknown }>;
  };
  if (candidate.schemaVersion !== 1 || candidate.algorithm !== "SHA-256")
    manifestFailure("HEADER");
  if (
    !Array.isArray(candidate.migrations) ||
    candidate.migrations.length !== expectedMigrationNames.length
  )
    manifestFailure("ENTRY_COUNT");
  const migrations = candidate.migrations.map((entry, index) => {
    if (
      typeof entry.name !== "string" ||
      entry.name !== expectedMigrationNames[index]
    )
      manifestFailure(`NAME_${index + 1}`);
    if (
      typeof entry.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(entry.sha256)
    )
      manifestFailure(`CHECKSUM_FORMAT_${index + 1}`);
    return { name: entry.name, sha256: entry.sha256 };
  });
  for (const entry of migrations) {
    const actual = createHash("sha256")
      .update(await readFile(resolve(basePath, "db/migrations", entry.name)))
      .digest("hex");
    if (actual !== entry.sha256) manifestFailure(`CHECKSUM_${entry.name}`);
  }
  return { schemaVersion: 1, algorithm: "SHA-256", migrations };
}

/** Runs the four ordered Unit 2 SQL migrations in a disposable local/test database. */
export async function applyUnit2Migrations(
  dbClient: ClientBase,
): Promise<void> {
  await verifyUnit2MigrationManifest();
  await runner({
    dbClient,
    direction: "up",
    dir: resolve(root, "db/migrations"),
    migrationLoaderStrategies: [{ extensions: [".sql"], loader: "legacySql" }],
    migrationsTable: "freebyrd_unit2_migrations",
    migrationsSchema: "public",
    schema: "public",
    checkOrder: true,
    createSchema: false,
    createMigrationsSchema: false,
    singleTransaction: false,
    advisoryLockMode: "fail",
    log: () => undefined,
  });
}

/** Exports and validates the complete Unit 2 migration/catalog control state for machine-readable synthetic evidence. */
export async function verifyUnit2DatabaseSchema(
  dbClient: ClientBase | Pool,
): Promise<Unit2DatabaseVerification> {
  const migrationRows = await dbClient.query(
    "SELECT name FROM public.freebyrd_unit2_migrations ORDER BY id",
  );
  const metadataRows = await dbClient.query(
    "SELECT migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner FROM freebyrd_control.unit2_migration_metadata ORDER BY migration_id",
  );
  const expectedApplied = expectedMigrationNames.map((name) =>
    name.replace(/\.sql$/, ""),
  );
  if (
    migrationRows.rows.map((row) => row.name).join("|") !==
      expectedApplied.join("|") ||
    metadataRows.rows.length !== 4
  )
    manifestFailure("APPLIED_ORDER_OR_METADATA");
  const tableRows = await dbClient.query(
    "SELECT n.nspname AS schema_name,c.relname AS table_name,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) AS owner FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE (n.nspname,c.relname) IN (SELECT * FROM unnest($1::text[],$2::text[])) ORDER BY n.nspname,c.relname",
    [
      expectedSchemaTables.map(([schema]) => schema),
      expectedSchemaTables.map(([, table]) => table),
    ],
  );
  if (
    tableRows.rows.length !== expectedSchemaTables.length ||
    tableRows.rows.some(
      (row) =>
        !row.relrowsecurity ||
        !row.relforcerowsecurity ||
        row.owner !== "fb_migration",
    )
  )
    manifestFailure("RLS_OR_OWNER_DRIFT");
  const roleRows = await dbClient.query(
    "SELECT rolname,rolbypassrls,rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication FROM pg_roles WHERE rolname = ANY($1::text[]) ORDER BY rolname",
    [[...expectedRoles]],
  );
  if (
    roleRows.rows.length !== expectedRoles.length ||
    roleRows.rows.some(
      (row) =>
        row.rolbypassrls ||
        row.rolcanlogin ||
        row.rolsuper ||
        row.rolcreatedb ||
        row.rolcreaterole ||
        row.rolreplication,
    )
  )
    manifestFailure("ROLE_PRIVILEGE_DRIFT");
  const policyRows = await dbClient.query(
    "SELECT schemaname,tablename,policyname,cmd,qual,with_check FROM pg_policies WHERE schemaname IN ('freebyrd_tenant_location','freebyrd_identity_scope','freebyrd_evidence_audit','freebyrd_action_ledger_delivery') ORDER BY schemaname,tablename,policyname",
  );
  const constraintRows = await dbClient.query(
    "SELECT n.nspname AS schema_name,c.relname AS table_name,con.conname,pg_get_constraintdef(con.oid) AS definition FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('freebyrd_tenant_location','freebyrd_identity_scope','freebyrd_evidence_audit','freebyrd_action_ledger_delivery') ORDER BY n.nspname,c.relname,con.conname",
  );
  const constraintText = constraintRows.rows
    .map((row) => `${row.conname}:${row.definition}`)
    .join("|");
  for (const token of [
    "audit_event_tenant_audit_event_unique",
    "action_reservation_audit_fk",
    "FOREIGN KEY (tenant_id, audit_event_id)",
    "action_reservation_consequence_unique",
    "action_reservation_consequence_scope_fk",
    "outbox_reservation_scope_fk",
    "UNIQUE NULLS NOT DISTINCT",
  ])
    if (!constraintText.includes(token))
      manifestFailure("RELATIONSHIP_OR_UNIQUENESS_DRIFT");
  const indexRows = await dbClient.query(
    "SELECT schemaname,tablename,indexname,indexdef FROM pg_indexes WHERE schemaname IN ('freebyrd_tenant_location','freebyrd_identity_scope','freebyrd_evidence_audit','freebyrd_action_ledger_delivery') ORDER BY schemaname,tablename,indexname",
  );
  const functionRows = await dbClient.query(
    "SELECT n.nspname AS schema_name,p.proname,p.prosecdef,p.proconfig,has_function_privilege('public',p.oid,'EXECUTE') AS public_execute FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('freebyrd_evidence_audit','freebyrd_action_ledger_delivery') ORDER BY n.nspname,p.proname",
  );
  if (functionRows.rows.some((row) => row.prosecdef && row.public_execute))
    manifestFailure("PUBLIC_DEFINER_EXECUTE_DRIFT");
  const grantRows = await dbClient.query(
    "SELECT grantee,table_schema,table_name,privilege_type FROM information_schema.role_table_grants WHERE grantee LIKE 'fb_%' AND table_schema LIKE 'freebyrd_%' ORDER BY grantee,table_schema,table_name,privilege_type",
  );
  return {
    migrationCount: migrationRows.rows.length,
    scopedTableCount: tableRows.rows.length,
    metadataCount: metadataRows.rows.length,
    appliedMigrations: migrationRows.rows.map((row) => row.name),
    roles: roleRows.rows,
    scopedTables: tableRows.rows,
    policies: policyRows.rows,
    constraints: constraintRows.rows,
    indexes: indexRows.rows,
    functions: functionRows.rows,
    grants: grantRows.rows,
  };
}
