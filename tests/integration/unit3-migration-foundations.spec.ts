import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  PostgreSqlContainer,
  StartedPostgreSqlContainer,
} from "@testcontainers/postgresql";
import { Pool, PoolClient } from "pg";
import { createHash, randomUUID } from "node:crypto";
import {
  appendFile,
  cp,
  mkdtemp,
  readFile,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { applyUnit2Migrations } from "../../apps/migration/src/main.js";
import {
  applyUnit3Migrations,
  verifyUnit3DatabaseFoundations,
  verifyUnit3MigrationManifest,
} from "../../apps/migration/src/unit3.js";

const IMAGE =
  "postgres:17.11-bookworm@sha256:639ab7ceb90e13123085b741fb31ef493fba25463002f6da665352e7b534b652";
const root = resolve(process.cwd());
const platformTenant = "3d8ac166-396d-461b-96f2-91624368f0e6";
const hash = "a".repeat(64);
let container: StartedPostgreSqlContainer;
let pool: Pool;
let s3Scenario:
  | {
      tenantId: string;
      ownerPrincipalId: string;
      ownerAssignmentId: string;
      ownerDraftId: string;
      ownerStateId: string;
    }
  | undefined;

async function provision(client: PoolClient, includeParameterAcl = true) {
  const fixture = await readFile(
    resolve(root, "tests/fixtures/unit3/s2-role-bootstrap.sql"),
    "utf8",
  );
  await client.query(
    includeParameterAcl
      ? fixture
      : fixture.replace(
          "GRANT SET ON PARAMETER app.tenant_id TO fb_canonical_lifecycle_definer;",
          "-- intentionally omitted for negative gate",
        ),
  );
}
async function scoped(
  client: PoolClient,
  role: string,
  tenant: string,
  principal: string,
  location?: string,
) {
  const correlationId = randomUUID();
  await client.query(`SET SESSION AUTHORIZATION ${role}`);
  await client.query("BEGIN");
  await client.query("SELECT set_config('app.tenant_id',$1,true)", [tenant]);
  await client.query("SELECT set_config('app.principal_id',$1,true)", [
    principal,
  ]);
  await client.query("SELECT set_config('app.correlation_id',$1,true)", [
    correlationId,
  ]);
  await client.query("SELECT set_config('app.location_id',$1,true)", [
    location ?? "",
  ]);
  return correlationId;
}
async function finish(client: PoolClient, commit = true) {
  try {
    await client.query(commit ? "COMMIT" : "ROLLBACK");
  } finally {
    await client.query("RESET SESSION AUTHORIZATION");
    client.release();
  }
}
async function expect42501(role: string, sql: string) {
  const client = await pool.connect();
  try {
    await scoped(client, role, randomUUID(), randomUUID());
    const error = await client.query(sql).then(
      () => undefined,
      (reason: unknown) => reason as { code?: string },
    );
    expect(error?.code).toBe("42501");
  } finally {
    await finish(client, false);
  }
}
const unit2FinalDefiners = [
  "fb_configuration_authority_definer",
  "fb_canonical_lifecycle_definer",
  "fb_platform_control_definer",
  "fb_policy_action_definer",
];
async function captureUnit2Acl(client: Pool | PoolClient) {
  const result = await client.query(
    "SELECT 'table'::text AS acl_level,grantee,table_schema,table_name,NULL::text AS column_name,privilege_type,is_grantable FROM information_schema.role_table_grants WHERE grantee=ANY($1::text[]) AND (table_schema,table_name) IN (('freebyrd_tenant_location','tenant'),('freebyrd_tenant_location','location'),('freebyrd_identity_scope','principal')) UNION ALL SELECT 'column'::text AS acl_level,grantee,table_schema,table_name,column_name,privilege_type,is_grantable FROM information_schema.role_column_grants WHERE grantee=ANY($1::text[]) AND (table_schema,table_name) IN (('freebyrd_tenant_location','tenant'),('freebyrd_tenant_location','location'),('freebyrd_identity_scope','principal')) ORDER BY acl_level,grantee,table_schema,table_name,column_name,privilege_type",
    [unit2FinalDefiners],
  );
  return result.rows;
}
async function captureUnit2AclCatalog(client: Pool | PoolClient) {
  const result = await client.query(
    "SELECT 'relacl'::text AS acl_kind,n.nspname AS schema_name,c.relname AS table_name,NULL::text AS column_name,grantee.rolname AS grantee,a.privilege_type,a.is_grantable,c.relacl::text AS raw_acl FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a JOIN pg_roles grantee ON grantee.oid=a.grantee WHERE grantee.rolname=ANY($1::text[]) AND (n.nspname,c.relname) IN (('freebyrd_tenant_location','tenant'),('freebyrd_tenant_location','location'),('freebyrd_identity_scope','principal')) UNION ALL SELECT 'attacl'::text,n.nspname,c.relname,att.attname,grantee.rolname,a.privilege_type,a.is_grantable,att.attacl::text FROM pg_attribute att JOIN pg_class c ON c.oid=att.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(att.attacl) a JOIN pg_roles grantee ON grantee.oid=a.grantee WHERE att.attnum>0 AND NOT att.attisdropped AND grantee.rolname=ANY($1::text[]) AND (n.nspname,c.relname) IN (('freebyrd_tenant_location','tenant'),('freebyrd_tenant_location','location'),('freebyrd_identity_scope','principal')) ORDER BY acl_kind,grantee,schema_name,table_name,column_name,privilege_type",
    [unit2FinalDefiners],
  );
  return result.rows;
}
let unit2AclBefore: readonly Record<string, unknown>[] = [];
let unit2AclCatalogBefore: readonly Record<string, unknown>[] = [];

// NEW S4 successor instrumentation; metadata-only, gated by FREEBYRD_S4_CATALOG_EXPORT_DIR.
// The SQL is intentionally explicit and restricted to catalogs and migration-control registers.
const s4CatalogQueries = {
  role_attributes: `SELECT rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls, rolconnlimit, rolvaliduntil FROM pg_roles WHERE rolname LIKE 'fb\\_%' ESCAPE '\\' ORDER BY rolname`,
  role_memberships: `SELECT parent.rolname AS parent_role, member.rolname AS member_role, m.admin_option, m.inherit_option, m.set_option FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid JOIN pg_roles member ON member.oid=m.member WHERE parent.rolname LIKE 'fb\\_%' ESCAPE '\\' OR member.rolname LIKE 'fb\\_%' ESCAPE '\\' ORDER BY parent.rolname,member.rolname`,
  parameter_acl: `SELECT p.parname,p.paracl::text AS raw_acl,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,a.privilege_type,a.is_grantable FROM pg_parameter_acl p LEFT JOIN LATERAL aclexplode(p.paracl) a ON true ORDER BY p.parname,grantee,privilege_type`,
  schema_acl: `SELECT n.nspname,pg_get_userbyid(n.nspowner) AS owner,n.nspacl::text AS raw_acl,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,a.privilege_type,a.is_grantable,obj_description(n.oid,'pg_namespace') AS comment FROM pg_namespace n LEFT JOIN LATERAL aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) a ON true WHERE n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' OR n.nspname='public' ORDER BY n.nspname,grantee,privilege_type`,
  relation_acl: `SELECT n.nspname AS schema_name,c.relname,c.relkind,pg_get_userbyid(c.relowner) AS owner,c.relrowsecurity,c.relforcerowsecurity,c.relacl::text AS raw_acl,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,a.privilege_type,a.is_grantable,obj_description(c.oid,'pg_class') AS comment FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END,c.relowner))) a ON true WHERE n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' OR (n.nspname='public' AND c.relname IN ('freebyrd_unit2_migrations','freebyrd_unit3_migrations')) ORDER BY n.nspname,c.relname,c.relkind,grantee,privilege_type`,
  column_acl: `SELECT n.nspname AS schema_name,c.relname,att.attname,att.attnum,att.attacl::text AS raw_acl,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,a.privilege_type,a.is_grantable,col_description(c.oid,att.attnum) AS comment FROM pg_attribute att JOIN pg_class c ON c.oid=att.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN LATERAL aclexplode(att.attacl) a ON true WHERE att.attnum>0 AND NOT att.attisdropped AND (n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' OR (n.nspname='public' AND c.relname IN ('freebyrd_unit2_migrations','freebyrd_unit3_migrations'))) ORDER BY n.nspname,c.relname,att.attnum,grantee,privilege_type`,
  policies: `SELECT p.schemaname,p.tablename,p.policyname,p.permissive,p.roles,p.cmd,p.qual,p.with_check,c.relrowsecurity,c.relforcerowsecurity,obj_description(pol.oid,'pg_policy') AS comment FROM pg_policies p JOIN pg_namespace n ON n.nspname=p.schemaname JOIN pg_class c ON c.relnamespace=n.oid AND c.relname=p.tablename JOIN pg_policy pol ON pol.polrelid=c.oid AND pol.polname=p.policyname WHERE p.schemaname LIKE 'freebyrd\\_%' ESCAPE '\\' OR (p.schemaname='public' AND p.tablename IN ('freebyrd_unit2_migrations','freebyrd_unit3_migrations')) ORDER BY p.schemaname,p.tablename,p.policyname`,
  functions: `SELECT n.nspname AS schema_name,p.proname,p.prokind,pg_get_function_identity_arguments(p.oid) AS identity_arguments,pg_get_function_arguments(p.oid) AS arguments,pg_get_function_result(p.oid) AS result,pg_get_userbyid(p.proowner) AS owner,p.prosecdef AS security_definer,p.proconfig,p.pronargdefaults,pg_get_expr(p.proargdefaults,0) AS argument_defaults,p.proacl::text AS raw_acl,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,a.privilege_type,a.is_grantable,pg_get_functiondef(p.oid) AS definition,obj_description(p.oid,'pg_proc') AS comment FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace LEFT JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a ON true WHERE n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' ORDER BY n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),grantee,privilege_type`,
  indexes: `SELECT n.nspname AS schema_name,t.relname AS table_name,i.relname AS index_name,pg_get_userbyid(i.relowner) AS owner,i.relacl::text AS raw_acl,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,a.privilege_type,a.is_grantable,pg_get_indexdef(i.oid) AS index_definition,ix.indisunique,ix.indisprimary,ix.indisvalid,ix.indisready,obj_description(i.oid,'pg_class') AS comment FROM pg_index ix JOIN pg_class i ON i.oid=ix.indexrelid JOIN pg_class t ON t.oid=ix.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace LEFT JOIN LATERAL aclexplode(i.relacl) a ON true WHERE n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' OR (n.nspname='public' AND t.relname IN ('freebyrd_unit2_migrations','freebyrd_unit3_migrations')) ORDER BY n.nspname,t.relname,i.relname,grantee,privilege_type`,
  constraints: `SELECT n.nspname AS schema_name,COALESCE(t.relname,typ.typname) AS object_name,con.conname,con.contype,con.condeferrable,con.condeferred,con.convalidated,con.connoinherit,pg_get_constraintdef(con.oid,true) AS constraint_definition,obj_description(con.oid,'pg_constraint') AS comment FROM pg_constraint con JOIN pg_namespace n ON n.oid=con.connamespace LEFT JOIN pg_class t ON t.oid=con.conrelid LEFT JOIN pg_type typ ON typ.oid=con.contypid WHERE n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' OR (n.nspname='public' AND t.relname IN ('freebyrd_unit2_migrations','freebyrd_unit3_migrations')) ORDER BY n.nspname,object_name,con.conname`,
  comments: `SELECT cls.relname AS catalog_class,d.objoid,d.objsubid,d.description,CASE WHEN cls.relname='pg_namespace' THEN (SELECT nspname FROM pg_namespace WHERE oid=d.objoid) WHEN cls.relname='pg_class' THEN (SELECT n.nspname||'.'||c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.oid=d.objoid) WHEN cls.relname='pg_proc' THEN (SELECT n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.oid=d.objoid) WHEN cls.relname='pg_constraint' THEN (SELECT n.nspname||'.'||co.conname FROM pg_constraint co JOIN pg_namespace n ON n.oid=co.connamespace WHERE co.oid=d.objoid) WHEN cls.relname='pg_policy' THEN (SELECT n.nspname||'.'||c.relname||'.'||p.polname FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE p.oid=d.objoid) END AS object_identity FROM pg_description d JOIN pg_class cls ON cls.oid=d.classoid WHERE (cls.relname='pg_namespace' AND EXISTS (SELECT 1 FROM pg_namespace n WHERE n.oid=d.objoid AND (n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' OR n.nspname='public'))) OR (cls.relname='pg_class' AND EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.oid=d.objoid AND (n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' OR (n.nspname='public' AND c.relname IN ('freebyrd_unit2_migrations','freebyrd_unit3_migrations'))))) OR (cls.relname='pg_proc' AND EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.oid=d.objoid AND n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\')) OR (cls.relname='pg_constraint' AND EXISTS (SELECT 1 FROM pg_constraint co JOIN pg_namespace n ON n.oid=co.connamespace LEFT JOIN pg_class c ON c.oid=co.conrelid WHERE co.oid=d.objoid AND (n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' OR (n.nspname='public' AND c.relname IN ('freebyrd_unit2_migrations','freebyrd_unit3_migrations'))))) OR (cls.relname='pg_policy' AND EXISTS (SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE p.oid=d.objoid AND (n.nspname LIKE 'freebyrd\\_%' ESCAPE '\\' OR (n.nspname='public' AND c.relname IN ('freebyrd_unit2_migrations','freebyrd_unit3_migrations'))))) ORDER BY cls.relname,object_identity,d.objsubid,d.description`,
  unit2_applied: `SELECT id,name,run_on FROM public.freebyrd_unit2_migrations ORDER BY id`,
  unit2_metadata: `SELECT migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner,created_at FROM freebyrd_control.unit2_migration_metadata ORDER BY migration_id`,
} as const;
const s4Unit3AppliedQuery = `SELECT id,name,run_on FROM public.freebyrd_unit3_migrations ORDER BY id`;
const s4Unit3MetadataQuery = `SELECT migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner,created_at FROM freebyrd_control.unit3_migration_metadata ORDER BY migration_id`;
const s4CatalogQueryManifest = Object.fromEntries(
  Object.entries({
    ...s4CatalogQueries,
    unit3_applied: s4Unit3AppliedQuery,
    unit3_metadata: s4Unit3MetadataQuery,
  }).map(([name, sql]) => [
    name,
    { sha256: createHash("sha256").update(sql).digest("hex"), sql },
  ]),
);
const s4Scope =
  "pg_catalog metadata for all freebyrd_% schemas plus public schema and only public.freebyrd_unit2_migrations/freebyrd_unit3_migrations relations; migration-control metadata and applied migration names only; no application rows";
const s4ExportDir = process.env.FREEBYRD_S4_CATALOG_EXPORT_DIR;
const s4Snapshots: Record<string, { file: string; sha256: string }> = {};

async function s4WriteExact(file: string, content: string) {
  if (!s4ExportDir) throw new Error("S4 export directory unset");
  const target = join(s4ExportDir, file);
  await writeFile(target, content, { flag: "wx", mode: 0o600 });
}
async function s4CheckExportDir() {
  if (s4ExportDir === undefined) return;
  if (!s4ExportDir || !isAbsolute(s4ExportDir))
    throw new Error("S4 catalog export directory must be an absolute path");
  const stats = await stat(s4ExportDir);
  if (!stats.isDirectory())
    throw new Error("S4 catalog export path is not a directory");
  const probe = join(
    s4ExportDir,
    `.s4-write-probe-${process.pid}-${randomUUID()}`,
  );
  await writeFile(probe, "probe\n", { flag: "wx", mode: 0o600 });
  await unlink(probe);
}
async function s4Snapshot(
  client: PoolClient,
  phase: "pre-101-106" | "post-101-106",
) {
  if (s4ExportDir === undefined) return;
  await s4CheckExportDir();
  const snapshot: Record<string, unknown> = {
    schema_version: 2,
    phase,
    metadata_only: true,
    scope: s4Scope,
    query_manifest: s4CatalogQueryManifest,
  };
  for (const [name, sql] of Object.entries(s4CatalogQueries)) {
    const rows = (await client.query(sql)).rows;
    if (name.endsWith("_applied") || name.endsWith("_metadata")) {
      const state = (snapshot.migration_state ??= {}) as Record<
        string,
        unknown
      >;
      state[name] = rows;
    } else snapshot[name] = rows;
  }
  const migrationState = snapshot.migration_state as Record<string, unknown>;
  migrationState.unit3_applied =
    phase === "post-101-106"
      ? (await client.query(s4Unit3AppliedQuery)).rows
      : [];
  migrationState.unit3_metadata =
    phase === "post-101-106"
      ? (await client.query(s4Unit3MetadataQuery)).rows
      : [];
  const file = `s4-unit3-catalog-${phase}.json`;
  const bytes = `${JSON.stringify(snapshot, null, 2)}\n`;
  await s4WriteExact(file, bytes);
  s4Snapshots[phase] = {
    file,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
  if (phase === "post-101-106") {
    if (!s4Snapshots["pre-101-106"])
      throw new Error("S4 pre-migration catalog snapshot missing");
    const manifest = {
      schema_version: 2,
      metadata_only: true,
      scope: s4Scope,
      query_manifest: s4CatalogQueryManifest,
      snapshots: s4Snapshots,
    };
    const manifestFile = "s4-unit3-catalog-export-manifest.json";
    const manifestBytes = `${JSON.stringify(manifest, null, 2)}\n`;
    await s4WriteExact(manifestFile, manifestBytes);
    await s4WriteExact(
      "s4-unit3-catalog-export-sha256.txt",
      `${Object.values(s4Snapshots)
        .map(({ file, sha256 }) => `${sha256}  ${file}`)
        .join(
          "\n",
        )}\n${createHash("sha256").update(manifestBytes).digest("hex")}  ${manifestFile}\n`,
    );
  }
}

beforeAll(async () => {
  container = await new PostgreSqlContainer(IMAGE).start();
  pool = new Pool({ connectionString: container.getConnectionUri(), max: 10 });
  const client = await pool.connect();
  try {
    await s4CheckExportDir();
    await provision(client);
    await applyUnit2Migrations(client);
    await s4Snapshot(client, "pre-101-106");
    unit2AclBefore = await captureUnit2Acl(client);
    unit2AclCatalogBefore = await captureUnit2AclCatalog(client);
    await applyUnit3Migrations(client);
    await s4Snapshot(client, "post-101-106");
  } finally {
    client.release();
  }
}, 120000);
afterAll(async () => {
  await pool?.end();
  await container?.stop();
});

describe.sequential("Unit 3 S3 local/synthetic migration chain", () => {
  it("verifies the complete ordered six-entry manifest and detects checksum drift before DDL", async () => {
    const manifest = await verifyUnit3MigrationManifest();
    expect(manifest.stage).toBe("S3_FUNCTIONS_AND_PLATFORM_MUTATORS");
    expect(manifest.migrations).toHaveLength(6);
    const temp = await mkdtemp(join(tmpdir(), "freebyrd-u3-s2-manifest-"));
    try {
      await cp(resolve(root, "db"), resolve(temp, "db"), { recursive: true });
      await appendFile(
        resolve(
          temp,
          "db/migrations/unit3/202609300103_unit3_platform_control_and_pre_scope_diagnostic.sql",
        ),
        "\n-- synthetic tamper\n",
      );
      await expect(verifyUnit3MigrationManifest(temp)).rejects.toThrow(
        /CHECKSUM/,
      );
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  });

  it("applies foundations once, re-applies as no-op, and preserves immutable Unit 2 state", async () => {
    const verification = await verifyUnit3DatabaseFoundations(pool);
    expect(verification.migrationCount).toBe(6);
    expect(verification.metadataCount).toBe(6);
    expect(verification.metadataTable).toEqual([
      expect.objectContaining({
        owner: "fb_migration",
        relrowsecurity: true,
        relforcerowsecurity: true,
        migration_insert: true,
        configuration_definer_insert: false,
      }),
    ]);
    expect(verification.tables).toHaveLength(8);
    const client = await pool.connect();
    try {
      await applyUnit3Migrations(client);
    } finally {
      client.release();
    }
    const rows = await pool.query(
      "SELECT name FROM public.freebyrd_unit3_migrations ORDER BY id",
    );
    const appliedNames = rows.rows.map((row) => row.name);
    expect(appliedNames).toEqual([
      "202609300101_unit3_roles_schemas_and_migration_metadata",
      "202609300102_unit3_configuration_authority_tables",
      "202609300103_unit3_platform_control_and_pre_scope_diagnostic",
      "202609300104_unit3_configuration_authority_functions",
      "202609300105_unit3_policy_action_decision",
      "202609300106_unit3_platform_restriction_mutators",
    ]);
    process.stdout.write(
      `U3_S2_APPLIED_MIGRATION_NAMES=${JSON.stringify(appliedNames)}\n`,
    );
    const unit2 = await pool.query(
      "SELECT count(*)::int AS n FROM public.freebyrd_unit2_migrations",
    );
    expect(unit2.rows[0].n).toBe(4);
  });

  it("keeps schema ownership migration-bound and parameter SET scoped to the one final definer", async () => {
    const verification = await verifyUnit3DatabaseFoundations(pool);
    expect(verification.schemas).toHaveLength(5);
    expect(
      verification.schemas.every((row) => row.owner === "fb_migration"),
    ).toBe(true);
    expect(verification.parameterAcls).toHaveLength(3);
    expect(
      verification.parameterAcls.filter(
        (row) =>
          row.grantor_oid === 10 &&
          row.grantee_oid === 10 &&
          ["SET", "ALTER SYSTEM"].includes(row.privilege_type as string) &&
          !row.is_grantable,
      ),
    ).toHaveLength(2);
    expect(
      verification.parameterAcls.filter(
        (row) =>
          row.grantor_oid === 10 &&
          row.grantee === "fb_canonical_lifecycle_definer" &&
          row.privilege_type === "SET" &&
          !row.is_grantable,
      ),
    ).toHaveLength(1);
    expect(
      verification.parameterAcls.some((row) => row.grantee_oid === 0),
    ).toBe(false);
    const databaseCreate = await pool.query(
      "SELECT rolname,has_database_privilege(rolname,current_database(),'CREATE') AS can_create FROM pg_roles WHERE rolname=ANY($1::text[]) ORDER BY rolname",
      [
        [
          "fb_migration",
          "fb_configuration_authority_definer",
          "fb_canonical_lifecycle_definer",
          "fb_platform_control_definer",
          "fb_policy_action_definer",
          "fb_pre_scope_diagnostic_definer",
        ],
      ],
    );
    expect(
      databaseCreate.rows.find((row) => row.rolname === "fb_migration")
        ?.can_create,
    ).toBe(true);
    expect(
      databaseCreate.rows
        .filter((row) => row.rolname !== "fb_migration")
        .every((row) => !row.can_create),
    ).toBe(true);
    const parameterPrivileges = await pool.query(
      "SELECT rolname,has_parameter_privilege(rolname,'app.tenant_id','SET') AS can_set,has_parameter_privilege(rolname,'app.tenant_id','ALTER SYSTEM') AS can_alter_system FROM pg_roles WHERE rolname=ANY($1::text[]) ORDER BY rolname",
      [
        [
          "fb_canonical_lifecycle_definer",
          "fb_configuration_authority_definer",
          "fb_platform_control_definer",
          "fb_policy_action_definer",
          "fb_pre_scope_diagnostic_definer",
          "fb_u3_api_login",
          "fb_u3_unrelated_login",
        ],
      ],
    );
    expect(
      parameterPrivileges.rows.find(
        (row) => row.rolname === "fb_canonical_lifecycle_definer",
      )?.can_set,
    ).toBe(true);
    expect(
      parameterPrivileges.rows
        .filter((row) => row.rolname !== "fb_canonical_lifecycle_definer")
        .every((row) => !row.can_set),
    ).toBe(true);
    expect(parameterPrivileges.rows.every((row) => !row.can_alter_system)).toBe(
      true,
    );
    const crossModuleAcl = await pool.query(
      "SELECT has_schema_privilege('fb_platform_control_definer','freebyrd_configuration_authority','USAGE') AS platform_configuration_usage,has_schema_privilege('fb_platform_control_definer','freebyrd_canonical_lifecycle','USAGE') AS platform_lifecycle_usage,has_table_privilege('fb_platform_control_definer','freebyrd_configuration_authority.authority_assignment','REFERENCES') AS platform_assignment_references,has_table_privilege('fb_platform_control_definer','freebyrd_configuration_authority.authority_assignment','SELECT') AS platform_assignment_select,has_schema_privilege('fb_configuration_authority_definer','freebyrd_canonical_lifecycle','USAGE') AS configuration_lifecycle_usage,has_schema_privilege('fb_configuration_authority_definer','freebyrd_platform_control','USAGE') AS configuration_platform_usage,has_schema_privilege('fb_policy_action_definer','freebyrd_canonical_lifecycle','USAGE') AS policy_lifecycle_usage,has_schema_privilege('fb_api_runtime','freebyrd_canonical_lifecycle','USAGE') AS api_lifecycle_usage,has_schema_privilege('public','freebyrd_canonical_lifecycle','USAGE') AS public_lifecycle_usage,has_function_privilege('fb_configuration_authority_definer','freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(uuid,uuid,uuid)','EXECUTE') AS configuration_lifecycle_execute,has_function_privilege('fb_configuration_authority_definer','freebyrd_platform_control.read_current_platform_restriction_v1()','EXECUTE') AS configuration_platform_read_execute,has_function_privilege('fb_configuration_authority_definer','freebyrd_canonical_lifecycle.assert_active_platform_root_v1()','EXECUTE') AS configuration_root_execute",
    );
    expect(crossModuleAcl.rows).toEqual([
      {
        platform_configuration_usage: true,
        platform_lifecycle_usage: true,
        platform_assignment_references: true,
        platform_assignment_select: false,
        configuration_lifecycle_usage: true,
        configuration_platform_usage: true,
        policy_lifecycle_usage: true,
        api_lifecycle_usage: false,
        public_lifecycle_usage: false,
        configuration_lifecycle_execute: true,
        configuration_platform_read_execute: true,
        configuration_root_execute: false,
      },
    ]);
    const schemaAcl = await pool.query(
      "SELECT n.nspname,grantee.rolname AS grantee,a.privilege_type,a.is_grantable FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a JOIN pg_roles grantee ON grantee.oid=a.grantee WHERE n.nspname=ANY($1::text[]) AND grantee.rolname=ANY($2::text[]) ORDER BY n.nspname,grantee.rolname,a.privilege_type",
      [
        ["freebyrd_canonical_lifecycle", "freebyrd_platform_control"],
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
    expect(schemaAcl.rows).toEqual([
      {
        nspname: "freebyrd_canonical_lifecycle",
        grantee: "fb_canonical_lifecycle_definer",
        privilege_type: "CREATE",
        is_grantable: false,
      },
      {
        nspname: "freebyrd_canonical_lifecycle",
        grantee: "fb_canonical_lifecycle_definer",
        privilege_type: "USAGE",
        is_grantable: false,
      },
      {
        nspname: "freebyrd_canonical_lifecycle",
        grantee: "fb_configuration_authority_definer",
        privilege_type: "USAGE",
        is_grantable: false,
      },
      {
        nspname: "freebyrd_canonical_lifecycle",
        grantee: "fb_platform_control_definer",
        privilege_type: "USAGE",
        is_grantable: false,
      },
      {
        nspname: "freebyrd_canonical_lifecycle",
        grantee: "fb_policy_action_definer",
        privilege_type: "USAGE",
        is_grantable: false,
      },
      {
        nspname: "freebyrd_platform_control",
        grantee: "fb_api_runtime",
        privilege_type: "USAGE",
        is_grantable: false,
      },
      {
        nspname: "freebyrd_platform_control",
        grantee: "fb_configuration_authority_definer",
        privilege_type: "USAGE",
        is_grantable: false,
      },
      {
        nspname: "freebyrd_platform_control",
        grantee: "fb_platform_control_definer",
        privilege_type: "CREATE",
        is_grantable: false,
      },
      {
        nspname: "freebyrd_platform_control",
        grantee: "fb_platform_control_definer",
        privilege_type: "USAGE",
        is_grantable: false,
      },
      {
        nspname: "freebyrd_platform_control",
        grantee: "fb_platform_control_runtime",
        privilege_type: "USAGE",
        is_grantable: false,
      },
      {
        nspname: "freebyrd_platform_control",
        grantee: "fb_policy_action_definer",
        privilege_type: "USAGE",
        is_grantable: false,
      },
    ]);
    process.stdout.write(
      `U3_S2_CROSS_MODULE_ACL=${JSON.stringify({ crossModuleAcl: crossModuleAcl.rows, schemaAcl: schemaAcl.rows })}\n`,
    );
    const client = await pool.connect();
    const notices: unknown[] = [];
    const onNotice = (notice: unknown) => notices.push(notice);
    client.on("notice", onNotice);
    try {
      await scoped(
        client,
        "fb_canonical_lifecycle_definer",
        randomUUID(),
        randomUUID(),
      );
      const identity = await client.query(
        "SELECT current_user,session_user,current_role,(SELECT rolsuper FROM pg_roles WHERE rolname=current_user) AS current_user_super,(SELECT rolsuper FROM pg_roles WHERE rolname=session_user) AS session_user_super,pg_has_role(current_user,'fb_canonical_lifecycle_definer','member') AS current_user_is_lifecycle_member,pg_has_role(session_user,'fb_canonical_lifecycle_definer','member') AS session_user_is_lifecycle_member,pg_has_role('fb_u3_api_login','fb_canonical_lifecycle_definer','member') AS target_is_lifecycle_member,pg_has_role('fb_canonical_lifecycle_definer','fb_u3_api_login','member') AS lifecycle_is_target_member",
      );
      const parameterAclSql =
        "SELECT p.oid AS parameter_acl_oid,p.parname,a.grantor AS grantor_oid,grantor.rolname AS grantor,a.grantee AS grantee_oid,grantee.rolname AS grantee,a.privilege_type,a.is_grantable FROM pg_parameter_acl p CROSS JOIN LATERAL aclexplode(p.paracl) a LEFT JOIN pg_roles grantor ON grantor.oid=a.grantor LEFT JOIN pg_roles grantee ON grantee.oid=a.grantee ORDER BY p.parname,a.grantee,a.privilege_type";
      const beforeParameterAcls = await client.query(parameterAclSql);
      const targetPrivilegeSql =
        "SELECT has_parameter_privilege('fb_u3_api_login','app.tenant_id','SET') AS target_can_set,has_parameter_privilege('fb_u3_api_login','app.tenant_id','ALTER SYSTEM') AS target_can_alter_system";
      const targetPrivilegesBefore = await client.query(targetPrivilegeSql);
      const grantResult = await client
        .query("GRANT SET ON PARAMETER app.tenant_id TO fb_u3_api_login")
        .then(
          () => ({ sqlstate: undefined as string | undefined }),
          (reason: unknown) => ({
            sqlstate: (reason as { code?: string }).code,
          }),
        );
      const afterParameterAcls = await client.query(parameterAclSql);
      const targetPrivilegesAfter = await client.query(targetPrivilegeSql);
      process.stdout.write(
        `U3_S2_PARAMETER_DELEGATION_EVIDENCE=${JSON.stringify({
          identity: identity.rows,
          sqlstate: grantResult.sqlstate,
          notices,
          beforeParameterAcls: beforeParameterAcls.rows,
          afterParameterAcls: afterParameterAcls.rows,
          targetPrivilegesBefore: targetPrivilegesBefore.rows,
          targetPrivilegesAfter: targetPrivilegesAfter.rows,
        })}\n`,
      );
      expect([undefined, "42501"]).toContain(grantResult.sqlstate);
      expect(identity.rows).toEqual([
        expect.objectContaining({
          current_user: "fb_canonical_lifecycle_definer",
          session_user: "fb_canonical_lifecycle_definer",
          current_role: "fb_canonical_lifecycle_definer",
          current_user_super: false,
          session_user_super: false,
          target_is_lifecycle_member: false,
          lifecycle_is_target_member: false,
        }),
      ]);
      expect(afterParameterAcls.rows).toEqual(beforeParameterAcls.rows);
      expect(
        afterParameterAcls.rows.every(
          (row) =>
            row.parname === "app.tenant_id" &&
            row.grantee !== "fb_u3_api_login" &&
            row.grantee_oid !== 0 &&
            !row.is_grantable,
        ),
      ).toBe(true);
      expect(targetPrivilegesBefore.rows).toEqual([
        { target_can_set: false, target_can_alter_system: false },
      ]);
      expect(targetPrivilegesAfter.rows).toEqual(targetPrivilegesBefore.rows);
    } finally {
      client.removeListener("notice", onNotice);
      await finish(client, false);
    }
  });

  it("does not disable the existing Unit 2 runtime tenant-context setter", async () => {
    const tenant = randomUUID();
    const client = await pool.connect();
    try {
      await scoped(client, "fb_api_runtime", tenant, randomUUID());
      const value = await client.query(
        "SELECT current_setting('app.tenant_id',true) AS tenant_id",
      );
      expect(value.rows[0].tenant_id).toBe(tenant);
    } finally {
      await finish(client, false);
    }
  });

  it("fails before Unit 3 dependent DDL without the sole parameter SET ACL", async () => {
    const isolated = await new PostgreSqlContainer(IMAGE).start();
    const isolatedPool = new Pool({
      connectionString: isolated.getConnectionUri(),
    });
    const applyClient = await isolatedPool.connect();
    try {
      await provision(applyClient, false);
      await applyUnit2Migrations(applyClient);
      await expect(applyUnit3Migrations(applyClient)).rejects.toThrow(
        /FB_UNIT3_PARAMETER_ACL_MISSING/,
      );
      await applyClient.query("ROLLBACK");
    } finally {
      applyClient.release();
    }
    const catalogClient = await isolatedPool.connect();
    try {
      const schemas = await catalogClient.query(
        "SELECT count(*)::int AS n FROM pg_namespace WHERE nspname IN ('freebyrd_configuration_authority','freebyrd_canonical_lifecycle','freebyrd_platform_control','freebyrd_pre_scope_diagnostic','freebyrd_policy_action')",
      );
      expect(schemas.rows[0].n).toBe(0);
    } finally {
      catalogClient.release();
      await isolatedPool.end();
      await isolated.stop();
    }
  }, 120000);

  it("fails before dependent Unit 3 DDL when one named Unit 3 role is missing after a valid Unit 2 baseline", async () => {
    const isolated = await new PostgreSqlContainer(IMAGE).start();
    const isolatedPool = new Pool({
      connectionString: isolated.getConnectionUri(),
    });
    const bootstrapClient = await isolatedPool.connect();
    try {
      await provision(bootstrapClient);
      await applyUnit2Migrations(bootstrapClient);
      await bootstrapClient.query(
        "REVOKE fb_pre_scope_diagnostic_definer FROM fb_migration",
      );
      await bootstrapClient.query("DROP ROLE fb_pre_scope_diagnostic_definer");
    } finally {
      bootstrapClient.release();
    }
    const applyClient = await isolatedPool.connect();
    try {
      await expect(applyUnit3Migrations(applyClient)).rejects.toThrow(
        /FB_UNIT3_ROLE_PRECONDITION_MISSING:fb_pre_scope_diagnostic_definer/,
      );
      await applyClient.query("ROLLBACK");
    } finally {
      applyClient.release();
    }
    const catalogClient = await isolatedPool.connect();
    try {
      const schemas = await catalogClient.query(
        "SELECT count(*)::int AS n FROM pg_namespace WHERE nspname IN ('freebyrd_configuration_authority','freebyrd_canonical_lifecycle','freebyrd_platform_control','freebyrd_pre_scope_diagnostic','freebyrd_policy_action')",
      );
      expect(schemas.rows[0].n).toBe(0);
    } finally {
      catalogClient.release();
      await isolatedPool.end();
      await isolated.stop();
    }
  }, 120000);

  it("proves metadata and direct-table denial separately from the policy definer's restrictive canonical port", async () => {
    const before = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_control.unit3_migration_metadata",
    );
    const catalog = await pool.query(
      "SELECT has_table_privilege('fb_configuration_authority_definer','freebyrd_control.unit3_migration_metadata','INSERT') AS metadata_insert,has_table_privilege('fb_configuration_authority_definer','freebyrd_control.unit3_migration_metadata','SELECT') AS metadata_select,has_table_privilege('fb_policy_action_definer','freebyrd_configuration_authority.authority_assignment','SELECT') AS policy_assignment_select,has_table_privilege('fb_policy_action_definer','freebyrd_configuration_authority.authority_assignment','INSERT') AS policy_assignment_insert,has_function_privilege('fb_policy_action_definer','freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(uuid,uuid,uuid)','EXECUTE') AS policy_canonical_execute,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='freebyrd_control' AND c.relname='unit3_migration_metadata'",
    );
    expect(catalog.rows).toEqual([
      expect.objectContaining({
        metadata_insert: false,
        metadata_select: false,
        policy_assignment_select: false,
        policy_assignment_insert: false,
        policy_canonical_execute: true,
        relrowsecurity: true,
        relforcerowsecurity: true,
      }),
    ]);
    await expect42501(
      "fb_configuration_authority_definer",
      "INSERT INTO freebyrd_control.unit3_migration_metadata(migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner) VALUES ('999999999999','x','x',1,'x','x','x','x','x','x')",
    );
    await expect42501(
      "fb_policy_action_definer",
      "INSERT INTO freebyrd_configuration_authority.authority_assignment(authority_assignment_id,tenant_id,principal_id,authority_code,assignment_origin,source_reference_hash,evidence_reference_hash,bootstrap_audit_reference_kind,bootstrap_audit_reference_hash,is_synthetic,effective_from,schema_version) VALUES ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','CONFIGURATION_DRAFTER','OWNER_DRAFTER_ASSIGNMENT','a','a',NULL,NULL,true,clock_timestamp(),1)",
    );
    await expect42501(
      "fb_api_runtime",
      "SELECT * FROM freebyrd_configuration_authority.authority_assignment",
    );
    await expect42501(
      "fb_worker_runtime",
      "SELECT freebyrd_platform_control.read_current_platform_restriction_v1()",
    );
    await expect42501(
      "fb_api_runtime",
      "SELECT freebyrd_canonical_lifecycle.assert_active_platform_root_v1()",
    );
    await expect42501(
      "fb_api_runtime",
      "SELECT freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1('00000000-0000-4000-8000-000000000001',NULL,'00000000-0000-4000-8000-000000000002')",
    );
    const policyClient = await pool.connect();
    try {
      const tenant = randomUUID();
      const principal = randomUUID();
      await scoped(policyClient, "fb_policy_action_definer", tenant, principal);
      const error = await policyClient
        .query(
          "SELECT freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1($1,NULL,$2)",
          [randomUUID(), principal],
        )
        .then(
          () => undefined,
          (reason: unknown) => reason as { code?: string; message?: string },
        );
      expect(error).toEqual(
        expect.objectContaining({
          code: "P0001",
          message: "FB_CANONICAL_SCOPE_CROSS_TENANT",
        }),
      );
    } finally {
      await finish(policyClient, false);
    }
    const after = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_control.unit3_migration_metadata",
    );
    expect(after.rows).toEqual(before.rows);
  });

  it("uses migration-role RLS for platform bootstrap and restores tenant context after root reads", async () => {
    const migrationClient = await pool.connect();
    try {
      const priorContext = await migrationClient.query(
        "SELECT current_setting('app.tenant_id',true) AS tenant_id",
      );
      const priorTenantId = priorContext.rows[0].tenant_id;
      await migrationClient.query("BEGIN");
      await migrationClient.query("SET ROLE fb_migration");
      await migrationClient.query(
        "SELECT set_config('app.tenant_id',$1,true)",
        [platformTenant],
      );
      const context = await migrationClient.query(
        "SELECT session_user,current_user,current_setting('app.tenant_id',true) AS tenant_id,has_table_privilege(current_user,'freebyrd_tenant_location.tenant','INSERT') AS can_insert,row_security_active('freebyrd_tenant_location.tenant'::regclass) AS rls_active",
      );
      expect(context.rows).toEqual([
        expect.objectContaining({
          current_user: "fb_migration",
          tenant_id: platformTenant,
          can_insert: true,
          rls_active: true,
        }),
      ]);
      await migrationClient.query("RESET ROLE");
      await migrationClient.query("COMMIT");
      const afterBootstrap = await migrationClient.query(
        "SELECT current_setting('app.tenant_id',true) AS tenant_id",
      );
      expect(afterBootstrap.rows[0].tenant_id).toBe(priorTenantId);
      expect(afterBootstrap.rows[0].tenant_id).not.toBe(platformTenant);
    } finally {
      migrationClient.release();
    }

    const tenantA = randomUUID();
    const readClient = await pool.connect();
    try {
      await scoped(
        readClient,
        "fb_platform_control_definer",
        tenantA,
        randomUUID(),
      );
      const before = await readClient.query(
        "SELECT current_setting('app.tenant_id',true) AS tenant_id",
      );
      const read = await readClient.query(
        "SELECT state FROM freebyrd_platform_control.read_current_platform_restriction_v1()",
      );
      const after = await readClient.query(
        "SELECT current_setting('app.tenant_id',true) AS tenant_id",
      );
      expect(read.rows[0].state).toBe("KNOWN_UNRESTRICTED");
      expect(before.rows[0].tenant_id).toBe(tenantA);
      expect(after.rows[0].tenant_id).toBe(tenantA);
    } finally {
      await finish(readClient, false);
    }

    const configurationReadClient = await pool.connect();
    try {
      const tenantB = randomUUID();
      await scoped(
        configurationReadClient,
        "fb_configuration_authority_definer",
        tenantB,
        randomUUID(),
      );
      const before = await configurationReadClient.query(
        "SELECT current_setting('app.tenant_id',true) AS tenant_id",
      );
      const read = await configurationReadClient.query(
        "SELECT state FROM freebyrd_platform_control.read_current_platform_restriction_v1()",
      );
      const after = await configurationReadClient.query(
        "SELECT current_setting('app.tenant_id',true) AS tenant_id",
      );
      expect(read.rows).toEqual([{ state: "KNOWN_UNRESTRICTED" }]);
      expect(before.rows[0].tenant_id).toBe(tenantB);
      expect(after.rows[0].tenant_id).toBe(tenantB);
    } finally {
      await finish(configurationReadClient, false);
    }
  });

  it("limits Unit 2 FK REFERENCES to approved columns with no table-wide grant", async () => {
    expect(unit2AclBefore).toEqual([]);
    expect(unit2AclCatalogBefore).toEqual([]);
    const after = await captureUnit2Acl(pool);
    const catalogAfter = await captureUnit2AclCatalog(pool);
    const tableReferences = after.filter(
      (row) => row.acl_level === "table" && row.privilege_type === "REFERENCES",
    );
    const columnReferences = after
      .filter(
        (row) =>
          row.acl_level === "column" && row.privilege_type === "REFERENCES",
      )
      .map(
        (row) =>
          `${row.grantee}|${row.table_schema}|${row.table_name}|${row.column_name}`,
      );
    expect(tableReferences).toEqual([]);
    expect(columnReferences).toEqual([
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
    ]);
    expect(
      catalogAfter
        .filter((row) => row.acl_kind === "relacl")
        .map(
          (row) =>
            `${row.grantee}|${row.schema_name}|${row.table_name}|${row.privilege_type}`,
        ),
    ).toEqual([
      "fb_canonical_lifecycle_definer|freebyrd_identity_scope|principal|SELECT",
      "fb_canonical_lifecycle_definer|freebyrd_tenant_location|location|SELECT",
      "fb_canonical_lifecycle_definer|freebyrd_tenant_location|tenant|SELECT",
    ]);
    expect(
      catalogAfter
        .filter((row) => row.acl_kind === "attacl")
        .map(
          (row) =>
            `${row.grantee}|${row.schema_name}|${row.table_name}|${row.column_name}|${row.privilege_type}`,
        ),
    ).toEqual(columnReferences.map((row) => `${row}|REFERENCES`));
    const columnPrivilegeMatrix = await pool.query(
      "SELECT has_column_privilege('fb_configuration_authority_definer','freebyrd_tenant_location.tenant','tenant_id','REFERENCES') AS configuration_tenant_reference,has_column_privilege('fb_configuration_authority_definer','freebyrd_tenant_location.tenant','schema_version','REFERENCES') AS configuration_tenant_other,has_column_privilege('fb_platform_control_definer','freebyrd_tenant_location.tenant','tenant_id','REFERENCES') AS platform_tenant_reference,has_column_privilege('fb_platform_control_definer','freebyrd_tenant_location.tenant','schema_version','REFERENCES') AS platform_tenant_other,has_column_privilege('fb_policy_action_definer','freebyrd_identity_scope.principal','principal_id','REFERENCES') AS policy_principal_reference,has_column_privilege('fb_policy_action_definer','freebyrd_identity_scope.principal','lifecycle_status','REFERENCES') AS policy_principal_other",
    );
    expect(columnPrivilegeMatrix.rows).toEqual([
      {
        configuration_tenant_reference: true,
        configuration_tenant_other: false,
        platform_tenant_reference: true,
        platform_tenant_other: false,
        policy_principal_reference: true,
        policy_principal_other: false,
      },
    ]);
    process.stdout.write(
      `U3_S2_UNIT2_ACL_DELTA=${JSON.stringify({ before: unit2AclBefore, after, catalogBefore: unit2AclCatalogBefore, catalogAfter })}\n`,
    );
    await expect42501(
      "fb_configuration_authority_definer",
      "SELECT * FROM freebyrd_tenant_location.tenant",
    );
    await expect42501(
      "fb_policy_action_definer",
      "INSERT INTO freebyrd_tenant_location.tenant(tenant_id,lifecycle_status,schema_version) VALUES ('00000000-0000-4000-8000-000000000001','ACTIVE',1)",
    );
  });

  it("requires null-safe transaction location equality before canonical lifecycle checks", async () => {
    const tenant = randomUUID();
    const principal = randomUUID();
    const location = randomUUID();
    const otherLocation = randomUUID();
    const seed = await pool.connect();
    try {
      await scoped(seed, "fb_api_runtime", tenant, principal, location);
      await seed.query(
        "INSERT INTO freebyrd_tenant_location.tenant(tenant_id,lifecycle_status,schema_version) VALUES($1,'ACTIVE',1)",
        [tenant],
      );
      await seed.query(
        "INSERT INTO freebyrd_tenant_location.location(tenant_id,location_id,lifecycle_status,schema_version) VALUES($1,$2,'ACTIVE',1)",
        [tenant, location],
      );
      await seed.query(
        "INSERT INTO freebyrd_identity_scope.principal(tenant_id,principal_id,lifecycle_status,schema_version) VALUES($1,$2,'ACTIVE',1)",
        [tenant, principal],
      );
      await finish(seed);
    } catch (error) {
      await finish(seed, false);
      throw error;
    }
    const matching = await pool.connect();
    try {
      await scoped(
        matching,
        "fb_configuration_authority_definer",
        tenant,
        principal,
        location,
      );
      await matching.query(
        "SELECT freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1($1,$2,$3)",
        [tenant, location, principal],
      );
      await finish(matching);
    } catch (error) {
      await finish(matching, false);
      throw error;
    }
    const nullScoped = await pool.connect();
    try {
      await scoped(
        nullScoped,
        "fb_configuration_authority_definer",
        tenant,
        principal,
      );
      await nullScoped.query(
        "SELECT freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1($1,NULL,$2)",
        [tenant, principal],
      );
      await finish(nullScoped);
    } catch (error) {
      await finish(nullScoped, false);
      throw error;
    }
    const mismatch = await pool.connect();
    try {
      await scoped(
        mismatch,
        "fb_configuration_authority_definer",
        tenant,
        principal,
        location,
      );
      const error = await mismatch
        .query(
          "SELECT freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1($1,$2,$3)",
          [tenant, otherLocation, principal],
        )
        .then(
          () => undefined,
          (reason: unknown) => reason as { code?: string; message?: string },
        );
      expect(error?.code).toBe("P0001");
      expect(error?.message).toContain("FB_CANONICAL_SCOPE_LOCATION_MISMATCH");
    } finally {
      await finish(mismatch, false);
    }
  });

  it("returns typed UNKNOWN for root absence, root inactivity, and controlled read failure", async () => {
    const observed: Array<{ name: string; state: string }> = [];
    async function readUnknown(name: string) {
      const reader = await pool.connect();
      try {
        await scoped(
          reader,
          "fb_platform_control_definer",
          randomUUID(),
          randomUUID(),
        );
        const result = await reader.query(
          "SELECT state FROM freebyrd_platform_control.read_current_platform_restriction_v1()",
        );
        expect(result.rows).toEqual([{ state: "UNKNOWN" }]);
        observed.push({ name, state: result.rows[0].state });
        await finish(reader, false);
      } catch (error) {
        await finish(reader, false);
        throw error;
      }
    }
    async function mutation(sql: string) {
      const client = await pool.connect();
      try {
        await scoped(client, "fb_migration", platformTenant, randomUUID());
        await client.query(sql, [platformTenant]);
        await finish(client);
      } catch (error) {
        await finish(client, false);
        throw error;
      }
    }

    await mutation(
      "DELETE FROM freebyrd_tenant_location.tenant WHERE tenant_id=$1",
    );
    await readUnknown("root-absent");
    await mutation(
      "INSERT INTO freebyrd_tenant_location.tenant(tenant_id,lifecycle_status,schema_version) VALUES($1,'ACTIVE',1)",
    );

    await mutation(
      "UPDATE freebyrd_tenant_location.tenant SET lifecycle_status='INACTIVE' WHERE tenant_id=$1",
    );
    await readUnknown("root-inactive");
    await mutation(
      "UPDATE freebyrd_tenant_location.tenant SET lifecycle_status='ACTIVE' WHERE tenant_id=$1",
    );

    const fault = await pool.connect();
    try {
      await scoped(
        fault,
        "fb_platform_control_definer",
        randomUUID(),
        randomUUID(),
      );
      // Transaction-local controlled fault: no ACL change and the original table name is restored before commit.
      await fault.query(
        "ALTER TABLE freebyrd_platform_control.platform_restriction_revision RENAME TO platform_restriction_revision_root_fault",
      );
      const result = await fault.query(
        "SELECT state FROM freebyrd_platform_control.read_current_platform_restriction_v1()",
      );
      expect(result.rows).toEqual([{ state: "UNKNOWN" }]);
      observed.push({
        name: "controlled-query-failure",
        state: result.rows[0].state,
      });
      await fault.query(
        "ALTER TABLE freebyrd_platform_control.platform_restriction_revision_root_fault RENAME TO platform_restriction_revision",
      );
      const definition = await fault.query(
        "SELECT pg_get_functiondef('freebyrd_platform_control.read_current_platform_restriction_v1()'::regprocedure) AS definition",
      );
      expect(definition.rows[0].definition).toContain(
        "WHEN serialization_failure OR deadlock_detected OR lock_not_available OR query_canceled THEN",
      );
      await finish(fault);
    } catch (error) {
      await finish(fault, false);
      throw error;
    }
    process.stdout.write(
      `U3_S2_ROOT_READ_FAILURE_EVIDENCE=${JSON.stringify(observed)}\\n`,
    );
  });

  it("returns platform state only for complete D5 chains and fails closed on malformed chain data", async () => {
    const actorA = { principalId: randomUUID(), assignmentId: randomUUID() };
    const actorB = { principalId: randomUUID(), assignmentId: randomUUID() };
    const principalSeed = await pool.connect();
    try {
      await scoped(
        principalSeed,
        "fb_api_runtime",
        platformTenant,
        actorA.principalId,
      );
      await principalSeed.query(
        "INSERT INTO freebyrd_identity_scope.principal(tenant_id,principal_id,lifecycle_status,schema_version) VALUES($1,$2,'ACTIVE',1),($1,$3,'ACTIVE',1)",
        [platformTenant, actorA.principalId, actorB.principalId],
      );
      await finish(principalSeed);
    } catch (error) {
      await finish(principalSeed, false);
      throw error;
    }
    const assignmentSeed = await pool.connect();
    try {
      await scoped(
        assignmentSeed,
        "fb_configuration_authority_definer",
        platformTenant,
        actorA.principalId,
      );
      for (const actor of [actorA, actorB]) {
        await assignmentSeed.query(
          "INSERT INTO freebyrd_configuration_authority.authority_assignment(authority_assignment_id,tenant_id,principal_id,authority_code,assignment_origin,source_reference_hash,evidence_reference_hash,bootstrap_audit_reference_kind,bootstrap_audit_reference_hash,is_synthetic,effective_from,schema_version) VALUES($1,$2,$3,'PLATFORM_RESTRICTION_OWNER','EXTERNAL_BOOTSTRAP',$4,$4,'SYNTHETIC_TEST_FIXTURE',$4,true,clock_timestamp(),1)",
          [actor.assignmentId, platformTenant, actor.principalId, hash],
        );
        await assignmentSeed.query(
          "INSERT INTO freebyrd_configuration_authority.authority_assignment_event(authority_assignment_event_id,tenant_id,authority_assignment_id,event_sequence,event_type,actor_principal_id,actor_assignment_id,reason_code,evidence_reference_hash,event_payload_hash,schema_version) VALUES($1,$2,$3,1,'BOOTSTRAPPED',NULL,NULL,'SYNTHETIC_BOOTSTRAP',$4,$4,1)",
          [randomUUID(), platformTenant, actor.assignmentId, hash],
        );
      }
      await finish(assignmentSeed);
    } catch (error) {
      await finish(assignmentSeed, false);
      throw error;
    }

    const platformSeed = await pool.connect();
    const observed: Array<{ name: string; state: string }> = [];
    try {
      await scoped(
        platformSeed,
        "fb_platform_control_definer",
        platformTenant,
        actorA.principalId,
      );
      async function addCase(
        name: string,
        epoch: number,
        events: Array<{
          sequence: number;
          type: string;
          actor: typeof actorA;
          confirmation: string | null;
        }>,
        expected: string,
      ) {
        const revisionId = randomUUID();
        await platformSeed.query(
          "INSERT INTO freebyrd_platform_control.platform_restriction_revision(platform_restriction_revision_id,tenant_id,restriction_category,restriction_reason_code,source_reference_hash,release_condition_code,restriction_epoch,revision_number,created_by_principal_id,created_by_assignment_id,canonical_payload_hash,effective_from,schema_version) VALUES($1,$2,'ALL_F2_CONTROLLED_ACTIONS','SYNTHETIC_D5',$3,'SYNTHETIC_D5',$4,$4,$5,$6,$3,clock_timestamp(),1)",
          [
            revisionId,
            platformTenant,
            hash,
            epoch,
            actorA.principalId,
            actorA.assignmentId,
          ],
        );
        for (const event of events) {
          // M106 reserves platform replay hashes globally per column; each direct fixture
          // event has distinct synthetic primary/confirmation hashes without changing its chain shape.
          const eventHash = randomUUID().replaceAll("-", "").repeat(2);
          const confirmationHash =
            event.confirmation === null
              ? null
              : randomUUID().replaceAll("-", "").repeat(2);
          await platformSeed.query(
            "INSERT INTO freebyrd_platform_control.platform_restriction_event(platform_restriction_event_id,tenant_id,platform_restriction_revision_id,event_sequence,event_type,actor_principal_id,actor_assignment_id,reason_code,evidence_reference_hash,secondary_confirmation_hash,event_payload_hash,schema_version) VALUES($1,$2,$3,$4,$5,$6,$7,'SYNTHETIC_D5',$8,$9,$8,1)",
            [
              randomUUID(),
              platformTenant,
              revisionId,
              event.sequence,
              event.type,
              event.actor.principalId,
              event.actor.assignmentId,
              eventHash,
              confirmationHash,
            ],
          );
        }
        const read = await platformSeed.query(
          "SELECT state FROM freebyrd_platform_control.read_current_platform_restriction_v1()",
        );
        expect(read.rows).toEqual([{ state: expected }]);
        observed.push({ name, state: read.rows[0].state });
      }
      await addCase(
        "valid-published",
        1,
        [{ sequence: 1, type: "PUBLISHED", actor: actorA, confirmation: null }],
        "ACTIVE",
      );
      await addCase(
        "valid-requested",
        2,
        [
          { sequence: 1, type: "PUBLISHED", actor: actorA, confirmation: null },
          {
            sequence: 2,
            type: "RELEASE_REQUESTED",
            actor: actorA,
            confirmation: null,
          },
        ],
        "ACTIVE",
      );
      await addCase(
        "valid-confirmed",
        3,
        [
          { sequence: 1, type: "PUBLISHED", actor: actorA, confirmation: null },
          {
            sequence: 2,
            type: "RELEASE_REQUESTED",
            actor: actorA,
            confirmation: null,
          },
          {
            sequence: 3,
            type: "RELEASE_CONFIRMED",
            actor: actorA,
            confirmation: hash,
          },
        ],
        "RELEASED",
      );
      await addCase("missing-event", 4, [], "UNKNOWN");
      await addCase(
        "orphan-request",
        5,
        [
          {
            sequence: 2,
            type: "RELEASE_REQUESTED",
            actor: actorA,
            confirmation: null,
          },
        ],
        "UNKNOWN",
      );
      await addCase(
        "orphan-confirmation",
        6,
        [
          {
            sequence: 3,
            type: "RELEASE_CONFIRMED",
            actor: actorA,
            confirmation: hash,
          },
        ],
        "UNKNOWN",
      );
      await addCase(
        "gap-confirmation",
        7,
        [
          { sequence: 1, type: "PUBLISHED", actor: actorA, confirmation: null },
          {
            sequence: 3,
            type: "RELEASE_CONFIRMED",
            actor: actorA,
            confirmation: hash,
          },
        ],
        "UNKNOWN",
      );
      await addCase(
        "wrong-sequence-type",
        8,
        [
          {
            sequence: 1,
            type: "RELEASE_REQUESTED",
            actor: actorA,
            confirmation: null,
          },
        ],
        "UNKNOWN",
      );
      await addCase(
        "unsupported-sequence",
        9,
        [{ sequence: 4, type: "PUBLISHED", actor: actorA, confirmation: null }],
        "UNKNOWN",
      );
      await addCase(
        "confirmation-actor-pair-mismatch",
        10,
        [
          { sequence: 1, type: "PUBLISHED", actor: actorA, confirmation: null },
          {
            sequence: 2,
            type: "RELEASE_REQUESTED",
            actor: actorA,
            confirmation: null,
          },
          {
            sequence: 3,
            type: "RELEASE_CONFIRMED",
            actor: actorB,
            confirmation: hash,
          },
        ],
        "UNKNOWN",
      );
      await addCase(
        "confirmation-hash-missing",
        11,
        [
          { sequence: 1, type: "PUBLISHED", actor: actorA, confirmation: null },
          {
            sequence: 2,
            type: "RELEASE_REQUESTED",
            actor: actorA,
            confirmation: null,
          },
          {
            sequence: 3,
            type: "RELEASE_CONFIRMED",
            actor: actorA,
            confirmation: null,
          },
        ],
        "UNKNOWN",
      );
      process.stdout.write(
        `U3_S2_PLATFORM_CHAIN_EVIDENCE=${JSON.stringify(observed)}\\n`,
      );
      await finish(platformSeed);
    } catch (error) {
      await finish(platformSeed, false);
      throw error;
    }
  });

  it("exposes only exact completed platform mutators and permits trusted-clock diagnostic purge", async () => {
    const platformFunctions = await pool.query(
      "SELECT p.proname,pg_get_function_identity_arguments(p.oid) AS function_arguments,has_function_privilege('fb_platform_control_runtime',p.oid,'EXECUTE') AS platform_runtime_execute FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='freebyrd_platform_control' ORDER BY p.proname",
    );
    expect(
      platformFunctions.rows.some((row) =>
        [
          "publish_platform_restriction_v1",
          "release_platform_restriction_v1",
        ].includes(row.proname),
      ),
    ).toBe(true);
    expect(
      platformFunctions.rows
        .filter((row) => row.platform_runtime_execute)
        .map((row) => row.proname)
        .sort(),
    ).toEqual([
      "publish_platform_restriction_v1",
      "release_platform_restriction_v1",
    ]);
    const freshId = randomUUID();
    const expiredId = randomUUID();
    const diagnostic = await pool.connect();
    try {
      await scoped(
        diagnostic,
        "fb_pre_scope_diagnostic_runtime",
        randomUUID(),
        randomUUID(),
      );
      for (const [id, receivedAt] of [
        [freshId, new Date().toISOString()],
        [expiredId, "2000-01-01T00:00:00Z"],
      ]) {
        await diagnostic.query(
          "SELECT freebyrd_pre_scope_diagnostic.record_pre_scope_diagnostic_v1($1,$2,$3,$4,$5,$6,$7,$8)",
          [
            id,
            randomUUID(),
            hash,
            "API_REQUEST",
            receivedAt,
            "UNKNOWN_TENANT",
            "QUARANTINE",
            null,
          ],
        );
      }
      await finish(diagnostic);
    } catch (error) {
      await finish(diagnostic, false);
      throw error;
    }
    const purge = await pool.connect();
    try {
      await scoped(
        purge,
        "fb_pre_scope_retention_runtime",
        randomUUID(),
        randomUUID(),
      );
      const result = await purge.query(
        "SELECT freebyrd_pre_scope_diagnostic.purge_expired_pre_scope_diagnostics_v1() AS deleted",
      );
      expect(result.rows).toEqual([{ deleted: 1 }]);
      await finish(purge);
    } catch (error) {
      await finish(purge, false);
      throw error;
    }
    const remaining = await pool.query(
      "SELECT pre_scope_diagnostic_id FROM freebyrd_pre_scope_diagnostic.pre_scope_diagnostic WHERE pre_scope_diagnostic_id=ANY($1::uuid[]) ORDER BY pre_scope_diagnostic_id",
      [[freshId, expiredId]],
    );
    expect(remaining.rows).toEqual([{ pre_scope_diagnostic_id: freshId }]);
    const idempotent = await pool.connect();
    try {
      await scoped(
        idempotent,
        "fb_pre_scope_retention_runtime",
        randomUUID(),
        randomUUID(),
      );
      const result = await idempotent.query(
        "SELECT freebyrd_pre_scope_diagnostic.purge_expired_pre_scope_diagnostics_v1() AS deleted",
      );
      expect(result.rows).toEqual([{ deleted: 0 }]);
      await finish(idempotent);
    } catch (error) {
      await finish(idempotent, false);
      throw error;
    }
    const futureClockAttempt = await pool.connect();
    try {
      await scoped(
        futureClockAttempt,
        "fb_pre_scope_retention_runtime",
        randomUUID(),
        randomUUID(),
      );
      const error = await futureClockAttempt
        .query(
          "SELECT freebyrd_pre_scope_diagnostic.purge_expired_pre_scope_diagnostics_v1(clock_timestamp() + interval '100 years')",
        )
        .then(
          () => undefined,
          (reason: unknown) => reason as { code?: string },
        );
      expect(error?.code).toBe("42883");
    } finally {
      await finish(futureClockAttempt, false);
    }
    await expect42501(
      "fb_pre_scope_retention_runtime",
      "SELECT * FROM freebyrd_pre_scope_diagnostic.pre_scope_diagnostic",
    );
  });

  it("enforces platform root shape and minimal diagnostic retention foundation", async () => {
    const rootRow = await pool.query(
      "SELECT tenant_id,lifecycle_status,schema_version FROM freebyrd_tenant_location.tenant WHERE tenant_id=$1",
      [platformTenant],
    );
    expect(rootRow.rows).toEqual([
      {
        tenant_id: platformTenant,
        lifecycle_status: "ACTIVE",
        schema_version: 1,
      },
    ]);
    const client = await pool.connect();
    const correlation = randomUUID();
    const diagnosticId = randomUUID();
    try {
      await scoped(
        client,
        "fb_pre_scope_diagnostic_runtime",
        randomUUID(),
        randomUUID(),
      );
      await client.query(
        "SELECT freebyrd_pre_scope_diagnostic.record_pre_scope_diagnostic_v1($1,$2,$3,$4,$5,$6,$7,$8)",
        [
          diagnosticId,
          correlation,
          hash,
          "API_REQUEST",
          "2026-09-30T23:59:59Z",
          "UNKNOWN_TENANT",
          "QUARANTINE",
          null,
        ],
      );
      await finish(client);
    } catch (error) {
      await finish(client, false);
      throw error;
    }
    const expiry = await pool.query(
      "SELECT expires_at FROM freebyrd_pre_scope_diagnostic.pre_scope_diagnostic WHERE pre_scope_diagnostic_id=$1",
      [diagnosticId],
    );
    expect(new Date(expiry.rows[0].expires_at).toISOString()).toBe(
      "2026-10-30T00:00:00.000Z",
    );
    await expect42501(
      "fb_api_runtime",
      "SELECT * FROM freebyrd_pre_scope_diagnostic.pre_scope_diagnostic",
    );
  });
  // S3_EXECUTABLE_RUNTIME_COVERAGE_V2
  it("pins V1.1 constraint and the exact external M104/M105/M106 function catalog", async () => {
    const constraint = await pool.query(
      "SELECT pg_get_constraintdef(con.oid) AS definition FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='freebyrd_configuration_authority' AND c.relname='authority_assignment' AND con.conname='authority_assignment_bootstrap_audit_ck'",
    );
    expect(constraint.rows).toHaveLength(1);
    expect(constraint.rows[0].definition).toContain("OWNER_DRAFTER_ASSIGNMENT");
    expect(constraint.rows[0].definition).toContain(
      "bootstrap_audit_reference_kind IS NULL",
    );
    expect(constraint.rows[0].definition).toContain(
      "bootstrap_audit_reference_hash IS NULL",
    );
    expect(constraint.rows[0].definition).toContain(
      "EXTERNAL_AUTHORITATIVE_ONBOARDING_AUDIT",
    );
    expect(constraint.rows[0].definition).toContain("SYNTHETIC_TEST_FIXTURE");

    const functions = await pool.query(
      "SELECT n.nspname AS schema_name,p.proname,p.pronargs,p.pronargdefaults,p.proargnames,pg_get_function_identity_arguments(p.oid) AS args,pg_get_function_result(p.oid) AS result,pg_get_userbyid(p.proowner) AS owner,p.prosecdef,p.proconfig,has_function_privilege('public',p.oid,'EXECUTE') AS public_execute,has_function_privilege('fb_api_runtime',p.oid,'EXECUTE') AS api_execute,has_function_privilege('fb_platform_control_runtime',p.oid,'EXECUTE') AS platform_execute FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE (n.nspname,p.proname) IN (('freebyrd_configuration_authority','create_configuration_draft_v1'),('freebyrd_configuration_authority','append_configuration_drafter_assignment_v1'),('freebyrd_configuration_authority','revoke_configuration_drafter_assignment_v1'),('freebyrd_configuration_authority','transition_configuration_state_v1'),('freebyrd_policy_action','persist_policy_decision_with_audit_v1'),('freebyrd_platform_control','publish_platform_restriction_v1'),('freebyrd_platform_control','release_platform_restriction_v1')) ORDER BY n.nspname,p.proname",
    );
    expect(functions.rows).toHaveLength(7);
    if (process.env.FREEBYRD_UNIT3_MIGRATION_DIAGNOSTICS === "1")
      process.stdout.write(
        `U3_FUNCTION_CATALOG_ACTUAL=${JSON.stringify(functions.rows)}\n`,
      );
    const expected = new Map([
      [
        "freebyrd_configuration_authority|append_configuration_drafter_assignment_v1",
        [
          15,
          "fb_configuration_authority_definer",
          true,
          false,
          true,
          false,
          "uuid",
        ],
      ],
      [
        "freebyrd_configuration_authority|create_configuration_draft_v1",
        [
          17,
          "fb_configuration_authority_definer",
          true,
          false,
          true,
          false,
          "TABLE",
        ],
      ],
      [
        "freebyrd_configuration_authority|revoke_configuration_drafter_assignment_v1",
        [
          11,
          "fb_configuration_authority_definer",
          true,
          false,
          true,
          false,
          "uuid",
        ],
      ],
      [
        "freebyrd_configuration_authority|transition_configuration_state_v1",
        [
          16,
          "fb_configuration_authority_definer",
          true,
          false,
          true,
          false,
          "TABLE",
        ],
      ],
      [
        "freebyrd_policy_action|persist_policy_decision_with_audit_v1",
        [17, "fb_policy_action_definer", true, false, true, false, "TABLE"],
      ],
      [
        "freebyrd_platform_control|publish_platform_restriction_v1",
        [15, "fb_platform_control_definer", true, false, false, true, "TABLE"],
      ],
      [
        "freebyrd_platform_control|release_platform_restriction_v1",
        [12, "fb_platform_control_definer", true, false, false, true, "TABLE"],
      ],
    ]);
    for (const row of functions.rows) {
      const contract = expected.get(`${row.schema_name}|${row.proname}`);
      expect(contract).toBeDefined();
      expect(row.pronargs).toBe(contract?.[0]);
      expect(row.pronargdefaults).toBe(0);
      expect(row.owner).toBe(contract?.[1]);
      expect(row.prosecdef).toBe(contract?.[2]);
      expect(row.public_execute).toBe(contract?.[3]);
      expect(row.api_execute).toBe(contract?.[4]);
      expect(row.platform_execute).toBe(contract?.[5]);
      expect(row.proconfig).toEqual(
        expect.arrayContaining([expect.stringContaining("search_path=")]),
      );
      expect(row.proargnames.slice(0, row.pronargs)).toHaveLength(row.pronargs);
      expect(row.args).toContain("p_");
      expect(row.result).toContain(contract?.[6]);
    }
    const acl = await pool.query(
      "SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,has_table_privilege('fb_api_runtime',c.oid,'SELECT') AS api_select,has_table_privilege('fb_api_runtime',c.oid,'INSERT') AS api_insert,has_table_privilege('fb_platform_control_runtime',c.oid,'SELECT') AS platform_select,has_table_privilege('fb_platform_control_runtime',c.oid,'INSERT') AS platform_insert FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE (n.nspname,c.relname) IN (('freebyrd_configuration_authority','authority_assignment'),('freebyrd_configuration_authority','configuration_revision'),('freebyrd_configuration_authority','configuration_state_event'),('freebyrd_policy_action','policy_decision'),('freebyrd_platform_control','platform_restriction_revision'),('freebyrd_platform_control','platform_restriction_event')) ORDER BY c.relname",
    );
    expect(acl.rows).toHaveLength(6);
    expect(
      acl.rows.every(
        (row) =>
          row.relrowsecurity &&
          row.relforcerowsecurity &&
          !row.api_select &&
          !row.api_insert &&
          !row.platform_select &&
          !row.platform_insert,
      ),
    ).toBe(true);
    const policySchemaAcl = await pool.query(
      "SELECT pg_get_userbyid(n.nspowner) AS owner,grantee.rolname AS grantee,a.privilege_type,a.is_grantable FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a JOIN pg_roles grantee ON grantee.oid=a.grantee WHERE n.nspname='freebyrd_policy_action' ORDER BY grantee.rolname,a.privilege_type",
    );
    expect(policySchemaAcl.rows).toEqual([
      {
        owner: "fb_migration",
        grantee: "fb_api_runtime",
        privilege_type: "USAGE",
        is_grantable: false,
      },
      {
        owner: "fb_migration",
        grantee: "fb_migration",
        privilege_type: "CREATE",
        is_grantable: false,
      },
      {
        owner: "fb_migration",
        grantee: "fb_migration",
        privilege_type: "USAGE",
        is_grantable: false,
      },
      {
        owner: "fb_migration",
        grantee: "fb_policy_action_definer",
        privilege_type: "CREATE",
        is_grantable: false,
      },
      {
        owner: "fb_migration",
        grantee: "fb_policy_action_definer",
        privilege_type: "USAGE",
        is_grantable: false,
      },
    ]);
    const policySchemaPrivileges = await pool.query(
      "SELECT has_schema_privilege('fb_api_runtime','freebyrd_policy_action','USAGE') AS api_usage,has_schema_privilege('fb_api_runtime','freebyrd_policy_action','CREATE') AS api_create,has_schema_privilege('public','freebyrd_policy_action','USAGE') AS public_usage,has_schema_privilege('fb_platform_control_runtime','freebyrd_policy_action','USAGE') AS platform_runtime_usage,has_schema_privilege('fb_worker_runtime','freebyrd_policy_action','USAGE') AS worker_runtime_usage",
    );
    expect(policySchemaPrivileges.rows).toEqual([
      {
        api_usage: true,
        api_create: false,
        public_usage: false,
        platform_runtime_usage: false,
        worker_runtime_usage: false,
      },
    ]);
    if (process.env.FREEBYRD_UNIT3_MIGRATION_DIAGNOSTICS === "1")
      process.stdout.write(
        `U3_POLICY_SCHEMA_ACL_ACTUAL=${JSON.stringify({ rows: policySchemaAcl.rows, privileges: policySchemaPrivileges.rows[0] })}
`,
      );
    await expect42501(
      "fb_api_runtime",
      "SELECT * FROM freebyrd_policy_action.policy_decision",
    );

    const policyReferences = await pool.query(
      "SELECT att.attname,a.is_grantable FROM pg_attribute att JOIN pg_class c ON c.oid=att.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(att.attacl) a JOIN pg_roles r ON r.oid=a.grantee WHERE n.nspname='freebyrd_configuration_authority' AND c.relname='authority_assignment' AND r.rolname='fb_policy_action_definer' AND a.privilege_type='REFERENCES' ORDER BY att.attname",
    );
    expect(policyReferences.rows).toEqual([
      { attname: "authority_assignment_id", is_grantable: false },
      { attname: "principal_id", is_grantable: false },
      { attname: "tenant_id", is_grantable: false },
    ]);
  });

  it("executes owner and DRAFTER drafts, then proves V1.1 branches, M104 replay and audit rollback", async () => {
    const tenantId = randomUUID();
    const ownerPrincipalId = randomUUID();
    const ownerAssignmentId = randomUUID();
    const drafterPrincipalId = randomUUID();
    const drafterAssignmentId = randomUUID();
    const nonSyntheticPrincipalId = randomUUID();
    const nonSyntheticAssignmentId = randomUUID();
    const rollbackDrafterPrincipalId = randomUUID();
    const hex = () => randomUUID().replaceAll("-", "").repeat(2);
    const reset = await pool.connect();
    try {
      await scoped(
        reset,
        "fb_platform_control_definer",
        platformTenant,
        ownerPrincipalId,
      );
      await reset.query(
        "DELETE FROM freebyrd_platform_control.platform_restriction_event",
      );
      await reset.query(
        "DELETE FROM freebyrd_platform_control.platform_restriction_revision",
      );
      await finish(reset);
    } catch (error) {
      await finish(reset, false);
      throw error;
    }
    const seed = await pool.connect();
    try {
      await scoped(seed, "fb_api_runtime", tenantId, ownerPrincipalId);
      await seed.query(
        "INSERT INTO freebyrd_tenant_location.tenant(tenant_id,lifecycle_status,schema_version) VALUES($1,'ACTIVE',1)",
        [tenantId],
      );
      await seed.query(
        "INSERT INTO freebyrd_identity_scope.principal(tenant_id,principal_id,lifecycle_status,schema_version) VALUES($1,$2,'ACTIVE',1),($1,$3,'ACTIVE',1),($1,$4,'ACTIVE',1),($1,$5,'ACTIVE',1)",
        [
          tenantId,
          ownerPrincipalId,
          drafterPrincipalId,
          nonSyntheticPrincipalId,
          rollbackDrafterPrincipalId,
        ],
      );
      await finish(seed);
    } catch (error) {
      await finish(seed, false);
      throw error;
    }
    const bootstrap = await pool.connect();
    try {
      await scoped(
        bootstrap,
        "fb_configuration_authority_definer",
        tenantId,
        ownerPrincipalId,
      );
      await bootstrap.query(
        "INSERT INTO freebyrd_configuration_authority.authority_assignment(authority_assignment_id,tenant_id,principal_id,authority_code,assignment_origin,source_reference_hash,evidence_reference_hash,bootstrap_audit_reference_kind,bootstrap_audit_reference_hash,is_synthetic,effective_from,schema_version) VALUES($1,$2,$3,'OWNER_EFFECTIVE_STATE','EXTERNAL_BOOTSTRAP',$4,$4,'SYNTHETIC_TEST_FIXTURE',$4,true,clock_timestamp(),1),($5,$2,$6,'CONFIGURATION_DRAFTER','OWNER_DRAFTER_ASSIGNMENT',$7,$7,NULL,NULL,false,clock_timestamp(),1)",
        [
          ownerAssignmentId,
          tenantId,
          ownerPrincipalId,
          hex(),
          nonSyntheticAssignmentId,
          nonSyntheticPrincipalId,
          hex(),
        ],
      );
      await bootstrap.query(
        "INSERT INTO freebyrd_configuration_authority.authority_assignment_event(authority_assignment_event_id,tenant_id,authority_assignment_id,event_sequence,event_type,actor_principal_id,actor_assignment_id,reason_code,evidence_reference_hash,event_payload_hash,schema_version) VALUES($1,$2,$3,1,'BOOTSTRAPPED',NULL,NULL,'SYNTHETIC_BOOTSTRAP',$4,$4,1),($5,$2,$6,1,'DRAFTER_ASSIGNED',$8,$3,'SYNTHETIC_FIXTURE',$7,$7,1)",
        [
          randomUUID(),
          tenantId,
          ownerAssignmentId,
          hex(),
          randomUUID(),
          nonSyntheticAssignmentId,
          hex(),
          ownerPrincipalId,
        ],
      );
      const branch = await bootstrap.query(
        "SELECT authority_assignment_id,is_synthetic,bootstrap_audit_reference_kind,bootstrap_audit_reference_hash FROM freebyrd_configuration_authority.authority_assignment WHERE authority_assignment_id=ANY($1::uuid[]) ORDER BY is_synthetic DESC",
        [[ownerAssignmentId, nonSyntheticAssignmentId]],
      );
      expect(branch.rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            authority_assignment_id: ownerAssignmentId,
            is_synthetic: true,
            bootstrap_audit_reference_kind: "SYNTHETIC_TEST_FIXTURE",
          }),
          expect.objectContaining({
            authority_assignment_id: nonSyntheticAssignmentId,
            is_synthetic: false,
            bootstrap_audit_reference_kind: null,
            bootstrap_audit_reference_hash: null,
          }),
        ]),
      );
      await bootstrap.query("SAVEPOINT malformed_owner_drafter");
      const malformed = await bootstrap
        .query(
          "INSERT INTO freebyrd_configuration_authority.authority_assignment(authority_assignment_id,tenant_id,principal_id,authority_code,assignment_origin,source_reference_hash,evidence_reference_hash,bootstrap_audit_reference_kind,bootstrap_audit_reference_hash,is_synthetic,effective_from,schema_version) VALUES($1,$2,$3,'CONFIGURATION_DRAFTER','OWNER_DRAFTER_ASSIGNMENT',$4,$4,'WRONG',$4,true,clock_timestamp(),1)",
          [randomUUID(), tenantId, drafterPrincipalId, hex()],
        )
        .then(
          () => undefined,
          (reason: unknown) => reason as { code?: string },
        );
      expect(malformed?.code).toBe("23514");
      await bootstrap.query("ROLLBACK TO SAVEPOINT malformed_owner_drafter");
      await finish(bootstrap);
    } catch (error) {
      await finish(bootstrap, false);
      throw error;
    }

    async function createDraft(
      actorPrincipalId: string,
      actorAssignmentId: string,
      replayHash: string,
      mutate?: (args: unknown[], correlationId: string) => void,
      locationId: string | null = null,
      parentConfigurationRevisionId: string | null = null,
    ) {
      const client = await pool.connect();
      try {
        const correlationId = await scoped(
          client,
          "fb_api_runtime",
          tenantId,
          actorPrincipalId,
          locationId ?? undefined,
        );
        const args: unknown[] = [
          randomUUID(),
          randomUUID(),
          randomUUID(),
          tenantId,
          actorPrincipalId,
          actorAssignmentId,
          correlationId,
          hex(),
          hex(),
          replayHash,
          locationId,
          parentConfigurationRevisionId,
        ];
        mutate?.(args, correlationId);
        const result = await client.query(
          "SELECT * FROM freebyrd_configuration_authority.create_configuration_draft_v1($1,$2,$3,$4,$11,$5,$6,$7,$12,$8,$9,clock_timestamp(),NULL,'SYNTHETIC_DRAFT',$10,clock_timestamp(),true)",
          args,
        );
        await finish(client);
        return result;
      } catch (error) {
        await finish(client, false);
        throw error;
      }
    }

    const ownerReplay = hex();
    const ownerDraft = await createDraft(
      ownerPrincipalId,
      ownerAssignmentId,
      ownerReplay,
    );
    const ownerDraftId = ownerDraft.rows[0].configuration_revision_id as string;
    const ownerStateId = ownerDraft.rows[0]
      .configuration_state_event_id as string;
    expect(ownerDraft.rows[0]).toEqual(
      expect.objectContaining({
        revision_number: "1",
        platform_control_state: "KNOWN_UNRESTRICTED",
      }),
    );
    const ownerEvidence = await pool.query(
      "SELECT e.event_sequence,e.from_state,e.to_state,e.actor_principal_id,e.actor_assignment_id,e.evidence_reference_hash,a.audit_event_id FROM freebyrd_configuration_authority.configuration_state_event e JOIN freebyrd_evidence_audit.audit_event a ON a.object_id=e.configuration_state_event_id WHERE e.configuration_state_event_id=$1",
      [ownerStateId],
    );
    expect(ownerEvidence.rows).toEqual([
      expect.objectContaining({
        event_sequence: "1",
        from_state: null,
        to_state: "DRAFT",
        actor_principal_id: ownerPrincipalId,
        actor_assignment_id: ownerAssignmentId,
        evidence_reference_hash: ownerReplay,
      }),
    ]);
    // S3 transition confirmations are deferred/rejected before mutation; this controlled
    // immutable fixture proves the active draft port rejects its primary candidate when it
    // equals a previously stored secondary confirmation value.
    const secondaryReplay = hex();
    const crossColumnSeed = await pool.connect();
    try {
      await scoped(
        crossColumnSeed,
        "fb_configuration_authority_definer",
        tenantId,
        ownerPrincipalId,
      );
      await crossColumnSeed.query(
        "INSERT INTO freebyrd_configuration_authority.configuration_state_event(configuration_state_event_id,tenant_id,scope_kind,scope_location_key,configuration_revision_id,event_sequence,from_state,to_state,transition_code,actor_principal_id,actor_assignment_id,reason_code,evidence_reference_hash,secondary_confirmation_hash,state_payload_hash,schema_version) VALUES($1,$2,'TENANT','00000000-0000-0000-0000-000000000000',$3,2,'DRAFT','REVOKED','SYNTHETIC_FIXTURE',$4,$5,'SYNTHETIC_FIXTURE',$6,$7,$8,1)",
        [
          randomUUID(),
          tenantId,
          ownerDraftId,
          ownerPrincipalId,
          ownerAssignmentId,
          hex(),
          secondaryReplay,
          hex(),
        ],
      );
      await finish(crossColumnSeed);
    } catch (error) {
      await finish(crossColumnSeed, false);
      throw error;
    }
    const crossColumn = await createDraft(
      ownerPrincipalId,
      ownerAssignmentId,
      secondaryReplay,
    ).then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    expect(crossColumn).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_CONFIGURATION_REPLAY_REUSED",
      }),
    );

    const cleanupCrossColumnFixture = await pool.connect();
    try {
      await scoped(
        cleanupCrossColumnFixture,
        "fb_configuration_authority_definer",
        tenantId,
        ownerPrincipalId,
      );
      await cleanupCrossColumnFixture.query(
        "DELETE FROM freebyrd_configuration_authority.configuration_state_event WHERE tenant_id=$1 AND configuration_revision_id=$2 AND secondary_confirmation_hash=$3",
        [tenantId, ownerDraftId, secondaryReplay],
      );
      await finish(cleanupCrossColumnFixture);
    } catch (error) {
      await finish(cleanupCrossColumnFixture, false);
      throw error;
    }
    const append = await pool.connect();
    try {
      const correlationId = await scoped(
        append,
        "fb_api_runtime",
        tenantId,
        ownerPrincipalId,
      );
      await append.query(
        "SELECT freebyrd_configuration_authority.append_configuration_drafter_assignment_v1($1,$2,$3,$4,$5,$6,$7,$8,'SYNTHETIC_ASSIGN',$9,$10,clock_timestamp(),NULL,clock_timestamp(),true)",
        [
          drafterAssignmentId,
          randomUUID(),
          randomUUID(),
          tenantId,
          drafterPrincipalId,
          ownerPrincipalId,
          ownerAssignmentId,
          correlationId,
          hex(),
          hex(),
        ],
      );
      await finish(append);
    } catch (error) {
      await finish(append, false);
      throw error;
    }
    const drafterDraft = await createDraft(
      drafterPrincipalId,
      drafterAssignmentId,
      hex(),
    );
    expect(drafterDraft.rows[0].revision_number).toBe("2");
    const nonSyntheticBefore = await pool.query(
      "SELECT (SELECT count(*)::int FROM freebyrd_configuration_authority.configuration_revision WHERE tenant_id=$1) AS revisions,(SELECT count(*)::int FROM freebyrd_configuration_authority.configuration_state_event WHERE tenant_id=$1) AS state_events,(SELECT count(*)::int FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1) AS audit_events",
      [tenantId],
    );
    const nonSynthetic = await createDraft(
      nonSyntheticPrincipalId,
      nonSyntheticAssignmentId,
      hex(),
    ).then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    expect(nonSynthetic).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_CONFIGURATION_DRAFT_ACTOR_ASSIGNMENT_INVALID",
      }),
    );
    const directNonSyntheticPort = await pool.connect();
    try {
      await scoped(
        directNonSyntheticPort,
        "fb_policy_action_definer",
        tenantId,
        nonSyntheticPrincipalId,
      );
      const error = await directNonSyntheticPort
        .query(
          "SELECT freebyrd_configuration_authority.assert_active_assignment_v1($1,$2,$3,'CONFIGURATION_DRAFTER')",
          [tenantId, nonSyntheticAssignmentId, nonSyntheticPrincipalId],
        )
        .then(
          () => undefined,
          (reason: unknown) => reason as { code?: string; message?: string },
        );
      expect(error).toEqual(
        expect.objectContaining({
          code: "P0001",
          message: "FB_ASSIGNMENT_UNKNOWN_EXTERNAL_STATUS",
        }),
      );
    } finally {
      await finish(directNonSyntheticPort, false);
    }
    const nonSyntheticAfter = await pool.query(
      "SELECT (SELECT count(*)::int FROM freebyrd_configuration_authority.configuration_revision WHERE tenant_id=$1) AS revisions,(SELECT count(*)::int FROM freebyrd_configuration_authority.configuration_state_event WHERE tenant_id=$1) AS state_events,(SELECT count(*)::int FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1) AS audit_events",
      [tenantId],
    );
    expect(nonSyntheticAfter.rows).toEqual(nonSyntheticBefore.rows);

    const badContextBefore = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_configuration_authority.configuration_revision WHERE tenant_id=$1",
      [tenantId],
    );
    const badContext = await createDraft(
      ownerPrincipalId,
      ownerAssignmentId,
      hex(),
      (args) => {
        args[6] = randomUUID();
      },
    ).then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    expect(badContext).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_CONFIGURATION_DRAFT_INPUT_INVALID",
      }),
    );
    const badContextAfter = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_configuration_authority.configuration_revision WHERE tenant_id=$1",
      [tenantId],
    );
    expect(badContextAfter.rows).toEqual(badContextBefore.rows);

    const replayBefore = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_configuration_authority.configuration_revision WHERE tenant_id=$1",
      [tenantId],
    );
    const replay = await createDraft(
      ownerPrincipalId,
      ownerAssignmentId,
      ownerReplay,
    ).then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    expect(replay).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_CONFIGURATION_REPLAY_REUSED",
      }),
    );
    const replayAfter = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_configuration_authority.configuration_revision WHERE tenant_id=$1",
      [tenantId],
    );
    expect(replayAfter.rows).toEqual(replayBefore.rows);

    const auditBefore = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_configuration_authority.configuration_revision WHERE tenant_id=$1",
      [tenantId],
    );
    const auditFailureClient = await pool.connect();
    try {
      const correlationId = await scoped(
        auditFailureClient,
        "fb_api_runtime",
        tenantId,
        ownerPrincipalId,
      );
      await auditFailureClient.query(
        "SELECT set_config('app.unit2_inject_audit_failure','true',true)",
      );
      const error = await auditFailureClient
        .query(
          "SELECT * FROM freebyrd_configuration_authority.create_configuration_draft_v1($1,$2,$3,$4,NULL,$5,$6,$7,NULL,$8,$9,clock_timestamp(),NULL,'SYNTHETIC_DRAFT',$10,clock_timestamp(),true)",
          [
            randomUUID(),
            randomUUID(),
            randomUUID(),
            tenantId,
            ownerPrincipalId,
            ownerAssignmentId,
            correlationId,
            hex(),
            hex(),
            hex(),
          ],
        )
        .then(
          () => undefined,
          (reason: unknown) => reason as { code?: string; message?: string },
        );
      expect(error).toEqual(
        expect.objectContaining({
          code: "P0001",
          message: "FB_UNIT2_INJECTED_AUDIT_FAILURE",
        }),
      );
    } finally {
      await finish(auditFailureClient, false);
    }
    const auditAfter = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_configuration_authority.configuration_revision WHERE tenant_id=$1",
      [tenantId],
    );
    expect(auditAfter.rows).toEqual(auditBefore.rows);

    const appendRollbackId = randomUUID();
    const appendAuditFailure = await pool.connect();
    try {
      const correlationId = await scoped(
        appendAuditFailure,
        "fb_api_runtime",
        tenantId,
        ownerPrincipalId,
      );
      await appendAuditFailure.query(
        "SELECT set_config('app.unit2_inject_audit_failure','true',true)",
      );
      const error = await appendAuditFailure
        .query(
          "SELECT freebyrd_configuration_authority.append_configuration_drafter_assignment_v1($1,$2,$3,$4,$5,$6,$7,$8,'SYNTHETIC_ASSIGN',$9,$10,clock_timestamp(),NULL,clock_timestamp(),true)",
          [
            appendRollbackId,
            randomUUID(),
            randomUUID(),
            tenantId,
            rollbackDrafterPrincipalId,
            ownerPrincipalId,
            ownerAssignmentId,
            correlationId,
            hex(),
            hex(),
          ],
        )
        .then(
          () => undefined,
          (reason: unknown) => reason as { code?: string; message?: string },
        );
      expect(error).toEqual(
        expect.objectContaining({
          code: "P0001",
          message: "FB_UNIT2_INJECTED_AUDIT_FAILURE",
        }),
      );
    } finally {
      await finish(appendAuditFailure, false);
    }
    const absentRolledBackDrafter = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_configuration_authority.authority_assignment WHERE authority_assignment_id=$1",
      [appendRollbackId],
    );
    expect(absentRolledBackDrafter.rows).toEqual([{ n: 0 }]);

    const revoke = await pool.connect();
    try {
      const correlationId = await scoped(
        revoke,
        "fb_api_runtime",
        tenantId,
        ownerPrincipalId,
      );
      await revoke.query(
        "SELECT freebyrd_configuration_authority.revoke_configuration_drafter_assignment_v1($1,$2,$3,$4,$5,$6,$7,'SYNTHETIC_REVOKE',$8,clock_timestamp(),true)",
        [
          randomUUID(),
          randomUUID(),
          tenantId,
          drafterAssignmentId,
          ownerPrincipalId,
          ownerAssignmentId,
          correlationId,
          hex(),
        ],
      );
      await finish(revoke);
    } catch (error) {
      await finish(revoke, false);
      throw error;
    }
    const revoked = await createDraft(
      drafterPrincipalId,
      drafterAssignmentId,
      hex(),
    ).then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    expect(revoked).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_ASSIGNMENT_REVOKED",
      }),
    );

    const locationId = randomUUID();
    const locationSeed = await pool.connect();
    try {
      await scoped(
        locationSeed,
        "fb_api_runtime",
        tenantId,
        ownerPrincipalId,
        locationId,
      );
      await locationSeed.query(
        "INSERT INTO freebyrd_tenant_location.location(tenant_id,location_id,lifecycle_status,schema_version) VALUES($1,$2,'ACTIVE',1)",
        [tenantId, locationId],
      );
      await finish(locationSeed);
    } catch (error) {
      await finish(locationSeed, false);
      throw error;
    }
    const locationParent = await createDraft(
      ownerPrincipalId,
      ownerAssignmentId,
      hex(),
      undefined,
      locationId,
    );
    const locationParentId = locationParent.rows[0]
      .configuration_revision_id as string;
    const locationChild = await createDraft(
      ownerPrincipalId,
      ownerAssignmentId,
      hex(),
      undefined,
      locationId,
      locationParentId,
    );
    expect(locationChild.rows[0].revision_number).toBe("2");
    const wrongParentBefore = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_configuration_authority.configuration_revision WHERE tenant_id=$1",
      [tenantId],
    );
    const wrongParent = await createDraft(
      ownerPrincipalId,
      ownerAssignmentId,
      hex(),
      undefined,
      null,
      locationParentId,
    ).then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    expect(wrongParent).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_CONFIGURATION_DRAFT_PARENT_SCOPE_INVALID",
      }),
    );
    const wrongParentAfter = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_configuration_authority.configuration_revision WHERE tenant_id=$1",
      [tenantId],
    );
    expect(wrongParentAfter.rows).toEqual(wrongParentBefore.rows);

    s3Scenario = {
      tenantId,
      ownerPrincipalId,
      ownerAssignmentId,
      ownerDraftId,
      ownerStateId,
    };
  });

  it("executes a platform 1-2-3 cycle and rejects non-synthetic, replay, same-owner and audit-failure paths with no partial event", async () => {
    const actorPrincipalId = randomUUID();
    const actorAssignmentId = randomUUID();
    const otherPrincipalId = randomUUID();
    const otherAssignmentId = randomUUID();
    const hex = () => randomUUID().replaceAll("-", "").repeat(2);
    const seed = await pool.connect();
    try {
      await scoped(seed, "fb_api_runtime", platformTenant, actorPrincipalId);
      await seed.query(
        "INSERT INTO freebyrd_identity_scope.principal(tenant_id,principal_id,lifecycle_status,schema_version) VALUES($1,$2,'ACTIVE',1),($1,$3,'ACTIVE',1)",
        [platformTenant, actorPrincipalId, otherPrincipalId],
      );
      await finish(seed);
    } catch (error) {
      await finish(seed, false);
      throw error;
    }
    const assignments = await pool.connect();
    try {
      await scoped(
        assignments,
        "fb_configuration_authority_definer",
        platformTenant,
        actorPrincipalId,
      );
      await assignments.query(
        "INSERT INTO freebyrd_configuration_authority.authority_assignment(authority_assignment_id,tenant_id,principal_id,authority_code,assignment_origin,source_reference_hash,evidence_reference_hash,bootstrap_audit_reference_kind,bootstrap_audit_reference_hash,is_synthetic,effective_from,schema_version) VALUES($1,$2,$3,'PLATFORM_RESTRICTION_OWNER','EXTERNAL_BOOTSTRAP',$4,$4,'SYNTHETIC_TEST_FIXTURE',$4,true,clock_timestamp(),1),($5,$2,$6,'PLATFORM_RESTRICTION_OWNER','EXTERNAL_BOOTSTRAP',$7,$7,'SYNTHETIC_TEST_FIXTURE',$7,true,clock_timestamp(),1)",
        [
          actorAssignmentId,
          platformTenant,
          actorPrincipalId,
          hex(),
          otherAssignmentId,
          otherPrincipalId,
          hex(),
        ],
      );
      await assignments.query(
        "INSERT INTO freebyrd_configuration_authority.authority_assignment_event(authority_assignment_event_id,tenant_id,authority_assignment_id,event_sequence,event_type,actor_principal_id,actor_assignment_id,reason_code,evidence_reference_hash,event_payload_hash,schema_version) VALUES($1,$2,$3,1,'BOOTSTRAPPED',NULL,NULL,'SYNTHETIC_BOOTSTRAP',$4,$4,1),($5,$2,$6,1,'BOOTSTRAPPED',NULL,NULL,'SYNTHETIC_BOOTSTRAP',$7,$7,1)",
        [
          randomUUID(),
          platformTenant,
          actorAssignmentId,
          hex(),
          randomUUID(),
          otherAssignmentId,
          hex(),
        ],
      );
      await finish(assignments);
    } catch (error) {
      await finish(assignments, false);
      throw error;
    }
    async function publish(
      primary = hex(),
      secondary = hex(),
      synthetic = true,
    ) {
      const client = await pool.connect();
      try {
        const correlationId = await scoped(
          client,
          "fb_platform_control_runtime",
          randomUUID(),
          randomUUID(),
        );
        const result = await client.query(
          "SELECT * FROM freebyrd_platform_control.publish_platform_restriction_v1($1,$2,$3,$4,$5,$6,'SYNTHETIC_PUBLISH',$7,'OWNER_RELEASE_ONLY',$8,$9,clock_timestamp(),$10,clock_timestamp(),$11)",
          [
            randomUUID(),
            randomUUID(),
            randomUUID(),
            actorPrincipalId,
            actorAssignmentId,
            correlationId,
            hex(),
            hex(),
            primary,
            secondary,
            synthetic,
          ],
        );
        await finish(client);
        return { result, primary, secondary };
      } catch (error) {
        await finish(client, false);
        throw error;
      }
    }
    async function release(
      operation: "REQUEST" | "CONFIRM",
      principal = actorPrincipalId,
      assignment = actorAssignmentId,
      primary = hex(),
      confirmation: string | null = operation === "CONFIRM" ? hex() : null,
    ) {
      const client = await pool.connect();
      try {
        const correlationId = await scoped(
          client,
          "fb_platform_control_runtime",
          randomUUID(),
          randomUUID(),
        );
        const result = await client.query(
          "SELECT * FROM freebyrd_platform_control.release_platform_restriction_v1($1,$2,$3,$4,$5,$6,'SYNTHETIC_RELEASE',$7,clock_timestamp(),$8,$9,true)",
          [
            operation,
            randomUUID(),
            randomUUID(),
            principal,
            assignment,
            correlationId,
            primary,
            confirmation,
            confirmation === null ? null : new Date().toISOString(),
          ],
        );
        await finish(client);
        return result;
      } catch (error) {
        await finish(client, false);
        throw error;
      }
    }

    async function releaseWithFixedProvenance(
      operation: "REQUEST" | "CONFIRM",
      primary: string,
      confirmation: string | null,
      assertedAt: Date,
      confirmationAssertedAt: Date | null,
    ) {
      const client = await pool.connect();
      const platformEventId = randomUUID();
      const auditEventId = randomUUID();
      try {
        const correlationId = await scoped(
          client,
          "fb_platform_control_runtime",
          randomUUID(),
          randomUUID(),
        );
        const result = await client.query(
          "SELECT * FROM freebyrd_platform_control.release_platform_restriction_v1($1,$2,$3,$4,$5,$6,'SYNTHETIC_RELEASE',$7,$8,$9,$10,true)",
          [
            operation,
            platformEventId,
            auditEventId,
            actorPrincipalId,
            actorAssignmentId,
            correlationId,
            primary,
            assertedAt,
            confirmation,
            confirmationAssertedAt,
          ],
        );
        await finish(client);
        return {
          result,
          platformEventId,
          auditEventId,
          correlationId,
          primary,
          confirmation,
          assertedAt,
          confirmationAssertedAt,
        };
      } catch (error) {
        await finish(client, false);
        throw error;
      }
    }

    const baseline = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_platform_control.platform_restriction_event",
    );
    const nonSynthetic = await publish(hex(), hex(), false).then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    expect(nonSynthetic).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_PLATFORM_SYNTHETIC_OR_UUID_REQUIRED",
      }),
    );
    const afterNonSynthetic = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_platform_control.platform_restriction_event",
    );
    expect(afterNonSynthetic.rows).toEqual(baseline.rows);

    const cycle = await publish();
    expect(cycle.result.rows[0].state).toBe("ACTIVE");
    const preRequest = await release("CONFIRM").then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    expect(preRequest).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_PLATFORM_RELEASE_SEQUENCE_INVALID",
      }),
    );
    const requestAssertedAt = new Date(Date.now() - 60000);
    const request = await releaseWithFixedProvenance(
      "REQUEST",
      hex(),
      null,
      requestAssertedAt,
      null,
    );
    expect(request.result.rows[0].state).toBe("ACTIVE");
    const wrongOwner = await release(
      "CONFIRM",
      otherPrincipalId,
      otherAssignmentId,
    ).then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    expect(wrongOwner).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_PLATFORM_RELEASE_OWNER_MISMATCH",
      }),
    );
    const confirmationAssertedAt = new Date(Date.now() - 30000);
    const confirmationSecondaryAssertedAt = new Date(Date.now() - 20000);
    const confirmation = await releaseWithFixedProvenance(
      "CONFIRM",
      hex(),
      hex(),
      confirmationAssertedAt,
      confirmationSecondaryAssertedAt,
    );
    expect(confirmation.result.rows[0].state).toBe("RELEASED");
    const canonicalUtc = (value: Date) =>
      value.toISOString().replace(/\.(\d{3})Z$/, ".$1000Z");
    const releasePayload = (
      eventType: string,
      platformEventId: string,
      auditEventId: string,
      correlationId: string,
      primary: string,
      assertedAt: Date,
      confirmationHash: string | null,
      confirmationTime: Date | null,
    ) =>
      createHash("sha256")
        .update(
          [
            "v1",
            eventType,
            platformEventId.toLowerCase(),
            auditEventId.toLowerCase(),
            cycle.result.rows[0].restriction_epoch,
            actorPrincipalId.toLowerCase(),
            actorAssignmentId.toLowerCase(),
            correlationId.toLowerCase(),
            "SYNTHETIC_RELEASE",
            primary,
            canonicalUtc(assertedAt),
            confirmationHash ?? "",
            confirmationTime === null ? "" : canonicalUtc(confirmationTime),
          ].join("|"),
        )
        .digest("hex");
    const expectedRequestPayload = releasePayload(
      "RELEASE_REQUESTED",
      request.platformEventId,
      request.auditEventId,
      request.correlationId,
      request.primary,
      request.assertedAt,
      request.confirmation,
      request.confirmationAssertedAt,
    );
    const expectedConfirmationPayload = releasePayload(
      "RELEASE_CONFIRMED",
      confirmation.platformEventId,
      confirmation.auditEventId,
      confirmation.correlationId,
      confirmation.primary,
      confirmation.assertedAt,
      confirmation.confirmation,
      confirmation.confirmationAssertedAt,
    );
    const releasePayloadProof = await pool.query(
      "SELECT e.event_type,e.event_payload_hash,a.canonical_payload_hash FROM freebyrd_platform_control.platform_restriction_event e JOIN freebyrd_evidence_audit.audit_event a ON a.object_id=e.platform_restriction_event_id AND a.event_type=CASE WHEN e.event_type='RELEASE_REQUESTED' THEN 'UNIT3_PLATFORM_RESTRICTION_RELEASE_REQUESTED' ELSE 'UNIT3_PLATFORM_RESTRICTION_RELEASE_CONFIRMED' END WHERE e.platform_restriction_event_id=ANY($1::uuid[]) ORDER BY e.event_sequence",
      [[request.platformEventId, confirmation.platformEventId]],
    );
    expect(releasePayloadProof.rows).toEqual([
      {
        event_type: "RELEASE_REQUESTED",
        event_payload_hash: expectedRequestPayload,
        canonical_payload_hash: expectedRequestPayload,
      },
      {
        event_type: "RELEASE_CONFIRMED",
        event_payload_hash: expectedConfirmationPayload,
        canonical_payload_hash: expectedConfirmationPayload,
      },
    ]);
    const chain = await pool.query(
      "SELECT event_sequence,event_type FROM freebyrd_platform_control.platform_restriction_event ORDER BY recorded_at,event_sequence",
    );
    expect(chain.rows.slice(-3)).toEqual([
      { event_sequence: "1", event_type: "PUBLISHED" },
      { event_sequence: "2", event_type: "RELEASE_REQUESTED" },
      { event_sequence: "3", event_type: "RELEASE_CONFIRMED" },
    ]);

    const second = await publish();
    const sameColumn = await publish(second.primary, hex()).then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    const primaryToSecondary = await publish(hex(), second.primary).then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    const secondaryToPrimary = await publish(second.secondary, hex()).then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    expect(sameColumn).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_PLATFORM_REPLAY_REUSED",
      }),
    );
    expect(primaryToSecondary).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_PLATFORM_REPLAY_REUSED",
      }),
    );
    expect(secondaryToPrimary).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_PLATFORM_REPLAY_REUSED",
      }),
    );
    const identicalHash = hex();
    const identical = await publish(identicalHash, identicalHash).then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    expect(identical).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_PLATFORM_PUBLISH_INPUT_INVALID",
      }),
    );
    expect((await release("REQUEST")).rows[0].state).toBe("ACTIVE");
    expect((await release("CONFIRM")).rows[0].state).toBe("RELEASED");

    const actionBefore = await pool.query(
      "SELECT (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_reservation) AS reservations,(SELECT count(*)::int FROM freebyrd_action_ledger_delivery.canonical_event_outbox) AS outbox",
    );
    await expect42501(
      "fb_platform_control_runtime",
      "SELECT * FROM freebyrd_platform_control.platform_restriction_event",
    );
    const auditClient = await pool.connect();
    const eventsBeforeAudit = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_platform_control.platform_restriction_event",
    );
    try {
      const correlationId = await scoped(
        auditClient,
        "fb_platform_control_runtime",
        randomUUID(),
        randomUUID(),
      );
      await auditClient.query(
        "SELECT set_config('app.unit2_inject_audit_failure','true',true)",
      );
      const error = await auditClient
        .query(
          "SELECT * FROM freebyrd_platform_control.publish_platform_restriction_v1($1,$2,$3,$4,$5,$6,'SYNTHETIC_PUBLISH',$7,'OWNER_RELEASE_ONLY',$8,$9,clock_timestamp(),$10,clock_timestamp(),true)",
          [
            randomUUID(),
            randomUUID(),
            randomUUID(),
            actorPrincipalId,
            actorAssignmentId,
            correlationId,
            hex(),
            hex(),
            hex(),
            hex(),
          ],
        )
        .then(
          () => undefined,
          (reason: unknown) => reason as { code?: string; message?: string },
        );
      expect(error).toEqual(
        expect.objectContaining({
          code: "P0001",
          message: "FB_UNIT2_INJECTED_AUDIT_FAILURE",
        }),
      );
    } finally {
      await finish(auditClient, false);
    }
    const eventsAfterAudit = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_platform_control.platform_restriction_event",
    );
    const actionAfter = await pool.query(
      "SELECT (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_reservation) AS reservations,(SELECT count(*)::int FROM freebyrd_action_ledger_delivery.canonical_event_outbox) AS outbox",
    );
    expect(eventsAfterAudit.rows).toEqual(eventsBeforeAudit.rows);
    expect(actionAfter.rows).toEqual(actionBefore.rows);
  });

  it("derives restrictive M105 decisions with exact idempotency and no ALLOW_F2 persistence", async () => {
    if (!s3Scenario) throw new Error("S3 scenario seed missing");
    const { tenantId, ownerPrincipalId, ownerAssignmentId } = s3Scenario;
    let policyDraftId: string;
    const policyDraftClient = await pool.connect();
    try {
      const correlationId = await scoped(
        policyDraftClient,
        "fb_api_runtime",
        tenantId,
        ownerPrincipalId,
      );
      const created = await policyDraftClient.query(
        "SELECT * FROM freebyrd_configuration_authority.create_configuration_draft_v1($1,$2,$3,$4,NULL,$5,$6,$7,NULL,$8,$9,clock_timestamp(),NULL,'SYNTHETIC_POLICY_DRAFT',$10,clock_timestamp(),true)",
        [
          randomUUID(),
          randomUUID(),
          randomUUID(),
          tenantId,
          ownerPrincipalId,
          ownerAssignmentId,
          correlationId,
          randomUUID().replaceAll("-", "").repeat(2),
          randomUUID().replaceAll("-", "").repeat(2),
          randomUUID().replaceAll("-", "").repeat(2),
        ],
      );
      policyDraftId = created.rows[0].configuration_revision_id;
      await finish(policyDraftClient);
    } catch (error) {
      await finish(policyDraftClient, false);
      throw error;
    }
    const policyState = await pool.query(
      "SELECT configuration_state_event_id FROM freebyrd_configuration_authority.configuration_state_event WHERE configuration_revision_id=$1 ORDER BY event_sequence DESC LIMIT 1",
      [policyDraftId],
    );
    const policyStateId = policyState.rows[0].configuration_state_event_id;
    async function policyCall(
      capability: string,
      approval: string,
      candidate: string,
      key = randomUUID(),
      revisionId: string | null = policyDraftId,
      stateId: string | null = policyStateId,
      synthetic: boolean | null = true,
    ) {
      const client = await pool.connect();
      try {
        const correlationId = await scoped(
          client,
          "fb_api_runtime",
          tenantId,
          ownerPrincipalId,
        );
        const args = [
          randomUUID(),
          randomUUID(),
          tenantId,
          null,
          correlationId,
          null,
          key,
          ownerPrincipalId,
          ownerAssignmentId,
          randomUUID().replaceAll("-", "").repeat(2),
          revisionId,
          stateId,
          capability,
          approval,
          candidate,
          synthetic,
          randomUUID().replaceAll("-", "").repeat(2),
        ];
        const result = await client.query(
          "SELECT * FROM freebyrd_policy_action.persist_policy_decision_with_audit_v1($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)",
          args,
        );
        await finish(client);
        return { result, args };
      } catch (error) {
        await finish(client, false);
        throw error;
      }
    }
    const idempotentClient = await pool.connect();
    try {
      const correlationId = await scoped(
        idempotentClient,
        "fb_api_runtime",
        tenantId,
        ownerPrincipalId,
      );
      const idempotencyKey = randomUUID();
      const args = [
        randomUUID(),
        randomUUID(),
        tenantId,
        null,
        correlationId,
        null,
        idempotencyKey,
        ownerPrincipalId,
        ownerAssignmentId,
        randomUUID().replaceAll("-", "").repeat(2),
        policyDraftId,
        policyStateId,
        "F0_ONLY",
        "NONE",
        "F0_ONLY",
        true,
        randomUUID().replaceAll("-", "").repeat(2),
      ];
      const policyAuditBeforeIdempotency = await idempotentClient.query(
        "SELECT count(*)::int AS n FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1 AND audit_event_id=$2 AND event_type='UNIT3_POLICY_EVALUATED'",
        [tenantId, args[1]],
      );
      expect(policyAuditBeforeIdempotency.rows).toEqual([{ n: 0 }]);
      const first = await idempotentClient.query(
        "SELECT * FROM freebyrd_policy_action.persist_policy_decision_with_audit_v1($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)",
        args,
      );
      const policyAuditAfterInitial = await idempotentClient.query(
        "SELECT count(*)::int AS n FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1 AND audit_event_id=$2 AND event_type='UNIT3_POLICY_EVALUATED'",
        [tenantId, args[1]],
      );
      expect(policyAuditAfterInitial.rows).toEqual([{ n: 1 }]);
      const second = await idempotentClient.query(
        "SELECT * FROM freebyrd_policy_action.persist_policy_decision_with_audit_v1($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)",
        args,
      );
      expect(first.rows).toHaveLength(1);
      expect(first.rows[0].decision_class).toBe("F0_ONLY");
      expect(second.rows).toEqual(first.rows);
      const policyAuditAfterReplay = await idempotentClient.query(
        "SELECT count(*)::int AS n FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1 AND audit_event_id=$2 AND event_type='UNIT3_POLICY_EVALUATED'",
        [tenantId, args[1]],
      );
      expect(policyAuditAfterReplay.rows).toEqual([{ n: 1 }]);
      await finish(idempotentClient);
    } catch (error) {
      await finish(idempotentClient, false);
      throw error;
    }
    const nonSyntheticPolicyBefore = await pool.query(
      "SELECT (SELECT count(*)::int FROM freebyrd_policy_action.policy_decision WHERE tenant_id=$1) AS decisions,(SELECT count(*)::int FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1 AND event_type='UNIT3_POLICY_EVALUATED') AS audits",
      [tenantId],
    );
    const falseSyntheticPolicy = await policyCall(
      "F0_ONLY",
      "NONE",
      "F0_ONLY",
      randomUUID(),
      policyDraftId,
      policyStateId,
      false,
    ).then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    const nullSyntheticPolicy = await policyCall(
      "F0_ONLY",
      "NONE",
      "F0_ONLY",
      randomUUID(),
      policyDraftId,
      policyStateId,
      null,
    ).then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    expect(falseSyntheticPolicy).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_POLICY_SYNTHETIC_ASSERTION_REQUIRED",
      }),
    );
    expect(nullSyntheticPolicy).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_POLICY_SYNTHETIC_ASSERTION_REQUIRED",
      }),
    );
    const nonSyntheticPolicyAfter = await pool.query(
      "SELECT (SELECT count(*)::int FROM freebyrd_policy_action.policy_decision WHERE tenant_id=$1) AS decisions,(SELECT count(*)::int FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1 AND event_type='UNIT3_POLICY_EVALUATED') AS audits",
      [tenantId],
    );
    expect(nonSyntheticPolicyAfter.rows).toEqual(nonSyntheticPolicyBefore.rows);

    expect(
      (await policyCall("REQUIRE_F1", "NONE", "REQUIRE_F1")).result.rows[0]
        .decision_class,
    ).toBe("REQUIRE_F1");
    expect(
      (await policyCall("RED", "NONE", "RED_ROUTE")).result.rows[0]
        .decision_class,
    ).toBe("RED_ROUTE");
    const mismatchBefore = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_policy_action.policy_decision WHERE tenant_id=$1",
      [tenantId],
    );
    const mismatch = await policyCall("F0_ONLY", "NONE", "ALLOW_F2").then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    expect(mismatch).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_POLICY_CANDIDATE_MISMATCH",
      }),
    );
    const mismatchAfter = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_policy_action.policy_decision WHERE tenant_id=$1",
      [tenantId],
    );
    expect(mismatchAfter.rows).toEqual(mismatchBefore.rows);
    const nullPair = await policyCall(
      "F0_ONLY",
      "NONE",
      "DENY",
      randomUUID(),
      null,
      null,
    );
    expect(nullPair.result.rows[0].decision_class).toBe("DENY");
    const partialBefore = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_policy_action.policy_decision WHERE tenant_id=$1",
      [tenantId],
    );
    const partialPair = await policyCall(
      "F0_ONLY",
      "NONE",
      "DENY",
      randomUUID(),
      policyDraftId,
      null,
    ).then(
      () => undefined,
      (reason: unknown) => reason as { code?: string; message?: string },
    );
    expect(partialPair).toEqual(
      expect.objectContaining({
        code: "P0001",
        message: "FB_POLICY_CONFIGURATION_PAIR_INVALID",
      }),
    );
    const partialAfter = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_policy_action.policy_decision WHERE tenant_id=$1",
      [tenantId],
    );
    expect(partialAfter.rows).toEqual(partialBefore.rows);
    const policyHex = () => randomUUID().replaceAll("-", "").repeat(2);
    async function createImmutablePolicyDraft(
      reason: string,
      effectiveFrom: Date,
      effectiveUntil: Date | null,
    ) {
      const client = await pool.connect();
      try {
        const correlationId = await scoped(
          client,
          "fb_api_runtime",
          tenantId,
          ownerPrincipalId,
        );
        const created = await client.query(
          "SELECT * FROM freebyrd_configuration_authority.create_configuration_draft_v1($1,$2,$3,$4,NULL,$5,$6,$7,NULL,$8,$9,$10,$11,$12,$13,clock_timestamp(),true)",
          [
            randomUUID(),
            randomUUID(),
            randomUUID(),
            tenantId,
            ownerPrincipalId,
            ownerAssignmentId,
            correlationId,
            policyHex(),
            policyHex(),
            effectiveFrom,
            effectiveUntil,
            reason,
            policyHex(),
          ],
        );
        expect(created.rows).toHaveLength(1);
        await finish(client);
        return created.rows[0] as {
          configuration_revision_id: string;
          configuration_state_event_id: string;
          platform_control_epoch: string;
          platform_control_state: string;
          platform_control_reference_hash: string;
        };
      } catch (error) {
        await finish(client, false);
        throw error;
      }
    }
    const now = Date.now();
    const expiredDraft = await createImmutablePolicyDraft(
      "SYNTHETIC_EXPIRED_DRAFT",
      new Date(now - 120000),
      new Date(now - 60000),
    );
    const expiredRevision = await policyCall(
      "F0_ONLY",
      "NONE",
      "DENY",
      randomUUID(),
      expiredDraft.configuration_revision_id,
      expiredDraft.configuration_state_event_id,
    );
    expect(expiredRevision.result.rows[0].decision_class).toBe("DENY");

    // Capture this immutable draft at the then-current RELEASED checkpoint. The next
    // complete synthetic platform cycle must make it stale without revising the row.
    const staleDraft = await createImmutablePolicyDraft(
      "SYNTHETIC_PRE_RELEASE_DRAFT",
      new Date(),
      null,
    );
    expect(staleDraft.platform_control_state).toBe("RELEASED");
    const staleBeforeRelease = await pool.query(
      "SELECT platform_control_epoch_at_draft,platform_control_state_at_draft,platform_control_reference_hash_at_draft FROM freebyrd_configuration_authority.configuration_revision WHERE configuration_revision_id=$1",
      [staleDraft.configuration_revision_id],
    );
    const platformActor = await pool.query(
      "SELECT created_by_principal_id,created_by_assignment_id FROM freebyrd_platform_control.platform_restriction_revision ORDER BY restriction_epoch DESC LIMIT 1",
    );
    expect(platformActor.rows).toHaveLength(1);
    const platformPrincipalId = platformActor.rows[0]
      .created_by_principal_id as string;
    const platformAssignmentId = platformActor.rows[0]
      .created_by_assignment_id as string;
    async function publishPolicyCheckpointCycle() {
      const client = await pool.connect();
      try {
        const correlationId = await scoped(
          client,
          "fb_platform_control_runtime",
          randomUUID(),
          randomUUID(),
        );
        const result = await client.query(
          "SELECT * FROM freebyrd_platform_control.publish_platform_restriction_v1($1,$2,$3,$4,$5,$6,'SYNTHETIC_POLICY_CHECKPOINT',$7,'OWNER_RELEASE_ONLY',$8,$9,clock_timestamp(),$10,clock_timestamp(),true)",
          [
            randomUUID(),
            randomUUID(),
            randomUUID(),
            platformPrincipalId,
            platformAssignmentId,
            correlationId,
            policyHex(),
            policyHex(),
            policyHex(),
            policyHex(),
          ],
        );
        await finish(client);
        return result;
      } catch (error) {
        await finish(client, false);
        throw error;
      }
    }
    async function releasePolicyCheckpointCycle(
      operation: "REQUEST" | "CONFIRM",
    ) {
      const client = await pool.connect();
      try {
        const correlationId = await scoped(
          client,
          "fb_platform_control_runtime",
          randomUUID(),
          randomUUID(),
        );
        const confirmation = operation === "CONFIRM" ? policyHex() : null;
        const result = await client.query(
          "SELECT * FROM freebyrd_platform_control.release_platform_restriction_v1($1,$2,$3,$4,$5,$6,'SYNTHETIC_POLICY_CHECKPOINT',$7,clock_timestamp(),$8,$9,true)",
          [
            operation,
            randomUUID(),
            randomUUID(),
            platformPrincipalId,
            platformAssignmentId,
            correlationId,
            policyHex(),
            confirmation,
            confirmation === null ? null : new Date().toISOString(),
          ],
        );
        await finish(client);
        return result;
      } catch (error) {
        await finish(client, false);
        throw error;
      }
    }
    expect((await publishPolicyCheckpointCycle()).rows[0].state).toBe("ACTIVE");
    expect((await releasePolicyCheckpointCycle("REQUEST")).rows[0].state).toBe(
      "ACTIVE",
    );
    expect((await releasePolicyCheckpointCycle("CONFIRM")).rows[0].state).toBe(
      "RELEASED",
    );
    const staleAfterRelease = await pool.query(
      "SELECT platform_control_epoch_at_draft,platform_control_state_at_draft,platform_control_reference_hash_at_draft FROM freebyrd_configuration_authority.configuration_revision WHERE configuration_revision_id=$1",
      [staleDraft.configuration_revision_id],
    );
    expect(staleAfterRelease.rows).toEqual(staleBeforeRelease.rows);
    const checkpointMismatch = await policyCall(
      "F0_ONLY",
      "NONE",
      "DENY",
      randomUUID(),
      staleDraft.configuration_revision_id,
      staleDraft.configuration_state_event_id,
    );
    expect(checkpointMismatch.result.rows[0].decision_class).toBe("DENY");

    // This fresh immutable DRAFT captures the final current RELEASED epoch/reference.
    // It proves restrictive F0 evaluation and serves the separate audit-rollback path.
    const currentReleasedDraft = await createImmutablePolicyDraft(
      "SYNTHETIC_CURRENT_RELEASED_DRAFT",
      new Date(),
      null,
    );
    expect(currentReleasedDraft.platform_control_state).toBe("RELEASED");
    const currentPolicyBefore = await pool.query(
      "SELECT (SELECT count(*)::int FROM freebyrd_policy_action.policy_decision WHERE tenant_id=$1) AS decisions,(SELECT count(*)::int FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1 AND event_type='UNIT3_POLICY_EVALUATED') AS audits",
      [tenantId],
    );
    const currentPolicy = await policyCall(
      "F0_ONLY",
      "UNKNOWN",
      "F0_ONLY",
      randomUUID(),
      currentReleasedDraft.configuration_revision_id,
      currentReleasedDraft.configuration_state_event_id,
    );
    expect(currentPolicy.result.rows[0].decision_class).toBe("F0_ONLY");
    const currentPolicyAfter = await pool.query(
      "SELECT (SELECT count(*)::int FROM freebyrd_policy_action.policy_decision WHERE tenant_id=$1) AS decisions,(SELECT count(*)::int FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1 AND event_type='UNIT3_POLICY_EVALUATED') AS audits",
      [tenantId],
    );
    expect(Number(currentPolicyAfter.rows[0].decisions)).toBe(
      Number(currentPolicyBefore.rows[0].decisions) + 1,
    );
    expect(Number(currentPolicyAfter.rows[0].audits)).toBe(
      Number(currentPolicyBefore.rows[0].audits) + 1,
    );
    const policyAuditBefore = await pool.query(
      "SELECT (SELECT count(*)::int FROM freebyrd_policy_action.policy_decision WHERE tenant_id=$1) AS decisions,(SELECT count(*)::int FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1 AND event_type='UNIT3_POLICY_EVALUATED') AS audits",
      [tenantId],
    );
    const policyAuditFailure = await pool.connect();
    try {
      const correlationId = await scoped(
        policyAuditFailure,
        "fb_api_runtime",
        tenantId,
        ownerPrincipalId,
      );
      await policyAuditFailure.query(
        "SELECT set_config('app.unit2_inject_audit_failure','true',true)",
      );
      const error = await policyAuditFailure
        .query(
          "SELECT * FROM freebyrd_policy_action.persist_policy_decision_with_audit_v1($1,$2,$3,NULL,$4,NULL,$5,$6,$7,$8,$9,$10,'F0_ONLY','UNKNOWN','F0_ONLY',true,$11)",
          [
            randomUUID(),
            randomUUID(),
            tenantId,
            correlationId,
            randomUUID(),
            ownerPrincipalId,
            ownerAssignmentId,
            policyHex(),
            currentReleasedDraft.configuration_revision_id,
            currentReleasedDraft.configuration_state_event_id,
            policyHex(),
          ],
        )
        .then(
          () => undefined,
          (reason: unknown) => reason as { code?: string; message?: string },
        );
      expect(error).toEqual(
        expect.objectContaining({
          code: "P0001",
          message: "FB_UNIT2_INJECTED_AUDIT_FAILURE",
        }),
      );
    } finally {
      await finish(policyAuditFailure, false);
    }
    const policyAuditAfter = await pool.query(
      "SELECT (SELECT count(*)::int FROM freebyrd_policy_action.policy_decision WHERE tenant_id=$1) AS decisions,(SELECT count(*)::int FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1 AND event_type='UNIT3_POLICY_EVALUATED') AS audits",
      [tenantId],
    );
    expect(policyAuditAfter.rows).toEqual(policyAuditBefore.rows);
    const allowed = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_policy_action.policy_decision WHERE tenant_id=$1 AND decision_class='ALLOW_F2'",
      [tenantId],
    );
    expect(allowed.rows).toEqual([{ n: 0 }]);
  });

  it("holds F-09 restrictive after release and serializes concurrent platform and policy reads without an effect", async () => {
    if (!s3Scenario) throw new Error("S3 scenario seed missing");
    const { tenantId, ownerPrincipalId, ownerAssignmentId } = s3Scenario;
    const client = await pool.connect();
    let draftId: string;
    try {
      const correlationId = await scoped(
        client,
        "fb_api_runtime",
        tenantId,
        ownerPrincipalId,
      );
      const draft = await client.query(
        "SELECT * FROM freebyrd_configuration_authority.create_configuration_draft_v1($1,$2,$3,$4,NULL,$5,$6,$7,NULL,$8,$9,clock_timestamp(),NULL,'SYNTHETIC_DRAFT',$10,clock_timestamp(),true)",
        [
          randomUUID(),
          randomUUID(),
          randomUUID(),
          tenantId,
          ownerPrincipalId,
          ownerAssignmentId,
          correlationId,
          randomUUID().replaceAll("-", "").repeat(2),
          randomUUID().replaceAll("-", "").repeat(2),
          randomUUID().replaceAll("-", "").repeat(2),
        ],
      );
      draftId = draft.rows[0].configuration_revision_id;
      await finish(client);
    } catch (error) {
      await finish(client, false);
      throw error;
    }
    const checkpoint = await pool.query(
      "SELECT platform_control_epoch_at_draft,platform_control_state_at_draft,platform_control_reference_hash_at_draft FROM freebyrd_configuration_authority.configuration_revision WHERE configuration_revision_id=$1",
      [draftId],
    );
    expect(checkpoint.rows[0].platform_control_state_at_draft).toBe("RELEASED");
    const activeAttemptBefore = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_configuration_authority.configuration_state_event WHERE configuration_revision_id=$1",
      [draftId],
    );
    const activeAttempt = await pool.connect();
    try {
      const correlationId = await scoped(
        activeAttempt,
        "fb_api_runtime",
        tenantId,
        ownerPrincipalId,
      );
      const error = await activeAttempt
        .query(
          "SELECT * FROM freebyrd_configuration_authority.transition_configuration_state_v1($1,$2,$3,$4,$5,$6,$7,'ACTIVE','SYNTHETIC_ACTIVE',$8,NULL,clock_timestamp(),NULL,NULL,NULL,true)",
          [
            randomUUID(),
            randomUUID(),
            tenantId,
            draftId,
            ownerPrincipalId,
            ownerAssignmentId,
            correlationId,
            randomUUID().replaceAll("-", "").repeat(2),
          ],
        )
        .then(
          () => undefined,
          (reason: unknown) => reason as { code?: string; message?: string },
        );
      expect(error).toEqual(
        expect.objectContaining({
          code: "P0001",
          message: "FB_CONFIGURATION_CERTIFICATION_HEALTH_UNKNOWN",
        }),
      );
    } finally {
      await finish(activeAttempt, false);
    }
    const activeAttemptAfter = await pool.query(
      "SELECT count(*)::int AS n FROM freebyrd_configuration_authority.configuration_state_event WHERE configuration_revision_id=$1",
      [draftId],
    );
    expect(activeAttemptAfter.rows).toEqual(activeAttemptBefore.rows);

    const policyClient = await pool.connect();
    try {
      const correlationId = await scoped(
        policyClient,
        "fb_api_runtime",
        tenantId,
        ownerPrincipalId,
      );
      const policy = await policyClient.query(
        "SELECT * FROM freebyrd_policy_action.persist_policy_decision_with_audit_v1($1,$2,$3,NULL,$4,NULL,$5,$6,$7,$8,$9,$10,'F0_ONLY','UNKNOWN','F0_ONLY',true,$11)",
        [
          randomUUID(),
          randomUUID(),
          tenantId,
          correlationId,
          randomUUID(),
          ownerPrincipalId,
          ownerAssignmentId,
          randomUUID().replaceAll("-", "").repeat(2),
          draftId,
          (
            await pool.query(
              "SELECT configuration_state_event_id FROM freebyrd_configuration_authority.configuration_state_event WHERE configuration_revision_id=$1",
              [draftId],
            )
          ).rows[0].configuration_state_event_id,
          randomUUID().replaceAll("-", "").repeat(2),
        ],
      );
      expect(policy.rows[0].decision_class).toBe("F0_ONLY");
      await finish(policyClient);
    } catch (error) {
      await finish(policyClient, false);
      throw error;
    }
    const decision = await pool.query(
      "SELECT decision_class,platform_restriction_epoch,platform_restriction_reference_hash FROM freebyrd_policy_action.policy_decision WHERE tenant_id=$1 ORDER BY recorded_at DESC LIMIT 1",
      [tenantId],
    );
    expect(decision.rows[0].decision_class).toBe("F0_ONLY");
    expect(decision.rows[0].platform_restriction_epoch).toBe(
      checkpoint.rows[0].platform_control_epoch_at_draft,
    );

    // Start both statements before awaiting either result. The shared advisory lock
    // serializes these operations; a PUBLISH-first policy rejection is only valid as the
    // exact candidate mismatch with no policy/audit write, never as a timeout pass.
    const platformActor = await pool.query(
      "SELECT created_by_principal_id,created_by_assignment_id FROM freebyrd_platform_control.platform_restriction_revision ORDER BY restriction_epoch DESC LIMIT 1",
    );
    const platformPrincipalId = platformActor.rows[0]
      .created_by_principal_id as string;
    const platformAssignmentId = platformActor.rows[0]
      .created_by_assignment_id as string;
    const draftState = await pool.query(
      "SELECT configuration_state_event_id FROM freebyrd_configuration_authority.configuration_state_event WHERE configuration_revision_id=$1 ORDER BY event_sequence DESC LIMIT 1",
      [draftId],
    );
    const draftStateId = draftState.rows[0]
      .configuration_state_event_id as string;
    const actionBefore = await pool.query(
      "SELECT (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_reservation) AS reservations,(SELECT count(*)::int FROM freebyrd_action_ledger_delivery.canonical_event_outbox) AS outbox",
    );
    const hex = () => randomUUID().replaceAll("-", "").repeat(2);
    type F09Phase = {
      side: string;
      phase: string;
      elapsed_ms: number;
      code?: string;
      message?: string;
    };
    const f09Phases: F09Phase[] = [];
    const f09Clients = new Set<PoolClient>();
    function recordF09Phase(
      side: string,
      phase: string,
      startedAt: number,
      error?: { code?: string; message?: string },
    ) {
      f09Phases.push({
        side,
        phase,
        elapsed_ms: Date.now() - startedAt,
        ...(error?.code === undefined ? {} : { code: error.code }),
        ...(error?.message === undefined ? {} : { message: error.message }),
      });
    }
    async function runConcurrentF09<T>(
      side: string,
      role: string,
      scopedTenantId: string,
      scopedPrincipalId: string,
      execute: (client: PoolClient, correlationId: string) => Promise<T>,
    ) {
      const client = await pool.connect();
      const startedAt = Date.now();
      let closed = false;
      f09Clients.add(client);
      async function closeOwnTransaction(commit: boolean) {
        if (closed) return;
        let completionError: unknown;
        try {
          await client.query(commit ? "COMMIT" : "ROLLBACK");
          recordF09Phase(
            side,
            commit ? "commit-complete" : "rollback-complete",
            startedAt,
          );
        } catch (error) {
          completionError = error;
          recordF09Phase(
            side,
            commit ? "commit-error" : "rollback-error",
            startedAt,
            error as { code?: string; message?: string },
          );
        }
        try {
          await client.query("RESET SESSION AUTHORIZATION");
          recordF09Phase(side, "authorization-reset", startedAt);
        } catch (error) {
          completionError ??= error;
          recordF09Phase(
            side,
            "authorization-reset-error",
            startedAt,
            error as { code?: string; message?: string },
          );
        } finally {
          client.release();
          closed = true;
          f09Clients.delete(client);
          recordF09Phase(side, "client-released", startedAt);
        }
        if (completionError !== undefined) throw completionError;
      }
      try {
        const correlationId = await scoped(
          client,
          role,
          scopedTenantId,
          scopedPrincipalId,
        );
        await client.query("SET LOCAL lock_timeout='1500ms'");
        await client.query("SET LOCAL statement_timeout='3000ms'");
        recordF09Phase(side, "query-issued", startedAt);
        const result = await execute(client, correlationId);
        recordF09Phase(side, "query-returned", startedAt);
        await closeOwnTransaction(true);
        return result;
      } catch (error) {
        recordF09Phase(
          side,
          "task-error",
          startedAt,
          error as { code?: string; message?: string },
        );
        if (!closed) {
          try {
            await closeOwnTransaction(false);
          } catch (cleanupError) {
            recordF09Phase(
              side,
              "cleanup-error",
              startedAt,
              cleanupError as { code?: string; message?: string },
            );
          }
        }
        throw error;
      } finally {
        if (!closed) {
          try {
            await closeOwnTransaction(false);
          } catch (cleanupError) {
            recordF09Phase(
              side,
              "finally-cleanup-error",
              startedAt,
              cleanupError as { code?: string; message?: string },
            );
          }
        }
        if (process.env.FREEBYRD_UNIT3_MIGRATION_DIAGNOSTICS === "1")
          process.stdout.write(
            `U3_F09_INTERLEAVING=${JSON.stringify({ side, phases: f09Phases.filter((phase) => phase.side === side) })}\n`,
          );
      }
    }
    async function concurrentPolicy(candidate: "F0_ONLY" | "DENY") {
      return runConcurrentF09(
        "policy",
        "fb_api_runtime",
        tenantId,
        ownerPrincipalId,
        (client, correlationId) =>
          client.query(
            "SELECT * FROM freebyrd_policy_action.persist_policy_decision_with_audit_v1($1,$2,$3,NULL,$4,NULL,$5,$6,$7,$8,$9,$10,'F0_ONLY','UNKNOWN',$11,true,$12)",
            [
              randomUUID(),
              randomUUID(),
              tenantId,
              correlationId,
              randomUUID(),
              ownerPrincipalId,
              ownerAssignmentId,
              hex(),
              draftId,
              draftStateId,
              candidate,
              hex(),
            ],
          ),
      );
    }
    async function concurrentPublish() {
      return runConcurrentF09(
        "platform-publish",
        "fb_platform_control_runtime",
        randomUUID(),
        randomUUID(),
        (client, correlationId) =>
          client.query(
            "SELECT * FROM freebyrd_platform_control.publish_platform_restriction_v1($1,$2,$3,$4,$5,$6,'SYNTHETIC_INTERLEAVE',$7,'OWNER_RELEASE_ONLY',$8,$9,clock_timestamp(),$10,clock_timestamp(),true)",
            [
              randomUUID(),
              randomUUID(),
              randomUUID(),
              platformPrincipalId,
              platformAssignmentId,
              correlationId,
              hex(),
              hex(),
              hex(),
              hex(),
            ],
          ),
      );
    }
    async function concurrentRelease(operation: "REQUEST" | "CONFIRM") {
      return runConcurrentF09(
        `platform-${operation.toLowerCase()}`,
        "fb_platform_control_runtime",
        randomUUID(),
        randomUUID(),
        (client, correlationId) => {
          const confirmation = operation === "CONFIRM" ? hex() : null;
          return client.query(
            "SELECT * FROM freebyrd_platform_control.release_platform_restriction_v1($1,$2,$3,$4,$5,$6,'SYNTHETIC_INTERLEAVE',$7,clock_timestamp(),$8,$9,true)",
            [
              operation,
              randomUUID(),
              randomUUID(),
              platformPrincipalId,
              platformAssignmentId,
              correlationId,
              hex(),
              confirmation,
              confirmation === null ? null : new Date().toISOString(),
            ],
          );
        },
      );
    }
    async function policyCounts() {
      const counts = await pool.query(
        "SELECT (SELECT count(*)::int FROM freebyrd_policy_action.policy_decision WHERE tenant_id=$1) AS decisions,(SELECT count(*)::int FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1 AND event_type='UNIT3_POLICY_EVALUATED') AS audits",
        [tenantId],
      );
      return counts.rows[0] as { decisions: number; audits: number };
    }
    async function assertInterleaving(
      operation: "PUBLISH" | "REQUEST" | "CONFIRM",
    ) {
      const before = await policyCounts();
      const candidate = operation === "PUBLISH" ? "F0_ONLY" : "DENY";
      const outcomes = await Promise.allSettled([
        operation === "PUBLISH"
          ? concurrentPublish()
          : concurrentRelease(operation),
        concurrentPolicy(candidate),
      ]);
      const [platformOutcome, policyOutcome] = outcomes;
      expect(platformOutcome.status).toBe("fulfilled");
      if (platformOutcome.status !== "fulfilled") {
        throw new Error(
          `FB_F09_PLATFORM_INTERLEAVING_FAILED=${JSON.stringify({ operation, outcomes, phases: f09Phases })}`,
        );
      }
      expect(platformOutcome.value.rows).toHaveLength(1);
      const expectedState = operation === "CONFIRM" ? "RELEASED" : "ACTIVE";
      expect(platformOutcome.value.rows[0].state).toBe(expectedState);
      const current = await pool.query(
        "SELECT restriction_epoch,state,state_reference_hash FROM freebyrd_platform_control.read_current_platform_restriction_v1()",
      );
      expect(current.rows[0].state).toBe(expectedState);

      if (operation === "PUBLISH") {
        if (policyOutcome.status === "fulfilled") {
          expect(policyOutcome.value.rows).toHaveLength(1);
          expect(policyOutcome.value.rows[0].decision_class).toBe("F0_ONLY");
          const after = await policyCounts();
          expect(Number(after.decisions)).toBe(Number(before.decisions) + 1);
          expect(Number(after.audits)).toBe(Number(before.audits) + 1);
        } else {
          const error = policyOutcome.reason as {
            code?: string;
            message?: string;
          };
          expect(error).toEqual(
            expect.objectContaining({
              code: "P0001",
              message: "FB_POLICY_CANDIDATE_MISMATCH",
            }),
          );
          const after = await policyCounts();
          expect(after).toEqual(before);
        }
      } else {
        expect(policyOutcome.status).toBe("fulfilled");
        if (policyOutcome.status !== "fulfilled") {
          throw new Error(
            `FB_F09_POLICY_INTERLEAVING_FAILED=${JSON.stringify({ operation, outcomes, phases: f09Phases })}`,
          );
        }
        expect(policyOutcome.value.rows).toHaveLength(1);
        expect(policyOutcome.value.rows[0].decision_class).toBe("DENY");
        const after = await policyCounts();
        expect(Number(after.decisions)).toBe(Number(before.decisions) + 1);
        expect(Number(after.audits)).toBe(Number(before.audits) + 1);
      }
      expect(f09Clients.size).toBe(0);
    }
    await assertInterleaving("PUBLISH");
    await assertInterleaving("REQUEST");
    await assertInterleaving("CONFIRM");
    expect(
      f09Phases.filter((phase) => phase.phase === "client-released"),
    ).toHaveLength(6);
    const chain = await pool.query(
      "SELECT event_sequence,event_type FROM freebyrd_platform_control.platform_restriction_event ORDER BY recorded_at,event_sequence",
    );
    expect(chain.rows.slice(-3)).toEqual([
      { event_sequence: "1", event_type: "PUBLISHED" },
      { event_sequence: "2", event_type: "RELEASE_REQUESTED" },
      { event_sequence: "3", event_type: "RELEASE_CONFIRMED" },
    ]);
    const actionAfter = await pool.query(
      "SELECT (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_reservation) AS reservations,(SELECT count(*)::int FROM freebyrd_action_ledger_delivery.canonical_event_outbox) AS outbox",
    );
    expect(actionAfter.rows).toEqual(actionBefore.rows);
  });
});
