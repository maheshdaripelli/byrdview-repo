import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runner } from "node-pg-migrate";
import type { ClientBase, Pool } from "pg";

/**
 * Unit 4 isolated migration discovery/order/checksum/catalog verifier. It applies the Founder-approved
 * additive M107 (db/migrations/unit3-additive) and then M201-M205 (db/migrations/unit4). Unit 2/3
 * runner bytes, manifests and directories are never read for write and never modified.
 */
export const unit4MigrationMode = "UNIT_4_LOCAL_SYNTHETIC_ONLY" as const;
const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

export const expectedUnit4PredecessorAdditiveNames = [
  "202610010107_unit3_u4_current_fact_read.sql",
] as const;
export const expectedUnit4MigrationNames = [
  "202610010201_unit4_action_intent_and_action_root.sql",
  "202610010202_unit4_lifecycle_and_recheck.sql",
  "202610010203_unit4_delivery_recovery.sql",
  "202610010204_unit4_receipt_result_and_reconciliation.sql",
  "202610010205_unit4_acl_ports_and_catalog_assertions.sql",
] as const;
export const expectedFrozenLockfileSha256 =
  "2a8c3dd8fd2c96156d41ad0a35248c44365f6c3d5ff6b293a9e0e0bfbabe15c5";
export const unit4DefinerRole = "fb_action_ledger_delivery_definer" as const;
export const unit4RuntimeRoles = [
  "fb_api_runtime",
  "fb_worker_runtime",
  "fb_provider_action_runtime",
  "fb_verification",
] as const;

/** Port name → sole runtime grantee, identity argument type and exact OUT columns. */
export const unit4PortCatalog = [
  {
    name: "accept_authorized_action_intent_v1",
    runtime: "fb_api_runtime",
    argType: "fb_u4_authorized_action_intent_v1",
    result:
      "TABLE(action_id uuid, action_reservation_id uuid, classification text, state text, duplicate_provenance_ref text)",
  },
  {
    name: "claim_local_dispatch_v1",
    runtime: "fb_worker_runtime",
    argType: "fb_u4_dispatch_claim_request_v1",
    result:
      "TABLE(action_id uuid, attempt_id uuid, claim_token uuid, lease_generation bigint, lease_expires_at timestamp with time zone, classification text)",
  },
  {
    name: "recheck_and_begin_simulated_attempt_v1",
    runtime: "fb_provider_action_runtime",
    argType: "fb_u4_execution_attempt_request_v1",
    result:
      "TABLE(action_id uuid, attempt_id uuid, recheck_id uuid, classification text, state text)",
  },
  {
    name: "record_simulator_result_v1",
    runtime: "fb_provider_action_runtime",
    argType: "fb_u4_simulator_result_v1",
    result:
      "TABLE(action_id uuid, receipt_id uuid, result_id uuid, classification text, state text)",
  },
  {
    name: "request_reconciliation_v1",
    runtime: "fb_verification",
    argType: "fb_u4_reconciliation_request_v1",
    result:
      "TABLE(action_id uuid, reconciliation_request_id uuid, classification text, state text)",
  },
  {
    name: "record_synthetic_verification_handoff_v1",
    runtime: "fb_verification",
    argType: "fb_u4_verification_handoff_v1",
    result:
      "TABLE(action_id uuid, handoff_id uuid, classification text, state text)",
  },
  {
    name: "release_expired_local_claim_v1",
    runtime: "fb_worker_runtime",
    argType: "fb_u4_claim_recovery_request_v1",
    result:
      "TABLE(action_id uuid, lease_generation bigint, classification text, state text)",
  },
] as const;

