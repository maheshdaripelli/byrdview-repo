import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { PoolClient } from "pg";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");

const UNIT2_FILES = [
  "db/migrations/202609300001_unit2_roles_and_schemas.sql",
  "db/migrations/202609300002_unit2_scope_and_rls.sql",
  "db/migrations/202609300003_unit2_append_only_audit.sql",
  "db/migrations/202609300004_unit2_reservation_outbox.sql",
] as const;

const ACCOUNT_FILE = "db/revisions/people-and-access/202611100001_account.sql";
const MANY_STORES_FILE =
  "db/revisions/people-and-access/202611160001_many_stores.sql";

const ROLES = [
  "fb_migration",
  "fb_api_runtime",
  "fb_worker_runtime",
  "fb_provider_action_runtime",
  "fb_verification",
] as const;

const REGISTER =
  "freebyrd_identity_scope.register_operator_v1(text,text,text,text)";

/** Splits a migration file into statements the driver can run one at a time. */
export function sqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let i = 0;
  while (i < sql.length) {
    if (sql.startsWith("--", i)) {
      const end = sql.indexOf("\n", i);
      const next = end < 0 ? sql.length : end + 1;
      current += sql.slice(i, next);
      i = next;
      continue;
    }
    if (sql.startsWith("/*", i)) {
      let depth = 1;
      current += "/*";
      i += 2;
      while (i < sql.length && depth > 0) {
        if (sql.startsWith("/*", i)) {
          depth += 1;
          current += "/*";
          i += 2;
        } else if (sql.startsWith("*/", i)) {
          depth -= 1;
          current += "*/";
          i += 2;
        } else {
          current += sql[i];
          i += 1;
        }
      }
      if (depth !== 0) throw new Error("Unclosed block comment in SQL.");
      continue;
    }
    if (sql[i] === "'") {
      const end = closingQuote(sql, i);
      current += sql.slice(i, end);
      i = end;
      continue;
    }
    const dollar = dollarQuoteAt(sql, i);
    if (dollar) {
      const end = sql.indexOf(dollar, i + dollar.length);
      if (end < 0) throw new Error("Unclosed dollar quote in SQL.");
      const next = end + dollar.length;
      current += sql.slice(i, next);
      i = next;
      continue;
    }
    if (sql[i] === ";") {
      pushStatement(statements, current);
      current = "";
      i += 1;
      continue;
    }
    current += sql[i];
    i += 1;
  }
  pushStatement(statements, current);
  return statements;
}

/**
 * Installs Businesses and stores and People and their access scope when this
 * database does not have them yet. The duty schema alone cannot register a person.
 */
export async function applyManyStores(client: PoolClient): Promise<void> {
  const ready = await client.query<{ present: boolean }>(
    "SELECT to_regprocedure($1) IS NOT NULL AS present",
    [REGISTER],
  );
  if (!ready.rows[0]?.present) return;
  const member = await client.query<{ can_set: boolean }>(
    "SELECT pg_has_role(current_user, 'fb_migration', 'SET') AS can_set",
  );
  if (member.rows[0]?.can_set) {
    const duty = await client.query<{ role: string }>(
      "SELECT current_user AS role",
    );
    const role = duty.rows[0]?.role ?? "";
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(role)) {
      throw new Error(
        "Many stores was not installed: the database login name cannot receive schema rights.",
      );
    }
    await client.query("SET ROLE fb_migration");
    await client.query(
      `GRANT CREATE ON SCHEMA freebyrd_identity_scope, freebyrd_tenant_location TO ${role}`,
    );
    await client.query("RESET ROLE");
  }
  const owned = await client.query<{ owns: boolean }>(
    `SELECT pg_get_userbyid(p.proowner) = current_user AS owns
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'freebyrd_tenant_location'
        AND p.proname = 'onboard_store_v1'`,
  );
  if (!owned.rows[0]?.owns) {
    const installed = await client.query<{ present: boolean }>(
      "SELECT to_regprocedure('freebyrd_identity_scope.list_stores_v1(uuid, uuid)') IS NOT NULL AS present",
    );
    if (installed.rows[0]?.present) return;
    throw new Error(
      "Many stores was not installed. The database owner must apply db/revisions/people-and-access/202611160001_many_stores.sql",
    );
  }
  await runSql(
    client,
    await readFile(resolve(root, MANY_STORES_FILE), "utf8"),
    MANY_STORES_FILE,
  );
}

