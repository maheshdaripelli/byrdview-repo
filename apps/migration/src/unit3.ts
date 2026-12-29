import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve, basename, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { runner } from "node-pg-migrate";
import { getMigrationFilePaths } from "node-pg-migrate/migration";
import type { ClientBase, Pool } from "pg";

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

/** S1 proof marker retained after the approved no-DDL runner-isolation gate. */
export const unit3RunnerIsolationMode =
  "U3_G03_DISCOVERY_ONLY_NO_DATABASE_NO_DDL" as const;

export const expectedUnit2RootMigrationNames = [
  "202609300001_unit2_roles_and_schemas.sql",
  "202609300002_unit2_scope_and_rls.sql",
  "202609300003_unit2_append_only_audit.sql",
  "202609300004_unit2_reservation_outbox.sql",
] as const;

/** Founder-approved S3 expansion retains frozen 101–103 then adds 104, 105, 106. */
export const expectedUnit3MigrationNames = [
  "202609300101_unit3_roles_schemas_and_migration_metadata.sql",
  "202609300102_unit3_configuration_authority_tables.sql",
  "202609300103_unit3_platform_control_and_pre_scope_diagnostic.sql",
  "202609300104_unit3_configuration_authority_functions.sql",
  "202609300105_unit3_policy_action_decision.sql",
  "202609300106_unit3_platform_restriction_mutators.sql",
] as const;

type MigrationManifestEntry = Readonly<{ name: string; sha256: string }>;
export type Unit3MigrationManifest = Readonly<{
  schemaVersion: 1;
  algorithm: "SHA-256";
  stage: "S3_FUNCTIONS_AND_PLATFORM_MUTATORS";
  migrations: readonly MigrationManifestEntry[];
}>;

export type Unit3DatabaseVerification = Readonly<{
  migrationCount: number;
  metadataCount: number;
  metadataTable: readonly Record<string, unknown>[];
  schemas: readonly Record<string, unknown>[];
  roles: readonly Record<string, unknown>[];
  tables: readonly Record<string, unknown>[];
  policies: readonly Record<string, unknown>[];
  constraints: readonly Record<string, unknown>[];
  indexes: readonly Record<string, unknown>[];
  functions: readonly Record<string, unknown>[];
  aclRows: readonly Record<string, unknown>[];
  parameterAcls: readonly Record<string, unknown>[];
  unit2AclRows: readonly Record<string, unknown>[];
  platformFunctionAclRows: readonly Record<string, unknown>[];
  unit2AclCatalog: readonly Record<string, unknown>[];
  schemaAclRows: readonly Record<string, unknown>[];
}>;

function failure(reason: string): never {
  throw new Error(`FB_UNIT3_MIGRATION_MANIFEST_MISMATCH:${reason}`);
}

/** Package-loader-only helper retained as the approved U3-G03 control. */
export async function discoverImmediateSqlMigrationNames(
  directory: string,
): Promise<readonly string[]> {
  const paths = await getMigrationFilePaths(directory, { useGlob: false });
  return paths
    .filter((path) => extname(path) === ".sql")
    .map((path) => basename(path));
}

/** Proves Unit 2 root discovery remains root-only; never calls a runner. */
export async function verifyUnit2RootOnlyMigrationDiscovery(
  basePath: string = root,
): Promise<readonly string[]> {
  const names = await discoverImmediateSqlMigrationNames(
    resolve(basePath, "db/migrations"),
  );
  if (names.join("|") !== expectedUnit2RootMigrationNames.join("|"))
    throw new Error("FB_U3_G03_UNIT2_ROOT_DISCOVERY_MISMATCH");
  return names;
}

/** Verifies the S2-only ordered Unit 3 manifest before any Unit 3 DDL. */
export async function verifyUnit3MigrationManifest(
  basePath: string = root,
): Promise<Unit3MigrationManifest> {
  const candidate = JSON.parse(
    await readFile(
      resolve(basePath, "db/schema/unit3-migration-checksums.json"),
      "utf8",
    ),
  ) as {
    schemaVersion?: unknown;
    algorithm?: unknown;
    stage?: unknown;
    migrations?: Array<{ name?: unknown; sha256?: unknown }>;
  };
  if (
    candidate.schemaVersion !== 1 ||
    candidate.algorithm !== "SHA-256" ||
    candidate.stage !== "S3_FUNCTIONS_AND_PLATFORM_MUTATORS"
  )
    failure("HEADER");
  if (
    !Array.isArray(candidate.migrations) ||
    candidate.migrations.length !== expectedUnit3MigrationNames.length
  )
    failure("ENTRY_COUNT");
  const migrations = candidate.migrations.map((entry, index) => {
    if (
      typeof entry.name !== "string" ||
      entry.name !== expectedUnit3MigrationNames[index]
    )
      failure(`NAME_${index + 1}`);
    if (
      typeof entry.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(entry.sha256)
    )
      failure(`CHECKSUM_FORMAT_${index + 1}`);
    return { name: entry.name, sha256: entry.sha256 };
  });
  for (const entry of migrations) {
    const actual = createHash("sha256")
      .update(
        await readFile(resolve(basePath, "db/migrations/unit3", entry.name)),
      )
      .digest("hex");
    if (actual !== entry.sha256) failure(`CHECKSUM_${entry.name}`);
  }
  return {
    schemaVersion: 1,
    algorithm: "SHA-256",
    stage: "S3_FUNCTIONS_AND_PLATFORM_MUTATORS",
    migrations,
  };
}