const insertOnlyTables = [
  "controlled_action",
  "action_intent_snapshot",
  "action_intent_subject",
  "action_bound_parameter",
  "action_outcome_plan_snapshot",
  "action_state_transition",
  "action_execution_recheck",
  "action_consumer_inbox",
  "action_delivery_attempt",
  "action_replay_reference",
  "action_execution_receipt",
  "action_execution_result",
  "action_reconciliation_request",
  "action_reconciliation_event",
  "action_verification_handoff",
] as const;
const mutableTables = [
  "action_state_current",
  "action_delivery_claim",
  "action_consumer_checkpoint",
] as const;
/** Read-only to the definer: migration vocabulary and the sealed server-side simulator fixture (Architecture §6 item 7). */
const readOnlyTables = [
  "action_state_catalog",
  "action_local_simulator_fixture",
  "action_local_simulator_fixture_revocation",
] as const;
export const unit4Tables = [
  ...insertOnlyTables,
  ...mutableTables,
  ...readOnlyTables,
] as const;
export const unit4Types = [
  "fb_u4_action_subject_v1",
  "fb_u4_bound_parameter_v1",
  "fb_u4_authorized_action_intent_v1",
  "fb_u4_dispatch_claim_request_v1",
  "fb_u4_execution_attempt_request_v1",
  "fb_u4_simulator_result_v1",
  "fb_u4_reconciliation_request_v1",
  "fb_u4_verification_handoff_v1",
  "fb_u4_claim_recovery_request_v1",
] as const;
const typeRuntimeGrants: Record<(typeof unit4Types)[number], string | null> = {
  fb_u4_action_subject_v1: "fb_api_runtime",
  fb_u4_bound_parameter_v1: "fb_api_runtime",
  fb_u4_authorized_action_intent_v1: "fb_api_runtime",
  fb_u4_dispatch_claim_request_v1: "fb_worker_runtime",
  fb_u4_execution_attempt_request_v1: "fb_provider_action_runtime",
  fb_u4_simulator_result_v1: "fb_provider_action_runtime",
  fb_u4_reconciliation_request_v1: "fb_verification",
  fb_u4_verification_handoff_v1: "fb_verification",
  fb_u4_claim_recovery_request_v1: "fb_worker_runtime",
};
const M107_SIGNATURE =
  "freebyrd_policy_action.read_current_u4_recheck_fact_v1(freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1)";

type ManifestEntry = Readonly<{ name: string; sha256: string }>;
export type Unit4MigrationManifest = Readonly<{
  schemaVersion: 1;
  algorithm: "SHA-256";
  stage: "U4_CONTROLLED_EXECUTION_V1";
  predecessorAdditive: readonly ManifestEntry[];
  migrations: readonly ManifestEntry[];
}>;

function failure(reason: string): never {
  throw new Error(`FB_UNIT4_MIGRATION_MANIFEST_MISMATCH:${reason}`);
}
const sha256File = async (path: string): Promise<string> =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");

function checkEntries(
  candidate: unknown,
  expected: readonly string[],
  label: string,
): ManifestEntry[] {
  if (!Array.isArray(candidate) || candidate.length !== expected.length)
    failure(`${label}_ENTRY_COUNT`);
  return (candidate as Array<{ name?: unknown; sha256?: unknown }>).map(
    (entry, index) => {
      if (typeof entry.name !== "string" || entry.name !== expected[index])
        failure(`${label}_NAME_${index + 1}`);
      if (
        typeof entry.sha256 !== "string" ||
        !/^[0-9a-f]{64}$/.test(entry.sha256)
      )
        failure(`${label}_CHECKSUM_FORMAT_${index + 1}`);
      return { name: entry.name, sha256: entry.sha256 };
    },
  );
}

async function assertExactDirectory(
  directory: string,
  expected: readonly string[],
  label: string,
) {
  const names = (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name)
    .sort();
  if (names.join("|") !== [...expected].sort().join("|"))
    failure(`${label}_DIRECTORY_CONTENT`);
}