export async function installPeopleAndAccess(
  client: PoolClient,
): Promise<void> {
  const duty = await dutyRole(client);
  await client.query("SELECT set_config('byrdview.duty_role', $1, false)", [
    duty,
  ]);
  const installed = await client.query<{ present: boolean }>(
    "SELECT to_regprocedure($1) IS NOT NULL AS present",
    [REGISTER],
  );
  if (installed.rows[0]?.present) {
    const allowed = await client.query<{ can: boolean }>(
      "SELECT has_function_privilege(current_user, $1, 'EXECUTE') AS can",
      [REGISTER],
    );
    if (!allowed.rows[0]?.can) await grantAsMigration(client);
    return;
  }
  console.log("Installing People and their access scope.");
  try {
    await ensureRoles(client);
    await applyUnit2(client);
    await applyAccount(client);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `People and their access scope was not installed: ${message}`,
      { cause: error },
    );
  }
  console.log("People and their access scope is installed.");
}

async function dutyRole(client: PoolClient): Promise<string> {
  const result = await client.query<{ role: string }>(
    "SELECT current_user AS role",
  );
  const role = result.rows[0]?.role ?? "";
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(role)) {
    throw new Error(
      "People and their access scope was not installed: the database login name cannot receive the account functions.",
    );
  }
  return role;
}