/** Applies the complete ordered S3 local/synthetic migration set in a disposable database. */
export async function applyUnit3Migrations(
  dbClient: ClientBase,
): Promise<void> {
  await verifyUnit3MigrationManifest();
  await runner({
    dbClient,
    direction: "up",
    dir: resolve(root, "db/migrations/unit3"),
    migrationLoaderStrategies: [{ extensions: [".sql"], loader: "legacySql" }],
    migrationsTable: "freebyrd_unit3_migrations",
    migrationsSchema: "public",
    schema: "public",
    checkOrder: true,
    createSchema: false,
    createMigrationsSchema: false,
    singleTransaction: false,
    advisoryLockMode: "fail",
    verbose: process.env.FREEBYRD_UNIT3_MIGRATION_DIAGNOSTICS === "1",
    log: (message) => {
      if (process.env.FREEBYRD_UNIT3_MIGRATION_DIAGNOSTICS === "1")
        process.stdout.write(`U3_MIGRATION_DIAGNOSTIC=${message}\n`);
    },
  });
}

/** Catalog exporter and drift assertion for the complete S2 foundation set. */
export async function verifyUnit3DatabaseFoundations(
  dbClient: ClientBase | Pool,
): Promise<Unit3DatabaseVerification> {
  const migrationRows = await dbClient.query(
    "SELECT name FROM public.freebyrd_unit3_migrations ORDER BY id",
  );
  const expectedApplied = expectedUnit3MigrationNames.map((name) =>
    name.replace(/\.sql$/, ""),
  );
  if (
    migrationRows.rows.map((row) => row.name).join("|") !==
    expectedApplied.join("|")
  )
    failure("APPLIED_ORDER");

  const metadataRows = await dbClient.query(
    "SELECT migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner FROM freebyrd_control.unit3_migration_metadata ORDER BY migration_id",
  );
  if (metadataRows.rows.length !== 6) failure("METADATA_COUNT");
  const metadataTable = await dbClient.query(
    "SELECT pg_get_userbyid(c.relowner) AS owner,c.relrowsecurity,c.relforcerowsecurity,has_table_privilege('fb_migration',c.oid,'INSERT') AS migration_insert,has_table_privilege('fb_configuration_authority_definer',c.oid,'INSERT') AS configuration_definer_insert FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='freebyrd_control' AND c.relname='unit3_migration_metadata'",
  );
  if (
    metadataTable.rows.length !== 1 ||
    metadataTable.rows[0].owner !== "fb_migration" ||
    !metadataTable.rows[0].relrowsecurity ||
    !metadataTable.rows[0].relforcerowsecurity ||
    !metadataTable.rows[0].migration_insert ||
    metadataTable.rows[0].configuration_definer_insert
  )
    failure("MIGRATION_METADATA_SECURITY");

  const schemas = await dbClient.query(
    "SELECT nspname,pg_get_userbyid(nspowner) AS owner FROM pg_namespace WHERE nspname = ANY($1::text[]) ORDER BY nspname",
    [
      [
        "freebyrd_canonical_lifecycle",
        "freebyrd_configuration_authority",
        "freebyrd_platform_control",
        "freebyrd_pre_scope_diagnostic",
        "freebyrd_policy_action",
      ],
    ],
  );
  if (schemas.rows.length !== 5) failure("SCHEMA_COUNT");
  if (schemas.rows.some((row) => row.owner !== "fb_migration"))
    failure("SCHEMA_OWNER");
  const schemaAclRows = await dbClient.query(
    "SELECT n.nspname,grantee.rolname AS grantee,a.privilege_type,a.is_grantable FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a JOIN pg_roles grantee ON grantee.oid=a.grantee WHERE n.nspname=ANY($1::text[]) AND grantee.rolname=ANY($2::text[]) ORDER BY n.nspname,grantee.rolname,a.privilege_type",
    [
      [
        "freebyrd_canonical_lifecycle",
        "freebyrd_configuration_authority",
        "freebyrd_platform_control",
      ],
      [
        "fb_api_runtime",
        "fb_configuration_authority_definer",
        "fb_canonical_lifecycle_definer",
        "fb_platform_control_definer",
        "fb_platform_control_runtime",
        "fb_policy_action_definer",
        "fb_pre_scope_diagnostic_runtime",
        "fb_pre_scope_retention_runtime",
        "fb_worker_runtime",
      ],
    ],
  );
  const expectedSchemaAcl = [
    "freebyrd_canonical_lifecycle|fb_canonical_lifecycle_definer|CREATE|false",
    "freebyrd_canonical_lifecycle|fb_canonical_lifecycle_definer|USAGE|false",
    "freebyrd_canonical_lifecycle|fb_configuration_authority_definer|USAGE|false",
    "freebyrd_canonical_lifecycle|fb_platform_control_definer|USAGE|false",
    "freebyrd_canonical_lifecycle|fb_policy_action_definer|USAGE|false",
    "freebyrd_configuration_authority|fb_api_runtime|USAGE|false",
    "freebyrd_configuration_authority|fb_configuration_authority_definer|CREATE|false",
    "freebyrd_configuration_authority|fb_configuration_authority_definer|USAGE|false",
    "freebyrd_configuration_authority|fb_platform_control_definer|USAGE|false",
    "freebyrd_configuration_authority|fb_policy_action_definer|USAGE|false",
    "freebyrd_platform_control|fb_api_runtime|USAGE|false",
    "freebyrd_platform_control|fb_configuration_authority_definer|USAGE|false",
    "freebyrd_platform_control|fb_platform_control_definer|CREATE|false",
    "freebyrd_platform_control|fb_platform_control_definer|USAGE|false",
    "freebyrd_platform_control|fb_platform_control_runtime|USAGE|false",
    "freebyrd_platform_control|fb_policy_action_definer|USAGE|false",
  ];
  const actualSchemaAcl = schemaAclRows.rows.map(
    (row) =>
      `${row.nspname}|${row.grantee}|${row.privilege_type}|${row.is_grantable}`,
  );
  if (process.env.FREEBYRD_UNIT3_MIGRATION_DIAGNOSTICS === "1") {
    process.stdout.write(
      `U3_SCHEMA_ACL_EXPECTED=${JSON.stringify(expectedSchemaAcl)}\n`,
    );
    process.stdout.write(
      `U3_SCHEMA_ACL_ACTUAL=${JSON.stringify(actualSchemaAcl)}\n`,
    );
  }
  if (actualSchemaAcl.join("|") !== expectedSchemaAcl.join("|"))
    failure("UNIT3_SCHEMA_USAGE_ALLOWLIST");
  const requiredSchemaAndFunctionMatrix = await dbClient.query(
    "SELECT has_schema_privilege('fb_configuration_authority_definer','freebyrd_canonical_lifecycle','USAGE') AS configuration_lifecycle_usage,has_schema_privilege('fb_configuration_authority_definer','freebyrd_platform_control','USAGE') AS configuration_platform_usage,has_schema_privilege('fb_policy_action_definer','freebyrd_canonical_lifecycle','USAGE') AS policy_lifecycle_usage,has_schema_privilege('fb_policy_action_definer','freebyrd_configuration_authority','USAGE') AS policy_configuration_usage,has_schema_privilege('fb_policy_action_definer','freebyrd_platform_control','USAGE') AS policy_platform_usage,has_schema_privilege('fb_api_runtime','freebyrd_canonical_lifecycle','USAGE') AS api_lifecycle_usage,has_schema_privilege('public','freebyrd_canonical_lifecycle','USAGE') AS public_lifecycle_usage,has_function_privilege('fb_configuration_authority_definer','freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(uuid,uuid,uuid)','EXECUTE') AS configuration_lifecycle_execute,has_function_privilege('fb_configuration_authority_definer','freebyrd_platform_control.read_current_platform_restriction_v1()','EXECUTE') AS configuration_platform_read_execute,has_function_privilege('fb_configuration_authority_definer','freebyrd_canonical_lifecycle.assert_active_platform_root_v1()','EXECUTE') AS configuration_root_execute,has_function_privilege('fb_policy_action_definer','freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(uuid,uuid,uuid)','EXECUTE') AS policy_lifecycle_execute,has_function_privilege('fb_policy_action_definer','freebyrd_configuration_authority.assert_active_assignment_v1(uuid,uuid,uuid,text)','EXECUTE') AS policy_assignment_execute,has_function_privilege('fb_policy_action_definer','freebyrd_platform_control.read_current_platform_restriction_v1()','EXECUTE') AS policy_platform_read_execute",
  );
  if (
    requiredSchemaAndFunctionMatrix.rows.length !== 1 ||
    !requiredSchemaAndFunctionMatrix.rows[0].configuration_lifecycle_usage ||
    !requiredSchemaAndFunctionMatrix.rows[0].configuration_platform_usage ||
    !requiredSchemaAndFunctionMatrix.rows[0].policy_lifecycle_usage ||
    !requiredSchemaAndFunctionMatrix.rows[0].policy_configuration_usage ||
    !requiredSchemaAndFunctionMatrix.rows[0].policy_platform_usage ||
    requiredSchemaAndFunctionMatrix.rows[0].api_lifecycle_usage ||
    requiredSchemaAndFunctionMatrix.rows[0].public_lifecycle_usage ||
    !requiredSchemaAndFunctionMatrix.rows[0].configuration_lifecycle_execute ||
    !requiredSchemaAndFunctionMatrix.rows[0]
      .configuration_platform_read_execute ||
    requiredSchemaAndFunctionMatrix.rows[0].configuration_root_execute ||
    !requiredSchemaAndFunctionMatrix.rows[0].policy_lifecycle_execute ||
    !requiredSchemaAndFunctionMatrix.rows[0].policy_assignment_execute ||
    !requiredSchemaAndFunctionMatrix.rows[0].policy_platform_read_execute
  )
    failure("CONFIGURATION_READ_PORT_ACL");

  const expectedRoles = [
    "fb_platform_control_runtime",
    "fb_pre_scope_diagnostic_runtime",
    "fb_pre_scope_retention_runtime",
    "fb_configuration_authority_definer",
    "fb_canonical_lifecycle_definer",
    "fb_platform_control_definer",
    "fb_policy_action_definer",
    "fb_pre_scope_diagnostic_definer",
  ];
  const roles = await dbClient.query(
    "SELECT rolname,rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=ANY($1::text[]) ORDER BY rolname",
    [expectedRoles],
  );
  if (
    roles.rows.length !== expectedRoles.length ||
    roles.rows.some(
      (row) =>
        row.rolcanlogin ||
        row.rolsuper ||
        row.rolcreatedb ||
        row.rolcreaterole ||
        row.rolreplication ||
        row.rolbypassrls,
    )
  )
    failure("ROLE_CONTRACT");

  const tables = await dbClient.query(
    "SELECT n.nspname AS schema_name,c.relname AS table_name,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) AS owner FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE (n.nspname,c.relname) IN (VALUES ('freebyrd_configuration_authority','authority_assignment'),('freebyrd_configuration_authority','authority_assignment_event'),('freebyrd_configuration_authority','configuration_revision'),('freebyrd_configuration_authority','configuration_state_event'),('freebyrd_platform_control','platform_restriction_revision'),('freebyrd_platform_control','platform_restriction_event'),('freebyrd_pre_scope_diagnostic','pre_scope_diagnostic'),('freebyrd_policy_action','policy_decision')) ORDER BY n.nspname,c.relname",
  );
  if (
    tables.rows.length !== 8 ||
    tables.rows.some((row) => !row.relrowsecurity || !row.relforcerowsecurity)
  )
    failure("TABLE_RLS");

  const policies = await dbClient.query(
    "SELECT schemaname,tablename,policyname,cmd,qual,with_check FROM pg_policies WHERE schemaname = ANY($1::text[]) ORDER BY schemaname,tablename,policyname",
    [
      [
        "freebyrd_configuration_authority",
        "freebyrd_platform_control",
        "freebyrd_pre_scope_diagnostic",
        "freebyrd_policy_action",
      ],
    ],
  );
  const constraints = await dbClient.query(
    "SELECT n.nspname AS schema_name,c.relname AS table_name,con.conname,pg_get_constraintdef(con.oid) AS definition FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname = ANY($1::text[]) ORDER BY n.nspname,c.relname,con.conname",
    [
      [
        "freebyrd_configuration_authority",
        "freebyrd_platform_control",
        "freebyrd_pre_scope_diagnostic",
      ],
    ],
  );
  const constraintText = constraints.rows
    .map((row) => `${row.conname}:${row.definition}`)
    .join("|");
  for (const token of [
    "unit3_scope_shape",
    "authority_assignment_tenant_assignment_principal_unique",
    "configuration_state_event_revision_scope_fk",
    "platform_restriction_revision_tenant_fk",
    "pre_scope_diagnostic_expiry_ck",
  ])
    if (!constraintText.includes(token)) failure(`CONSTRAINT_${token}`);

  const indexes = await dbClient.query(
    "SELECT schemaname,tablename,indexname,indexdef FROM pg_indexes WHERE schemaname = ANY($1::text[]) ORDER BY schemaname,tablename,indexname",
    [
      [
        "freebyrd_configuration_authority",
        "freebyrd_platform_control",
        "freebyrd_pre_scope_diagnostic",
      ],
    ],
  );
  const functions = await dbClient.query(
    "SELECT n.nspname AS schema_name,p.proname,pg_get_function_identity_arguments(p.oid) AS function_arguments,p.prosecdef,p.proconfig,has_function_privilege('public',p.oid,'EXECUTE') AS public_execute,has_function_privilege('fb_api_runtime',p.oid,'EXECUTE') AS api_runtime_execute,has_function_privilege('fb_platform_control_runtime',p.oid,'EXECUTE') AS platform_runtime_execute,p.pronargdefaults,p.pronargs,p.proargnames,pg_get_userbyid(p.proowner) AS owner,pg_get_function_result(p.oid) AS result,pg_get_functiondef(p.oid) AS definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname = ANY($1::text[]) ORDER BY n.nspname,p.proname",
    [
      [
        "freebyrd_configuration_authority",
        "freebyrd_canonical_lifecycle",
        "freebyrd_platform_control",
        "freebyrd_pre_scope_diagnostic",
        "freebyrd_policy_action",
      ],
    ],
  );
  if (
    functions.rows.some((row) => row.prosecdef && row.public_execute) ||
    !functions.rows.some(
      (row) =>
        row.proname === "assert_active_platform_root_v1" &&
        Array.isArray(row.proconfig) &&
        row.proconfig.includes(
          "app.tenant_id=3d8ac166-396d-461b-96f2-91624368f0e6",
        ),
    )
  )
    failure("FUNCTION_SECURITY");

  const platformMutators = functions.rows.filter(
    (row) =>
      row.schema_name === "freebyrd_platform_control" &&
      [
        "publish_platform_restriction_v1",
        "release_platform_restriction_v1",
      ].includes(row.proname),
  );
  const lifecycleScope = functions.rows.find(
    (row) => row.proname === "assert_active_canonical_scope_v1",
  );
  const trustedPurge = functions.rows.find(
    (row) => row.proname === "purge_expired_pre_scope_diagnostics_v1",
  );
  const platformRead = functions.rows.find(
    (row) => row.proname === "read_current_platform_restriction_v1",
  );
  if (
    platformMutators.length !== 2 ||
    platformMutators.some((row) => !row.prosecdef || row.public_execute) ||
    !lifecycleScope?.definition.includes(
      "p_location_id IS DISTINCT FROM freebyrd_control.optional_location_id()",
    ) ||
    trustedPurge?.function_arguments !== "" ||
    !trustedPurge.definition.includes("expires_at <= clock_timestamp()") ||
    !platformRead?.definition.includes(
      "array_agg(event_sequence ORDER BY event_sequence)",
    ) ||
    !platformRead.definition.includes("v_event_count=3") ||
    !platformRead.definition.includes(
      "v_event.actor_principal_id IS DISTINCT FROM v_request_actor_principal",
    ) ||
    !platformRead.definition.includes(
      "v_event.secondary_confirmation_hash IS NULL",
    ) ||
    !platformRead.definition.includes(
      "WHEN serialization_failure OR deadlock_detected OR lock_not_available OR query_canceled THEN",
    ) ||
    !platformRead.definition.includes(
      "Root/data read failures are a typed restrictive port result",
    )
  )
    failure("S2_FUNCTION_SCOPE_TRUSTED_CLOCK_PLATFORM_CHAIN_OR_ROOT_FAILURE");
  const platformFunctionAclRows = await dbClient.query(
    "SELECT p.proname,pg_get_function_identity_arguments(p.oid) AS function_arguments,has_function_privilege('fb_platform_control_runtime',p.oid,'EXECUTE') AS platform_runtime_execute FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='freebyrd_platform_control' ORDER BY p.proname",
  );
  const platformRuntimeMutators = platformFunctionAclRows.rows
    .filter((row) => row.platform_runtime_execute)
    .map((row) => row.proname)
    .sort();
  if (
    platformRuntimeMutators.join("|") !==
    "publish_platform_restriction_v1|release_platform_restriction_v1"
  )
    failure("PLATFORM_RUNTIME_MUTATOR_EXECUTE_ALLOWLIST");
  const exactExternalFunctions = [
    [
      "freebyrd_configuration_authority",
      "create_configuration_draft_v1",
      17,
      "fb_configuration_authority_definer",
      true,
      false,
      true,
      false,
    ],
    [
      "freebyrd_configuration_authority",
      "append_configuration_drafter_assignment_v1",
      15,
      "fb_configuration_authority_definer",
      true,
      false,
      true,
      false,
    ],
    [
      "freebyrd_configuration_authority",
      "revoke_configuration_drafter_assignment_v1",
      11,
      "fb_configuration_authority_definer",
      true,
      false,
      true,
      false,
    ],
    [
      "freebyrd_configuration_authority",
      "transition_configuration_state_v1",
      16,
      "fb_configuration_authority_definer",
      true,
      false,
      true,
      false,
    ],
    [
      "freebyrd_policy_action",
      "persist_policy_decision_with_audit_v1",
      17,
      "fb_policy_action_definer",
      true,
      false,
      true,
      false,
    ],
    [
      "freebyrd_platform_control",
      "publish_platform_restriction_v1",
      15,
      "fb_platform_control_definer",
      true,
      false,
      false,
      true,
    ],
    [
      "freebyrd_platform_control",
      "release_platform_restriction_v1",
      12,
      "fb_platform_control_definer",
      true,
      false,
      false,
      true,
    ],
  ] as const;
  const expectedExternalFunctionArgumentNames = new Map<string, string>([
    [
      "freebyrd_configuration_authority|create_configuration_draft_v1",
      JSON.stringify([
        "p_configuration_revision_id",
        "p_configuration_state_event_id",
        "p_audit_event_id",
        "p_tenant_id",
        "p_location_id",
        "p_actor_principal_id",
        "p_actor_assignment_id",
        "p_correlation_id",
        "p_parent_configuration_revision_id",
        "p_governing_ceiling_reference_hash",
        "p_canonical_payload_hash",
        "p_effective_from",
        "p_effective_until",
        "p_draft_reason_code",
        "p_synthetic_evidence_replay_hash",
        "p_asserted_at",
        "p_is_synthetic_assertion",
        "configuration_revision_id",
        "configuration_state_event_id",
        "revision_number",
        "platform_control_epoch",
        "platform_control_state",
        "platform_control_reference_hash",
        "recorded_at",
      ]),
    ],
    [
      "freebyrd_configuration_authority|append_configuration_drafter_assignment_v1",
      JSON.stringify([
        "p_authority_assignment_id",
        "p_assignment_event_id",
        "p_audit_event_id",
        "p_tenant_id",
        "p_drafter_principal_id",
        "p_actor_principal_id",
        "p_actor_assignment_id",
        "p_correlation_id",
        "p_reason_code",
        "p_source_reference_hash",
        "p_evidence_reference_hash",
        "p_effective_from",
        "p_effective_until",
        "p_asserted_at",
        "p_is_synthetic_assertion",
      ]),
    ],
    [
      "freebyrd_configuration_authority|revoke_configuration_drafter_assignment_v1",
      JSON.stringify([
        "p_assignment_event_id",
        "p_audit_event_id",
        "p_tenant_id",
        "p_drafter_assignment_id",
        "p_actor_principal_id",
        "p_actor_assignment_id",
        "p_correlation_id",
        "p_reason_code",
        "p_synthetic_evidence_replay_hash",
        "p_asserted_at",
        "p_is_synthetic_assertion",
      ]),
    ],
    [
      "freebyrd_configuration_authority|transition_configuration_state_v1",
      JSON.stringify([
        "p_state_event_id",
        "p_audit_event_id",
        "p_tenant_id",
        "p_configuration_revision_id",
        "p_actor_principal_id",
        "p_actor_assignment_id",
        "p_correlation_id",
        "p_to_state",
        "p_reason_code",
        "p_synthetic_evidence_replay_hash",
        "p_secondary_synthetic_confirmation_hash",
        "p_asserted_at",
        "p_secondary_asserted_at",
        "p_superseded_state_event_id",
        "p_superseded_audit_event_id",
        "p_is_synthetic_assertion",
        "configuration_state_event_id",
        "current_state",
        "platform_control_epoch",
        "platform_control_reference_hash",
        "recorded_at",
      ]),
    ],
    [
      "freebyrd_policy_action|persist_policy_decision_with_audit_v1",
      JSON.stringify([
        "p_policy_decision_id",
        "p_audit_event_id",
        "p_tenant_id",
        "p_location_id",
        "p_correlation_id",
        "p_causation_id",
        "p_evaluation_idempotency_key",
        "p_request_principal_id",
        "p_authority_assignment_id",
        "p_input_snapshot_hash",
        "p_configuration_revision_id",
        "p_configuration_state_event_id",
        "p_capability_status",
        "p_approval_case_status",
        "p_candidate_decision_class",
        "p_is_synthetic",
        "p_reason_vector_hash",
        "policy_decision_id",
        "decision_class",
        "platform_restriction_epoch",
        "platform_restriction_reference_hash",
        "recorded_at",
      ]),
    ],
    [
      "freebyrd_platform_control|publish_platform_restriction_v1",
      JSON.stringify([
        "p_revision_id",
        "p_platform_event_id",
        "p_audit_event_id",
        "p_actor_principal_id",
        "p_actor_assignment_id",
        "p_correlation_id",
        "p_publish_reason_code",
        "p_source_reference_hash",
        "p_release_condition_code",
        "p_canonical_payload_hash",
        "p_primary_synthetic_evidence_replay_hash",
        "p_primary_asserted_at",
        "p_secondary_synthetic_confirmation_replay_hash",
        "p_secondary_asserted_at",
        "p_is_synthetic_assertion",
        "restriction_epoch",
        "state",
        "state_reference_hash",
        "recorded_at",
      ]),
    ],
    [
      "freebyrd_platform_control|release_platform_restriction_v1",
      JSON.stringify([
        "p_operation",
        "p_platform_event_id",
        "p_audit_event_id",
        "p_actor_principal_id",
        "p_actor_assignment_id",
        "p_correlation_id",
        "p_release_reason_code",
        "p_synthetic_evidence_replay_hash",
        "p_asserted_at",
        "p_synthetic_confirmation_replay_hash",
        "p_confirmation_asserted_at",
        "p_is_synthetic_assertion",
        "restriction_epoch",
        "state",
        "state_reference_hash",
        "recorded_at",
      ]),
    ],
  ]);
  const expectedExternalFunctionArguments = new Map<string, string>([
    [
      "freebyrd_configuration_authority|create_configuration_draft_v1",
      "p_configuration_revision_id uuid, p_configuration_state_event_id uuid, p_audit_event_id uuid, p_tenant_id uuid, p_location_id uuid, p_actor_principal_id uuid, p_actor_assignment_id uuid, p_correlation_id uuid, p_parent_configuration_revision_id uuid, p_governing_ceiling_reference_hash text, p_canonical_payload_hash text, p_effective_from timestamp with time zone, p_effective_until timestamp with time zone, p_draft_reason_code text, p_synthetic_evidence_replay_hash text, p_asserted_at timestamp with time zone, p_is_synthetic_assertion boolean",
    ],
    [
      "freebyrd_configuration_authority|append_configuration_drafter_assignment_v1",
      "p_authority_assignment_id uuid, p_assignment_event_id uuid, p_audit_event_id uuid, p_tenant_id uuid, p_drafter_principal_id uuid, p_actor_principal_id uuid, p_actor_assignment_id uuid, p_correlation_id uuid, p_reason_code text, p_source_reference_hash text, p_evidence_reference_hash text, p_effective_from timestamp with time zone, p_effective_until timestamp with time zone, p_asserted_at timestamp with time zone, p_is_synthetic_assertion boolean",
    ],
    [
      "freebyrd_configuration_authority|revoke_configuration_drafter_assignment_v1",
      "p_assignment_event_id uuid, p_audit_event_id uuid, p_tenant_id uuid, p_drafter_assignment_id uuid, p_actor_principal_id uuid, p_actor_assignment_id uuid, p_correlation_id uuid, p_reason_code text, p_synthetic_evidence_replay_hash text, p_asserted_at timestamp with time zone, p_is_synthetic_assertion boolean",
    ],
    [
      "freebyrd_configuration_authority|transition_configuration_state_v1",
      "p_state_event_id uuid, p_audit_event_id uuid, p_tenant_id uuid, p_configuration_revision_id uuid, p_actor_principal_id uuid, p_actor_assignment_id uuid, p_correlation_id uuid, p_to_state text, p_reason_code text, p_synthetic_evidence_replay_hash text, p_secondary_synthetic_confirmation_hash text, p_asserted_at timestamp with time zone, p_secondary_asserted_at timestamp with time zone, p_superseded_state_event_id uuid, p_superseded_audit_event_id uuid, p_is_synthetic_assertion boolean",
    ],
    [
      "freebyrd_policy_action|persist_policy_decision_with_audit_v1",
      "p_policy_decision_id uuid, p_audit_event_id uuid, p_tenant_id uuid, p_location_id uuid, p_correlation_id uuid, p_causation_id uuid, p_evaluation_idempotency_key uuid, p_request_principal_id uuid, p_authority_assignment_id uuid, p_input_snapshot_hash text, p_configuration_revision_id uuid, p_configuration_state_event_id uuid, p_capability_status text, p_approval_case_status text, p_candidate_decision_class text, p_is_synthetic boolean, p_reason_vector_hash text",
    ],
    [
      "freebyrd_platform_control|publish_platform_restriction_v1",
      "p_revision_id uuid, p_platform_event_id uuid, p_audit_event_id uuid, p_actor_principal_id uuid, p_actor_assignment_id uuid, p_correlation_id uuid, p_publish_reason_code text, p_source_reference_hash text, p_release_condition_code text, p_canonical_payload_hash text, p_primary_synthetic_evidence_replay_hash text, p_primary_asserted_at timestamp with time zone, p_secondary_synthetic_confirmation_replay_hash text, p_secondary_asserted_at timestamp with time zone, p_is_synthetic_assertion boolean",
    ],
    [
      "freebyrd_platform_control|release_platform_restriction_v1",
      "p_operation text, p_platform_event_id uuid, p_audit_event_id uuid, p_actor_principal_id uuid, p_actor_assignment_id uuid, p_correlation_id uuid, p_release_reason_code text, p_synthetic_evidence_replay_hash text, p_asserted_at timestamp with time zone, p_synthetic_confirmation_replay_hash text, p_confirmation_asserted_at timestamp with time zone, p_is_synthetic_assertion boolean",
    ],
  ]);
  const actualExternalFunctions = functions.rows
    .filter((row) =>
      exactExternalFunctions.some(
        ([schemaName, functionName]) =>
          row.schema_name === schemaName && row.proname === functionName,
      ),
    )
    .map((row) => [
      row.schema_name,
      row.proname,
      Number(row.pronargs),
      JSON.stringify(Array.isArray(row.proargnames) ? row.proargnames : []),
      row.function_arguments,
      Number(row.pronargdefaults),
      row.owner,
      row.prosecdef,
      row.public_execute,
      row.api_runtime_execute,
      row.platform_runtime_execute,
      row.result,
    ])
    .sort((a, b) => `${a[0]}|${a[1]}`.localeCompare(`${b[0]}|${b[1]}`));
  const expectedExternalFunctions = exactExternalFunctions
    .map(
      ([
        schemaName,
        functionName,
        argumentCount,
        owner,
        securityDefiner,
        publicExecute,
        apiExecute,
        platformExecute,
      ]) => {
        const key = `${schemaName}|${functionName}`;
        return [
          schemaName,
          functionName,
          argumentCount,
          expectedExternalFunctionArgumentNames.get(key) ?? "__MISSING__",
          expectedExternalFunctionArguments.get(key) ?? "__MISSING__",
          0,
          owner,
          securityDefiner,
          publicExecute,
          apiExecute,
          platformExecute,
        ];
      },
    )
    .sort((a, b) => `${a[0]}|${a[1]}`.localeCompare(`${b[0]}|${b[1]}`));
  const expectedExternalFunctionResults = new Map<string, string>([
    [
      "freebyrd_configuration_authority|create_configuration_draft_v1",
      "TABLE(configuration_revision_id uuid, configuration_state_event_id uuid, revision_number bigint, platform_control_epoch bigint, platform_control_state text, platform_control_reference_hash text, recorded_at timestamp with time zone)",
    ],
    [
      "freebyrd_configuration_authority|append_configuration_drafter_assignment_v1",
      "uuid",
    ],
    [
      "freebyrd_configuration_authority|revoke_configuration_drafter_assignment_v1",
      "uuid",
    ],
    [
      "freebyrd_configuration_authority|transition_configuration_state_v1",
      "TABLE(configuration_state_event_id uuid, current_state text, platform_control_epoch bigint, platform_control_reference_hash text, recorded_at timestamp with time zone)",
    ],
    [
      "freebyrd_policy_action|persist_policy_decision_with_audit_v1",
      "TABLE(policy_decision_id uuid, decision_class text, platform_restriction_epoch bigint, platform_restriction_reference_hash text, recorded_at timestamp with time zone)",
    ],
    [
      "freebyrd_platform_control|publish_platform_restriction_v1",
      "TABLE(restriction_epoch bigint, state text, state_reference_hash text, recorded_at timestamp with time zone)",
    ],
    [
      "freebyrd_platform_control|release_platform_restriction_v1",
      "TABLE(restriction_epoch bigint, state text, state_reference_hash text, recorded_at timestamp with time zone)",
    ],
  ]);
  if (
    actualExternalFunctions.length !== expectedExternalFunctions.length ||
    actualExternalFunctions.some(
      (row, index) =>
        row.slice(0, 11).join("|") !==
          expectedExternalFunctions[index].join("|") ||
        row[11] !== expectedExternalFunctionResults.get(`${row[0]}|${row[1]}`),
    )
  )
    failure("EXACT_EXTERNAL_FUNCTION_SURFACE");
  const unit2AclRows = await dbClient.query(
    "SELECT 'table'::text AS acl_level,grantee,table_schema,table_name,NULL::text AS column_name,privilege_type,is_grantable FROM information_schema.role_table_grants WHERE grantee=ANY($1::text[]) AND (table_schema,table_name) IN (('freebyrd_tenant_location','tenant'),('freebyrd_tenant_location','location'),('freebyrd_identity_scope','principal')) UNION ALL SELECT 'column'::text AS acl_level,grantee,table_schema,table_name,column_name,privilege_type,is_grantable FROM information_schema.role_column_grants WHERE grantee=ANY($1::text[]) AND (table_schema,table_name) IN (('freebyrd_tenant_location','tenant'),('freebyrd_tenant_location','location'),('freebyrd_identity_scope','principal')) ORDER BY acl_level,grantee,table_schema,table_name,column_name,privilege_type",
    [
      [
        "fb_configuration_authority_definer",
        "fb_canonical_lifecycle_definer",
        "fb_platform_control_definer",
        "fb_policy_action_definer",
      ],
    ],
  );
  const tableReferences = unit2AclRows.rows.filter(
    (row) => row.acl_level === "table" && row.privilege_type === "REFERENCES",
  );
  const actualColumnReferences = unit2AclRows.rows
    .filter(
      (row) =>
        row.acl_level === "column" && row.privilege_type === "REFERENCES",
    )
    .map(
      (row) =>
        `${row.grantee}|${row.table_schema}|${row.table_name}|${row.column_name}`,
    );
  const expectedColumnReferences = [
    "fb_configuration_authority_definer|freebyrd_identity_scope|principal|principal_id",
    "fb_configuration_authority_definer|freebyrd_identity_scope|principal|tenant_id",
    "fb_configuration_authority_definer|freebyrd_tenant_location|location|location_id",
    "fb_configuration_authority_definer|freebyrd_tenant_location|location|tenant_id",
    "fb_configuration_authority_definer|freebyrd_tenant_location|tenant|tenant_id",
    "fb_platform_control_definer|freebyrd_tenant_location|tenant|tenant_id",
    "fb_policy_action_definer|freebyrd_identity_scope|principal|principal_id",
    "fb_policy_action_definer|freebyrd_identity_scope|principal|tenant_id",
    "fb_policy_action_definer|freebyrd_tenant_location|location|location_id",
    "fb_policy_action_definer|freebyrd_tenant_location|location|tenant_id",
    "fb_policy_action_definer|freebyrd_tenant_location|tenant|tenant_id",
  ];
  if (
    tableReferences.length !== 0 ||
    actualColumnReferences.join("|") !== expectedColumnReferences.join("|")
  )
    failure("UNIT2_COLUMN_REFERENCES_ALLOWLIST");
  const unit2AclCatalog = await dbClient.query(
    "SELECT 'relacl'::text AS acl_kind,n.nspname AS schema_name,c.relname AS table_name,NULL::text AS column_name,grantee.rolname AS grantee,a.privilege_type,a.is_grantable,c.relacl::text AS raw_acl FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a JOIN pg_roles grantee ON grantee.oid=a.grantee WHERE grantee.rolname=ANY($1::text[]) AND (n.nspname,c.relname) IN (('freebyrd_tenant_location','tenant'),('freebyrd_tenant_location','location'),('freebyrd_identity_scope','principal')) UNION ALL SELECT 'attacl'::text,n.nspname,c.relname,att.attname,grantee.rolname,a.privilege_type,a.is_grantable,att.attacl::text FROM pg_attribute att JOIN pg_class c ON c.oid=att.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(att.attacl) a JOIN pg_roles grantee ON grantee.oid=a.grantee WHERE att.attnum>0 AND NOT att.attisdropped AND grantee.rolname=ANY($1::text[]) AND (n.nspname,c.relname) IN (('freebyrd_tenant_location','tenant'),('freebyrd_tenant_location','location'),('freebyrd_identity_scope','principal')) ORDER BY acl_kind,grantee,schema_name,table_name,column_name,privilege_type",
    [
      [
        "fb_configuration_authority_definer",
        "fb_canonical_lifecycle_definer",
        "fb_platform_control_definer",
        "fb_policy_action_definer",
      ],
    ],
  );
  const relationAcl = unit2AclCatalog.rows.filter(
    (row) => row.acl_kind === "relacl",
  );
  const expectedRelationSelect = [
    "fb_canonical_lifecycle_definer|freebyrd_identity_scope|principal|SELECT",
    "fb_canonical_lifecycle_definer|freebyrd_tenant_location|location|SELECT",
    "fb_canonical_lifecycle_definer|freebyrd_tenant_location|tenant|SELECT",
  ];
  if (
    relationAcl
      .map(
        (row) =>
          `${row.grantee}|${row.schema_name}|${row.table_name}|${row.privilege_type}`,
      )
      .join("|") !== expectedRelationSelect.join("|")
  )
    failure("UNIT2_RELACL_ALLOWLIST");
  const parameterAcls = await dbClient.query(
    "SELECT p.oid AS parameter_acl_oid,p.parname,a.grantor AS grantor_oid,grantor.rolname AS grantor,a.grantee AS grantee_oid,grantee.rolname AS grantee,a.privilege_type,a.is_grantable FROM pg_parameter_acl p CROSS JOIN LATERAL aclexplode(p.paracl) a LEFT JOIN pg_roles grantor ON grantor.oid=a.grantor LEFT JOIN pg_roles grantee ON grantee.oid=a.grantee ORDER BY p.parname,a.grantee,a.privilege_type",
  );
  if (
    parameterAcls.rows.length !== 3 ||
    parameterAcls.rows.some((row) => row.parname !== "app.tenant_id") ||
    parameterAcls.rows.filter(
      (row) =>
        row.grantor_oid === 10 &&
        row.grantee_oid === 10 &&
        ["SET", "ALTER SYSTEM"].includes(row.privilege_type) &&
        !row.is_grantable,
    ).length !== 2 ||
    parameterAcls.rows.filter(
      (row) =>
        row.grantor_oid === 10 &&
        row.grantee === "fb_canonical_lifecycle_definer" &&
        row.privilege_type === "SET" &&
        !row.is_grantable,
    ).length !== 1 ||
    parameterAcls.rows.some((row) => row.grantee_oid === 0)
  )
    failure("PARAMETER_ACL");
  const aclRows = await dbClient.query(
    "SELECT grantee,table_schema,table_name,privilege_type FROM information_schema.role_table_grants WHERE grantee LIKE 'fb_%' AND table_schema LIKE 'freebyrd_%' ORDER BY grantee,table_schema,table_name,privilege_type",
  );
  return {
    migrationCount: migrationRows.rows.length,
    metadataCount: metadataRows.rows.length,
    metadataTable: metadataTable.rows,
    schemas: schemas.rows,
    roles: roles.rows,
    tables: tables.rows,
    policies: policies.rows,
    constraints: constraints.rows,
    indexes: indexes.rows,
    functions: functions.rows,
    aclRows: aclRows.rows,
    parameterAcls: parameterAcls.rows,
    unit2AclRows: unit2AclRows.rows,
    platformFunctionAclRows: platformFunctionAclRows.rows,
    unit2AclCatalog: unit2AclCatalog.rows,
    schemaAclRows: schemaAclRows.rows,
  };
}