/** Verifies the exact U4 manifest (M107 + M201-M205), directory contents, hashes and frozen lockfile before any DDL. */
export async function verifyUnit4MigrationManifest(
  basePath: string = root,
): Promise<Unit4MigrationManifest> {
  const candidate = JSON.parse(
    await readFile(
      resolve(basePath, "db/schema/unit4-migration-checksums.json"),
      "utf8",
    ),
  ) as {
    schemaVersion?: unknown;
    algorithm?: unknown;
    stage?: unknown;
    predecessorAdditive?: unknown;
    migrations?: unknown;
  };
  if (
    candidate.schemaVersion !== 1 ||
    candidate.algorithm !== "SHA-256" ||
    candidate.stage !== "U4_CONTROLLED_EXECUTION_V1"
  )
    failure("HEADER");
  const predecessorAdditive = checkEntries(
    candidate.predecessorAdditive,
    expectedUnit4PredecessorAdditiveNames,
    "M107",
  );
  const migrations = checkEntries(
    candidate.migrations,
    expectedUnit4MigrationNames,
    "U4",
  );
  await assertExactDirectory(
    resolve(basePath, "db/migrations/unit3-additive"),
    expectedUnit4PredecessorAdditiveNames,
    "M107",
  );
  await assertExactDirectory(
    resolve(basePath, "db/migrations/unit4"),
    expectedUnit4MigrationNames,
    "U4",
  );
  for (const entry of predecessorAdditive)
    if (
      (await sha256File(
        resolve(basePath, "db/migrations/unit3-additive", entry.name),
      )) !== entry.sha256
    )
      failure(`CHECKSUM_${entry.name}`);
  for (const entry of migrations)
    if (
      (await sha256File(
        resolve(basePath, "db/migrations/unit4", entry.name),
      )) !== entry.sha256
    )
      failure(`CHECKSUM_${entry.name}`);
  if (
    (await sha256File(resolve(basePath, "pnpm-lock.yaml"))) !==
    expectedFrozenLockfileSha256
  )
    failure("FROZEN_LOCKFILE");
  return {
    schemaVersion: 1,
    algorithm: "SHA-256",
    stage: "U4_CONTROLLED_EXECUTION_V1",
    predecessorAdditive,
    migrations,
  };
}

const runnerBase = {
  direction: "up" as const,
  migrationLoaderStrategies: [
    { extensions: [".sql"], loader: "legacySql" as const },
  ],
  migrationsSchema: "public",
  schema: "public",
  checkOrder: true,
  createSchema: false,
  createMigrationsSchema: false,
  singleTransaction: false,
  advisoryLockMode: "fail" as const,
  log: () => undefined,
};

/** Applies M107 then M201-M205 in a disposable local/test database after Unit 2/3 and the U4 role fixture. */
export async function applyUnit4Migrations(
  dbClient: ClientBase,
): Promise<void> {
  await verifyUnit4MigrationManifest();
  await runner({
    ...runnerBase,
    dbClient,
    dir: resolve(root, "db/migrations/unit3-additive"),
    migrationsTable: "freebyrd_unit3_additive_migrations",
  });
  await runner({
    ...runnerBase,
    dbClient,
    dir: resolve(root, "db/migrations/unit4"),
    migrationsTable: "freebyrd_unit4_migrations",
  });
}

export type Unit4CatalogVerification = Readonly<{
  appliedPredecessorAdditive: readonly string[];
  appliedMigrations: readonly string[];
  metadataIds: readonly string[];
  functions: readonly Record<string, unknown>[];
  executeMatrix: readonly Record<string, unknown>[];
  tablePrivileges: readonly Record<string, unknown>[];
  typeUsage: readonly Record<string, unknown>[];
  d1d2Surface: Record<string, unknown>;
}>;