async function ensureRoles(client: PoolClient): Promise<void> {
  for (const role of ROLES) {
    const found = await client.query(
      "SELECT 1 FROM pg_roles WHERE rolname = $1",
      [role],
    );
    if ((found.rowCount ?? 0) === 0) {
      await client.query(
        `CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
      );
    }
  }
  const database = await client.query<{ statement: string }>(
    "SELECT format('GRANT CREATE ON DATABASE %I TO fb_migration', current_database()) AS statement",
  );
  await client.query(database.rows[0].statement);
  const member = await client.query<{ can_set: boolean }>(
    "SELECT pg_has_role(current_user, 'fb_migration', 'SET') AS can_set",
  );
  if (!member.rows[0]?.can_set) {
    const grant = await client.query<{ statement: string }>(
      "SELECT format('GRANT fb_migration TO %I', current_user) AS statement",
    );
    await client.query(grant.rows[0].statement);
  }
}

async function applyUnit2(client: PoolClient): Promise<void> {
  const tenant = await client.query<{ present: boolean }>(
    "SELECT to_regclass('freebyrd_tenant_location.tenant') IS NOT NULL AS present",
  );
  if (tenant.rows[0]?.present) return;
  await client.query("BEGIN");
  try {
    for (const file of UNIT2_FILES) {
      await runSql(client, await readFile(resolve(root, file), "utf8"), file);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

async function applyAccount(client: PoolClient): Promise<void> {
  // The database login owns these functions. Row security on the sealed tables
  // still applies to that login, so the functions set the tenant before they write.
  await client.query("BEGIN");
  try {
    await client.query("SET ROLE fb_migration");
    await client.query(`
      DO $grant_schema$
      DECLARE duty text := current_setting('byrdview.duty_role');
      BEGIN
        EXECUTE format(
          'GRANT USAGE, CREATE ON SCHEMA freebyrd_identity_scope, freebyrd_tenant_location TO %I',
          duty
        );
        EXECUTE format(
          'GRANT USAGE ON SCHEMA freebyrd_evidence_audit, freebyrd_control TO %I',
          duty
        );
        EXECUTE format(
          'GRANT SELECT, INSERT, REFERENCES ON freebyrd_tenant_location.tenant, freebyrd_tenant_location.location, freebyrd_identity_scope.principal, freebyrd_identity_scope.principal_scope TO %I',
          duty
        );
        EXECUTE format(
          'GRANT EXECUTE ON FUNCTION freebyrd_control.require_uuid_setting(text), freebyrd_control.optional_location_id(), freebyrd_control.visible_location_for_context(uuid, uuid) TO %I',
          duty
        );
        EXECUTE format(
          'GRANT EXECUTE ON FUNCTION freebyrd_evidence_audit.append_audit_event(uuid, uuid, uuid, uuid, text, text, uuid, text, text, uuid, uuid, text, text) TO %I',
          duty
        );
      END
      $grant_schema$;
    `);
    await client.query("RESET ROLE");
    await runSql(
      client,
      await readFile(resolve(root, ACCOUNT_FILE), "utf8"),
      ACCOUNT_FILE,
    );
    await grantDuty(client);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

async function grantAsMigration(client: PoolClient): Promise<void> {
  await client.query("BEGIN");
  try {
    await grantDuty(client);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

async function grantDuty(client: PoolClient): Promise<void> {
  await client.query(`
    DO $grant_duty$
    DECLARE duty text := current_setting('byrdview.duty_role');
    BEGIN
      EXECUTE format(
        'GRANT USAGE ON SCHEMA freebyrd_identity_scope, freebyrd_tenant_location TO %I',
        duty
      );
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION freebyrd_identity_scope.register_operator_v1(text, text, text, text) TO %I',
        duty
      );
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION freebyrd_tenant_location.onboard_store_v1(uuid, uuid, text, text, text) TO %I',
        duty
      );
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION freebyrd_identity_scope.register_staff_v1(uuid, uuid, uuid, text, text, text) TO %I',
        duty
      );
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION freebyrd_identity_scope.lookup_login_v1(text) TO %I',
        duty
      );
    END
    $grant_duty$;
  `);
}

async function runSql(
  client: PoolClient,
  sql: string,
  label: string,
): Promise<void> {
  for (const statement of sqlStatements(sql)) {
    try {
      await client.query(statement);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${label} failed: ${message}`, { cause: error });
    }
  }
}

function pushStatement(statements: string[], current: string): void {
  if (codeText(current).length > 0) statements.push(current.trim());
}

function codeText(sql: string): string {
  return sqlStatementsRaw(sql).join("");
}

function sqlStatementsRaw(sql: string): string[] {
  const kept: string[] = [];
  let i = 0;
  let code = "";
  while (i < sql.length) {
    if (sql.startsWith("--", i)) {
      const end = sql.indexOf("\n", i);
      i = end < 0 ? sql.length : end + 1;
      continue;
    }
    if (sql.startsWith("/*", i)) {
      let depth = 1;
      i += 2;
      while (i < sql.length && depth > 0) {
        if (sql.startsWith("/*", i)) {
          depth += 1;
          i += 2;
        } else if (sql.startsWith("*/", i)) {
          depth -= 1;
          i += 2;
        } else {
          i += 1;
        }
      }
      continue;
    }
    code += sql[i];
    i += 1;
  }
  if (code.trim().length > 0) kept.push(code);
  return kept;
}

function closingQuote(sql: string, start: number): number {
  let i = start + 1;
  while (i < sql.length) {
    if (sql[i] === "'" && sql[i + 1] === "'") {
      i += 2;
      continue;
    }
    if (sql[i] === "'") return i + 1;
    i += 1;
  }
  throw new Error("Unclosed string in SQL.");
}

function dollarQuoteAt(sql: string, start: number): string | null {
  if (sql[start] !== "$") return null;
  const match = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(start));
  return match ? match[0] : null;
}