/** Exact catalog assertion set for M107 and M201-M205 (Rev-5 §3.2.1 item 6). Throws on any drift. */
export async function verifyUnit4DatabaseCatalog(
  dbClient: ClientBase | Pool,
): Promise<Unit4CatalogVerification> {
  const fail = (reason: string): never => {
    throw new Error(`FB_UNIT4_CATALOG_MISMATCH:${reason}`);
  };
  const applied107 = (
    await dbClient.query(
      "SELECT name FROM public.freebyrd_unit3_additive_migrations ORDER BY id",
    )
  ).rows.map((row) => String(row.name));
  const applied = (
    await dbClient.query(
      "SELECT name FROM public.freebyrd_unit4_migrations ORDER BY id",
    )
  ).rows.map((row) => String(row.name));
  if (
    applied107.join("|") !==
      expectedUnit4PredecessorAdditiveNames
        .map((n) => n.replace(/\.sql$/, ""))
        .join("|") ||
    applied.join("|") !==
      expectedUnit4MigrationNames.map((n) => n.replace(/\.sql$/, "")).join("|")
  )
    fail("APPLIED_ORDER");
  const metadataIds = (
    await dbClient.query(
      "SELECT migration_id FROM freebyrd_control.unit4_migration_metadata ORDER BY migration_id",
    )
  ).rows.map((row) => String(row.migration_id));
  if (
    metadataIds.join("|") !==
    "202610010107|202610010201|202610010202|202610010203|202610010204|202610010205"
  )
    fail("METADATA");

  const role = await dbClient.query(
    "SELECT rolcanlogin,rolsuper,rolinherit,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=$1",
    [unit4DefinerRole],
  );
  if (
    role.rows.length !== 1 ||
    Object.values(role.rows[0]).some((value) => value !== false)
  )
    fail("DEFINER_ROLE_ATTRIBUTES");
  const memberships = await dbClient.query(
    "SELECT parent.rolname AS parent_role, member.rolname AS member_role, m.admin_option, m.inherit_option, m.set_option FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid JOIN pg_roles member ON member.oid=m.member WHERE parent.rolname=$1 OR member.rolname=$1",
    [unit4DefinerRole],
  );
  if (
    memberships.rows.length !== 1 ||
    memberships.rows[0].member_role !== "fb_migration" ||
    memberships.rows[0].admin_option ||
    memberships.rows[0].inherit_option ||
    !memberships.rows[0].set_option
  )
    fail("DEFINER_MEMBERSHIP");

  const schemaFacts = await dbClient.query(
    "SELECT n.nspname, pg_get_userbyid(n.nspowner) AS owner, has_schema_privilege($1,n.oid,'USAGE') AS definer_usage, has_schema_privilege($1,n.oid,'CREATE') AS definer_create FROM pg_namespace n WHERE n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' ORDER BY n.nspname",
    [unit4DefinerRole],
  );
  const usageAllowed = new Set([
    "freebyrd_action_ledger_delivery",
    "freebyrd_control",
    "freebyrd_evidence_audit",
    "freebyrd_policy_action",
  ]);
  for (const row of schemaFacts.rows) {
    if (row.owner !== "fb_migration") fail(`SCHEMA_OWNER:${row.nspname}`);
    if (row.definer_create) fail(`DEFINER_CREATE:${row.nspname}`);
    if (Boolean(row.definer_usage) !== usageAllowed.has(String(row.nspname)))
      fail(`DEFINER_USAGE:${row.nspname}`);
  }

  const functions = await dbClient.query(
    "SELECT p.proname, pg_get_userbyid(p.proowner) AS owner, p.prosecdef, p.proconfig, p.pronargs, p.pronargdefaults, pg_get_function_identity_arguments(p.oid) AS identity_arguments, pg_get_function_result(p.oid) AS result, has_function_privilege('public',p.oid,'EXECUTE') AS public_execute, (SELECT count(*)::int FROM pg_proc o WHERE o.pronamespace=p.pronamespace AND o.proname=p.proname) AS overloads FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='freebyrd_action_ledger_delivery' AND pg_get_userbyid(p.proowner)=$1 ORDER BY p.proname",
    [unit4DefinerRole],
  );
  if (functions.rows.length !== unit4PortCatalog.length) fail("FUNCTION_COUNT");
  for (const port of unit4PortCatalog) {
    const row = functions.rows.find(
      (candidate) => candidate.proname === port.name,
    );
    if (
      !row ||
      !row.prosecdef ||
      row.pronargs !== 1 ||
      row.pronargdefaults !== 0 ||
      row.overloads !== 1 ||
      row.public_execute ||
      JSON.stringify(row.proconfig) !==
        JSON.stringify([
          "search_path=pg_catalog, freebyrd_action_ledger_delivery, pg_temp",
        ]) ||
      !String(row.identity_arguments).endsWith(port.argType) ||
      row.result !== port.result
    )
      fail(`FUNCTION_CONTRACT:${port.name}`);
  }

  const allRoles = (
    await dbClient.query(
      "SELECT rolname FROM pg_roles WHERE rolname LIKE 'fb\\_%' ESCAPE '\\' AND rolname NOT IN ('fb_migration',$1) ORDER BY rolname",
      [unit4DefinerRole],
    )
  ).rows.map((row) => String(row.rolname));
  const executeMatrix: Record<string, unknown>[] = [];
  for (const port of unit4PortCatalog)
    for (const roleName of allRoles) {
      const granted = (
        await dbClient.query(
          `SELECT has_function_privilege($1,'freebyrd_action_ledger_delivery.${port.name}(freebyrd_action_ledger_delivery.${port.argType})','EXECUTE') AS granted`,
          [roleName],
        )
      ).rows[0].granted as boolean;
      executeMatrix.push({ port: port.name, role: roleName, granted });
      if (granted !== (roleName === port.runtime))
        fail(`EXECUTE_MATRIX:${port.name}:${roleName}`);
    }

  const m107 = await dbClient.query(
    `SELECT pg_get_userbyid(p.proowner) AS owner, p.prosecdef, p.proconfig, p.pronargdefaults, has_function_privilege('public',p.oid,'EXECUTE') AS public_execute FROM pg_proc p WHERE p.oid=$1::regprocedure`,
    [M107_SIGNATURE],
  );
  if (
    m107.rows.length !== 1 ||
    m107.rows[0].owner !== "fb_policy_action_definer" ||
    !m107.rows[0].prosecdef ||
    m107.rows[0].public_execute ||
    m107.rows[0].pronargdefaults !== 0 ||
    JSON.stringify(m107.rows[0].proconfig) !==
      JSON.stringify([
        "search_path=pg_catalog, freebyrd_policy_action, freebyrd_configuration_authority, freebyrd_platform_control, freebyrd_canonical_lifecycle, freebyrd_control, pg_temp",
      ])
  )
    fail("M107_FUNCTION_CONTRACT");
  for (const roleName of allRoles) {
    const granted = (
      await dbClient.query(
        "SELECT has_function_privilege($1,$2,'EXECUTE') AS granted",
        [roleName, M107_SIGNATURE],
      )
    ).rows[0].granted as boolean;
    if (granted !== (roleName === "fb_policy_action_definer"))
      fail(`M107_EXECUTE:${roleName}`);
  }

  const d1d2 = (
    await dbClient.query(
      `SELECT
        has_function_privilege($1,'freebyrd_control.require_uuid_setting(text)','EXECUTE') AS require_uuid_setting,
        has_function_privilege($1,'freebyrd_control.optional_location_id()','EXECUTE') AS optional_location_id,
        has_function_privilege($1,'freebyrd_control.assert_scope_context(text)','EXECUTE') AS assert_scope_context,
        has_function_privilege($1,'freebyrd_control.visible_location_for_context(uuid,uuid)','EXECUTE') AS visible_location_for_context,
        has_function_privilege($1,'freebyrd_control.assert_visible_location(uuid,uuid)','EXECUTE') AS assert_visible_location,
        has_function_privilege($1,'freebyrd_control.assert_visible_principal(uuid,uuid)','EXECUTE') AS assert_visible_principal,
        has_function_privilege($1,'freebyrd_evidence_audit.append_audit_event(uuid,uuid,uuid,uuid,text,text,uuid,text,text,uuid,uuid,text,text)','EXECUTE') AS append_audit_event,
        has_function_privilege($1,'freebyrd_evidence_audit.verify_audit_chain(uuid)','EXECUTE') AS verify_audit_chain,
        has_function_privilege($1,'freebyrd_action_ledger_delivery.reserve_synthetic_action(uuid,uuid,text,uuid,text,uuid,text,text,text,uuid,uuid,uuid,text,text)','EXECUTE') AS reserve_synthetic_action,
        has_function_privilege($1,'${M107_SIGNATURE}','EXECUTE') AS m107_read,
        has_function_privilege($1,'freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(uuid,uuid,uuid)','EXECUTE') AS u3_scope_port,
        has_function_privilege($1,'freebyrd_platform_control.read_current_platform_restriction_v1()','EXECUTE') AS u3_platform_port,
        has_function_privilege($1,'freebyrd_policy_action.persist_policy_decision_with_audit_v1(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,uuid,uuid,text,text,text,boolean,text)','EXECUTE') AS u3_policy_port`,
      [unit4DefinerRole],
    )
  ).rows[0] as Record<string, unknown>;
  const expectedD1D2: Record<string, boolean> = {
    require_uuid_setting: true,
    optional_location_id: true,
    assert_scope_context: true,
    visible_location_for_context: false,
    assert_visible_location: false,
    assert_visible_principal: false,
    append_audit_event: true,
    verify_audit_chain: false,
    reserve_synthetic_action: true,
    m107_read: true,
    u3_scope_port: false,
    u3_platform_port: false,
    u3_policy_port: false,
  };
  for (const [key, expected] of Object.entries(expectedD1D2))
    if (d1d2[key] !== expected) fail(`D1_D2_SURFACE:${key}`);
  const grantOption = await dbClient.query(
    "SELECT count(*)::int AS n FROM (SELECT 1 FROM information_schema.role_table_grants WHERE grantee=$1 AND is_grantable='YES' UNION ALL SELECT 1 FROM information_schema.role_routine_grants WHERE grantee=$1 AND is_grantable='YES' AND grantor<>$1 UNION ALL SELECT 1 FROM information_schema.role_usage_grants WHERE grantee=$1 AND is_grantable='YES') g",
    [unit4DefinerRole],
  );
  if (grantOption.rows[0].n !== 0) fail("DEFINER_GRANT_OPTION");

  const tablePrivileges = await dbClient.query(
    "SELECT n.nspname AS schema_name, c.relname, pg_get_userbyid(c.relowner) AS owner, c.relrowsecurity, c.relforcerowsecurity, has_table_privilege($1,c.oid,'SELECT') AS d_select, has_table_privilege($1,c.oid,'INSERT') AS d_insert, has_table_privilege($1,c.oid,'UPDATE') AS d_update, has_table_privilege($1,c.oid,'DELETE') AS d_delete, has_table_privilege($1,c.oid,'TRUNCATE') AS d_truncate, has_table_privilege($1,c.oid,'REFERENCES') AS d_references, has_table_privilege($1,c.oid,'TRIGGER') AS d_trigger, has_table_privilege('public',c.oid,'SELECT') AS public_select FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p','S','v','m') AND n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' ORDER BY n.nspname, c.relname",
    [unit4DefinerRole],
  );
  for (const row of tablePrivileges.rows) {
    const isU4 =
      row.schema_name === "freebyrd_action_ledger_delivery" &&
      (unit4Tables as readonly string[]).includes(String(row.relname));
    if (row.public_select) fail(`PUBLIC_SELECT:${row.relname}`);
    if (row.d_delete || row.d_truncate || row.d_references || row.d_trigger)
      fail(`DEFINER_DDL_OR_DELETE:${row.relname}`);
    if (!isU4) {
      if (row.d_select || row.d_insert || row.d_update)
        fail(`DEFINER_PREDECESSOR_TABLE:${row.schema_name}.${row.relname}`);
      continue;
    }
    if (
      row.owner !== "fb_migration" ||
      !row.relrowsecurity ||
      !row.relforcerowsecurity
    )
      fail(`U4_TABLE_OWNER_OR_RLS:${row.relname}`);
    const name = String(row.relname);
    const expectInsert = !(readOnlyTables as readonly string[]).includes(name);
    const expectUpdate = (mutableTables as readonly string[]).includes(name);
    if (
      !row.d_select ||
      row.d_insert !== expectInsert ||
      row.d_update !== expectUpdate
    )
      fail(`U4_DEFINER_TABLE_PRIVILEGE:${name}`);
  }
  for (const roleName of allRoles) {
    const runtimeTable = await dbClient.query(
      "SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='freebyrd_action_ledger_delivery' AND c.relname = ANY($2::text[]) AND (has_table_privilege($1,c.oid,'SELECT') OR has_table_privilege($1,c.oid,'INSERT') OR has_table_privilege($1,c.oid,'UPDATE') OR has_table_privilege($1,c.oid,'DELETE') OR has_table_privilege($1,c.oid,'TRUNCATE'))",
      [roleName, [...unit4Tables]],
    );
    if (runtimeTable.rows[0].n !== 0)
      fail(`RUNTIME_U4_TABLE_PRIVILEGE:${roleName}`);
  }
  // Architecture §6 item 9: only system-generated constraint triggers (FK RI, or the frozen Unit 3 deferrable
  // unique) may exist on freebyrd relations; every one is bound to a declared constraint. No user-defined trigger.
  const triggers = await dbClient.query(
    "SELECT n.nspname, c.relname, t.tgisinternal, con.contype, con.conname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_constraint con ON con.oid=t.tgconstraint WHERE n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\'",
  );
  for (const row of triggers.rows)
    if (!row.tgisinternal || !row.contype)
      fail(`TRIGGER_NOT_CONSTRAINT_INTERNAL:${row.nspname}.${row.relname}`);
  const sequences = await dbClient.query(
    "SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='freebyrd_action_ledger_delivery' AND c.relkind='S'",
  );
  if (sequences.rows[0].n !== 0) fail("U4_SEQUENCE_PRESENT");

  const typeUsage: Record<string, unknown>[] = [];
  for (const typeName of unit4Types) {
    const qualified = `freebyrd_action_ledger_delivery.${typeName}`;
    const publicUsage = (
      await dbClient.query(
        "SELECT has_type_privilege('public',$1::regtype,'USAGE') AS granted",
        [qualified],
      )
    ).rows[0].granted;
    if (publicUsage) fail(`TYPE_PUBLIC_USAGE:${typeName}`);
    for (const roleName of allRoles) {
      const granted = (
        await dbClient.query(
          "SELECT has_type_privilege($1,$2::regtype,'USAGE') AS granted",
          [roleName, qualified],
        )
      ).rows[0].granted as boolean;
      typeUsage.push({ type: typeName, role: roleName, granted });
      if (granted !== (roleName === typeRuntimeGrants[typeName]))
        fail(`TYPE_USAGE:${typeName}:${roleName}`);
    }
  }
  return {
    appliedPredecessorAdditive: applied107,
    appliedMigrations: applied,
    metadataIds,
    functions: functions.rows,
    executeMatrix,
    tablePrivileges: tablePrivileges.rows,
    typeUsage,
    d1d2Surface: d1d2,
  };
}

/** Normalized metadata-only catalog export queries (no table data) for pre/post G4 evidence. */
export const unit4CatalogExportQueries = {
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
  migration_metadata:
    "SELECT 'unit4' AS register, migration_id, module_owner, validation_ref FROM freebyrd_control.unit4_migration_metadata WHERE to_regclass('freebyrd_control.unit4_migration_metadata') IS NOT NULL ORDER BY migration_id",
} as const;

/** Runs every export query; the unit4 metadata query is skipped before M201 exists. */
export async function exportUnit4Catalog(
  dbClient: ClientBase | Pool,
): Promise<Record<string, readonly Record<string, unknown>[]>> {
  const exported: Record<string, readonly Record<string, unknown>[]> = {};
  const metadataExists = (
    await dbClient.query(
      "SELECT to_regclass('freebyrd_control.unit4_migration_metadata') IS NOT NULL AS present",
    )
  ).rows[0].present as boolean;
  for (const [name, sql] of Object.entries(unit4CatalogExportQueries)) {
    if (name === "migration_metadata" && !metadataExists) {
      exported[name] = [];
      continue;
    }
    exported[name] = (await dbClient.query(sql)).rows;
  }
  return exported;
}
