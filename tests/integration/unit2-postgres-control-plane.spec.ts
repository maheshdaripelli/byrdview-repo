import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  PostgreSqlContainer,
  StartedPostgreSqlContainer,
} from "@testcontainers/postgresql";
import { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { appendFile, cp, mkdtemp, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import {
  applyUnit2Migrations,
  verifyUnit2DatabaseSchema,
  verifyUnit2MigrationManifest,
} from "../../apps/migration/src/main.js";

const IMAGE =
  "postgres:17.11-bookworm@sha256:639ab7ceb90e13123085b741fb31ef493fba25463002f6da665352e7b534b652";
const root = resolve(process.cwd());
const scopedTables = [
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
const roles = [
  "fb_api_runtime",
  "fb_migration",
  "fb_worker_runtime",
  "fb_provider_action_runtime",
  "fb_verification",
] as const;
let container: StartedPostgreSqlContainer;
let pool: Pool;
const ids = {
  tenantA: randomUUID(),
  tenantB: randomUUID(),
  locationA: randomUUID(),
  locationB: randomUUID(),
  principalA: randomUUID(),
  principalB: randomUUID(),
};
const hash = "b".repeat(64);
let auditEventA = "";
let auditEventB = "";

async function beginScoped(
  client: PoolClient,
  role: string,
  tenantId: string,
  principalId: string,
  correlationId: string,
  locationId?: string,
) {
  await client.query(`SET SESSION AUTHORIZATION ${role}`);
  await client.query("BEGIN");
  await client.query("SELECT set_config('app.tenant_id',$1,true)", [tenantId]);
  await client.query("SELECT set_config('app.principal_id',$1,true)", [
    principalId,
  ]);
  await client.query("SELECT set_config('app.correlation_id',$1,true)", [
    correlationId,
  ]);
  if (locationId)
    await client.query("SELECT set_config('app.location_id',$1,true)", [
      locationId,
    ]);
}
async function finish(client: PoolClient, commit = true) {
  try {
    await client.query(commit ? "COMMIT" : "ROLLBACK");
  } finally {
    await client.query("RESET SESSION AUTHORIZATION");
    client.release();
  }
}
async function asApi(
  tenantId: string,
  principalId: string,
  locationId: string | undefined,
  work: (client: PoolClient) => Promise<void>,
) {
  const client = await pool.connect();
  await beginScoped(
    client,
    "fb_api_runtime",
    tenantId,
    principalId,
    randomUUID(),
    locationId,
  );
  try {
    await work(client);
    await finish(client);
  } catch (error) {
    await finish(client, false);
    throw error;
  }
}
async function reserve(
  client: PoolClient,
  tenantId: string,
  locationId: string | null,
  consequenceKey: string,
  stableKey = consequenceKey,
) {
  const result = await client.query(
    "SELECT * FROM freebyrd_action_ledger_delivery.reserve_synthetic_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)",
    [
      tenantId,
      locationId,
      locationId ? "LOCATION" : "TENANT",
      randomUUID(),
      `consequence-${consequenceKey}`,
      randomUUID(),
      "SYNTHETIC",
      `action-${stableKey}`,
      "synthetic-non-authorizing-basis",
      randomUUID(),
      randomUUID(),
      randomUUID(),
      hash,
      "synthetic://unit2",
    ],
  );
  return result.rows[0] as {
    classification: string;
    action_reservation_id: string;
    normalized_consequence_id: string;
  };
}
async function expectPrivilegeDenied(
  role: string,
  statement: string,
  values: unknown[] = [],
) {
  const client = await pool.connect();
  try {
    await beginScoped(
      client,
      role,
      ids.tenantA,
      ids.principalA,
      randomUUID(),
      ids.locationA,
    );
    const denial = await client.query(statement, values).then(
      () => {
        throw new Error(`expected privilege denial for ${statement}`);
      },
      (error: unknown) => error as { code?: string; message?: string },
    );
    expect(denial.code).toBe("42501");
    if (statement.includes("DISABLE ROW LEVEL SECURITY"))
      expect(denial.message ?? "").toMatch(/must be owner|permission denied/i);
  } finally {
    try {
      await client.query("ROLLBACK");
      await client.query("RESET SESSION AUTHORIZATION");
    } finally {
      client.release();
    }
  }
}
async function provisionRequiredRoles(db: Pool | PoolClient) {
  await db.query(
    `DO $$ DECLARE role_name text; BEGIN FOREACH role_name IN ARRAY ARRAY['fb_migration','fb_api_runtime','fb_worker_runtime','fb_provider_action_runtime','fb_verification'] LOOP IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', role_name); ELSE EXECUTE format('ALTER ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', role_name); END IF; END LOOP; END $$;`,
  );
}
let connectionUri = "";

beforeAll(async () => {
  container = await new PostgreSqlContainer(IMAGE).start();
  connectionUri = container.getConnectionUri();
  pool = new Pool({ connectionString: connectionUri, max: 8 });
  const client = await pool.connect();
  try {
    await provisionRequiredRoles(client);
    await applyUnit2Migrations(client);
  } finally {
    client.release();
  }
}, 120000);
afterAll(async () => {
  await pool?.end();
  await container?.stop();
});

describe.sequential("Unit 2 PostgreSQL control plane", () => {
  it("verifies the four-file manifest, full migration metadata, checksum rejection, and no-op reapply", async () => {
    const manifest = await verifyUnit2MigrationManifest();
    expect(manifest.migrations).toHaveLength(4);
    expect(
      manifest.migrations.every((entry) => /^[0-9a-f]{64}$/.test(entry.sha256)),
    ).toBe(true);
    const temp = await mkdtemp(join(tmpdir(), "freebyrd-unit2-manifest-"));
    try {
      await cp(resolve(root, "db"), resolve(temp, "db"), { recursive: true });
      await appendFile(
        resolve(
          temp,
          "db/migrations/202609300004_unit2_reservation_outbox.sql",
        ),
        "\n-- synthetic tamper\n",
      );
      await expect(verifyUnit2MigrationManifest(temp)).rejects.toThrow(
        /FB_UNIT2_MIGRATION_MANIFEST_MISMATCH:CHECKSUM/,
      );
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
    const verification = await verifyUnit2DatabaseSchema(pool);
    expect(verification).toMatchObject({
      migrationCount: 4,
      scopedTableCount: 9,
      metadataCount: 4,
    });
    expect(verification.policies.length).toBeGreaterThanOrEqual(9);
    expect(verification.grants.length).toBeGreaterThan(0);
    const orderTemp = await mkdtemp(join(tmpdir(), "freebyrd-unit2-order-"));
    try {
      await cp(resolve(root, "db"), resolve(orderTemp, "db"), {
        recursive: true,
      });
      const checksumPath = resolve(
        orderTemp,
        "db/schema/unit2-migration-checksums.json",
      );
      const reordered = JSON.parse(
        await (await import("node:fs/promises")).readFile(checksumPath, "utf8"),
      );
      reordered.migrations.reverse();
      await (
        await import("node:fs/promises")
      ).writeFile(checksumPath, JSON.stringify(reordered));
      await expect(verifyUnit2MigrationManifest(orderTemp)).rejects.toThrow(
        /FB_UNIT2_MIGRATION_MANIFEST_MISMATCH:NAME_1/,
      );
    } finally {
      await rm(orderTemp, { recursive: true, force: true });
    }
    const before = await pool.query(
      "SELECT count(*)::int AS n FROM public.freebyrd_unit2_migrations",
    );
    const client = await pool.connect();
    try {
      await applyUnit2Migrations(client);
    } finally {
      client.release();
    }
    const after = await pool.query(
      "SELECT count(*)::int AS n FROM public.freebyrd_unit2_migrations",
    );
    expect(before.rows[0].n).toBe(4);
    expect(after.rows[0].n).toBe(4);
  });

  it("fails before dependent DDL for missing or overprivileged required roles", async () => {
    for (const mode of ["missing", "overprivileged"] as const) {
      const isolated = await new PostgreSqlContainer(IMAGE).start();
      const isolatedPool = new Pool({
        connectionString: isolated.getConnectionUri(),
      });
      const client = await isolatedPool.connect();
      try {
        if (mode === "overprivileged") {
          await provisionRequiredRoles(client);
          await client.query("ALTER ROLE fb_worker_runtime BYPASSRLS");
        }
        await expect(applyUnit2Migrations(client)).rejects.toThrow(
          mode === "missing"
            ? /FB_UNIT2_ROLE_PRECONDITION_MISSING/
            : /FB_UNIT2_ROLE_PRECONDITION_INVALID:fb_worker_runtime/,
        );
        await client.query("ROLLBACK");
        expect(
          (
            await client.query(
              "SELECT count(*)::int AS n FROM pg_namespace WHERE nspname LIKE 'freebyrd_%'",
            )
          ).rows[0].n,
        ).toBe(0);
        expect(
          (
            await client.query(
              "SELECT count(*)::int AS n FROM pg_extension WHERE extname='pgcrypto'",
            )
          ).rows[0].n,
        ).toBe(0);
      } finally {
        client.release();
        await isolatedPool.end();
        await isolated.stop();
      }
    }
  }, 120000);

  it("detects FORCE RLS and structural relationship drift", async () => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "ALTER TABLE freebyrd_tenant_location.tenant NO FORCE ROW LEVEL SECURITY",
      );
      await expect(verifyUnit2DatabaseSchema(client)).rejects.toThrow(
        /RLS_OR_OWNER_DRIFT/,
      );
      await client.query(
        "ALTER TABLE freebyrd_tenant_location.tenant FORCE ROW LEVEL SECURITY",
      );
      await client.query(
        "ALTER TABLE freebyrd_action_ledger_delivery.action_reservation DROP CONSTRAINT action_reservation_consequence_unique",
      );
      await expect(verifyUnit2DatabaseSchema(client)).rejects.toThrow(
        /RELATIONSHIP_OR_UNIQUENESS_DRIFT/,
      );
    } finally {
      try {
        await client.query("ROLLBACK");
      } catch {
        /* DDL failure can already abort the synthetic transaction. */
      }
      client.release();
    }
  });

  it("creates non-login, non-bypass roles and FORCE RLS on every scoped canonical table", async () => {
    const roleRows = await pool.query(
      "SELECT rolname,rolbypassrls,rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication FROM pg_roles WHERE rolname = ANY($1::text[]) ORDER BY rolname",
      [roles],
    );
    expect(roleRows.rows.map((row) => row.rolname)).toEqual([...roles].sort());
    expect(
      roleRows.rows.every(
        (row) =>
          !row.rolbypassrls &&
          !row.rolcanlogin &&
          !row.rolsuper &&
          !row.rolcreatedb &&
          !row.rolcreaterole &&
          !row.rolreplication,
      ),
    ).toBe(true);
    const tableRows = await pool.query(
      "SELECT n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) AS owner FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE (n.nspname,c.relname) IN (SELECT * FROM unnest($1::text[],$2::text[]))",
      [
        scopedTables.map(([schema]) => schema),
        scopedTables.map(([, table]) => table),
      ],
    );
    expect(tableRows.rows).toHaveLength(9);
    expect(
      tableRows.rows.every(
        (row) =>
          row.relrowsecurity &&
          row.relforcerowsecurity &&
          row.owner === "fb_migration",
      ),
    ).toBe(true);
    for (const role of [
      "fb_api_runtime",
      "fb_worker_runtime",
      "fb_provider_action_runtime",
      "fb_verification",
    ])
      for (const [schema, table] of scopedTables)
        expect(
          (
            await pool.query(
              "SELECT has_table_privilege($1,$2,'TRUNCATE') AS allowed",
              [role, `${schema}.${table}`],
            )
          ).rows[0].allowed,
        ).toBe(false);
  });

  it("proves FORCE RLS binds owner and seeds exact synthetic scopes", async () => {
    const owner = await pool.connect();
    try {
      await owner.query("SET SESSION AUTHORIZATION fb_migration");
      await expect(
        owner.query("SELECT * FROM freebyrd_tenant_location.tenant"),
      ).rejects.toThrow(/FB_SCOPE_MISSING_TENANT/);
    } finally {
      await owner.query("RESET SESSION AUTHORIZATION");
      owner.release();
    }
    await asApi(ids.tenantA, ids.principalA, undefined, async (client) => {
      await client.query(
        "INSERT INTO freebyrd_tenant_location.tenant(tenant_id,lifecycle_status) VALUES ($1,'ACTIVE')",
        [ids.tenantA],
      );
      await client.query(
        "INSERT INTO freebyrd_identity_scope.principal(tenant_id,principal_id,lifecycle_status) VALUES ($1,$2,'ACTIVE')",
        [ids.tenantA, ids.principalA],
      );
    });
    await asApi(ids.tenantB, ids.principalB, undefined, async (client) => {
      await client.query(
        "INSERT INTO freebyrd_tenant_location.tenant(tenant_id,lifecycle_status) VALUES ($1,'ACTIVE')",
        [ids.tenantB],
      );
      await client.query(
        "INSERT INTO freebyrd_identity_scope.principal(tenant_id,principal_id,lifecycle_status) VALUES ($1,$2,'ACTIVE')",
        [ids.tenantB, ids.principalB],
      );
    });
    await asApi(ids.tenantA, ids.principalA, ids.locationA, async (client) => {
      await client.query(
        "INSERT INTO freebyrd_tenant_location.location(tenant_id,location_id,lifecycle_status) VALUES ($1,$2,'ACTIVE')",
        [ids.tenantA, ids.locationA],
      );
      await client.query(
        "INSERT INTO freebyrd_identity_scope.principal_scope(principal_scope_id,tenant_id,principal_id,scope_kind,location_id,lifecycle_status) VALUES ($1,$2,$3,'LOCATION',$4,'ACTIVE')",
        [randomUUID(), ids.tenantA, ids.principalA, ids.locationA],
      );
    });
    await asApi(ids.tenantB, ids.principalB, ids.locationB, async (client) => {
      await client.query(
        "INSERT INTO freebyrd_tenant_location.location(tenant_id,location_id,lifecycle_status) VALUES ($1,$2,'ACTIVE')",
        [ids.tenantB, ids.locationB],
      );
    });
  });

  it("fails closed for malformed, mismatched, cross-tenant context and pool reuse", async () => {
    const missing = await pool.connect();
    try {
      await missing.query("SET SESSION AUTHORIZATION fb_api_runtime");
      await expect(
        missing.query("SELECT * FROM freebyrd_tenant_location.tenant"),
      ).rejects.toThrow(/FB_SCOPE_MISSING_TENANT/);
      await missing.query("BEGIN");
      await missing.query(
        "SELECT set_config('app.tenant_id','not-a-uuid',true)",
      );
      await expect(
        missing.query("SELECT * FROM freebyrd_tenant_location.tenant"),
      ).rejects.toThrow(/FB_SCOPE_MALFORMED_TENANT_ID/);
    } finally {
      try {
        await missing.query("ROLLBACK");
        await missing.query("RESET SESSION AUTHORIZATION");
      } finally {
        missing.release();
      }
    }
    await asApi(ids.tenantA, ids.principalA, ids.locationA, async (client) => {
      await expect(
        client.query("SELECT freebyrd_control.assert_scope_context('TENANT')"),
      ).rejects.toThrow(/LOCATION_PRESENT/);
    });
    await asApi(ids.tenantA, ids.principalA, undefined, async (client) => {
      await expect(
        client.query(
          "SELECT freebyrd_control.assert_scope_context('LOCATION')",
        ),
      ).rejects.toThrow(/LOCATION_REQUIRED/);
    });
    const cross = await pool.connect();
    await beginScoped(
      cross,
      "fb_api_runtime",
      ids.tenantA,
      ids.principalA,
      randomUUID(),
      ids.locationB,
    );
    try {
      await expect(
        reserve(cross, ids.tenantA, ids.locationB, "cross"),
      ).rejects.toThrow(/FB_SCOPE_WRONG_LOCATION/);
    } finally {
      await finish(cross, false);
    }
    const client = await pool.connect();
    try {
      await beginScoped(
        client,
        "fb_api_runtime",
        ids.tenantA,
        ids.principalA,
        randomUUID(),
      );
      await client.query("SAVEPOINT before_location");
      await client.query("SELECT set_config('app.location_id',$1,true)", [
        ids.locationA,
      ]);
      await client.query("ROLLBACK TO SAVEPOINT before_location");
      expect(
        (
          await client.query(
            "SELECT current_setting('app.location_id',true) AS value",
          )
        ).rows[0].value ?? "",
      ).toBe("");
      await expect(client.query("SELECT 1/0")).rejects.toThrow();
      await client.query("ROLLBACK");
      await client.query("RESET SESSION AUTHORIZATION");
      expect(
        (
          await client.query(
            "SELECT current_setting('app.tenant_id',true) AS value",
          )
        ).rows[0].value ?? "",
      ).toBe("");
    } finally {
      client.release();
    }
  });

  it("contains sequential and parallel A/B tenant reads/writes through timeout cancellation, retry and pool reuse", async () => {
    const scopedReadWrite = async (
      tenantId: string,
      principalId: string,
      locationId: string,
      key: string,
    ) => {
      const client = await pool.connect();
      await beginScoped(
        client,
        "fb_api_runtime",
        tenantId,
        principalId,
        randomUUID(),
        locationId,
      );
      try {
        const own = await client.query(
          "SELECT tenant_id FROM freebyrd_tenant_location.tenant ORDER BY tenant_id",
        );
        const foreign = await client.query(
          "SELECT tenant_id FROM freebyrd_tenant_location.tenant WHERE tenant_id=$1",
          [tenantId === ids.tenantA ? ids.tenantB : ids.tenantA],
        );
        const reservation = await reserve(client, tenantId, locationId, key);
        await finish(client);
        return { own, foreign, reservation };
      } catch (error) {
        await finish(client, false);
        throw error;
      }
    };
    const sequentialA = await scopedReadWrite(
      ids.tenantA,
      ids.principalA,
      ids.locationA,
      "sequential-a",
    );
    const sequentialB = await scopedReadWrite(
      ids.tenantB,
      ids.principalB,
      ids.locationB,
      "sequential-b",
    );
    expect(sequentialA.own.rows.map((row) => row.tenant_id)).toEqual([
      ids.tenantA,
    ]);
    expect(sequentialB.own.rows.map((row) => row.tenant_id)).toEqual([
      ids.tenantB,
    ]);
    expect(sequentialA.foreign.rows).toHaveLength(0);
    expect(sequentialB.foreign.rows).toHaveLength(0);
    const parallel = await Promise.all([
      scopedReadWrite(ids.tenantA, ids.principalA, ids.locationA, "parallel-a"),
      scopedReadWrite(ids.tenantB, ids.principalB, ids.locationB, "parallel-b"),
    ]);
    expect(parallel.map((entry) => entry.own.rows[0].tenant_id).sort()).toEqual(
      [ids.tenantA, ids.tenantB].sort(),
    );
    expect(parallel.every((entry) => entry.foreign.rows.length === 0)).toBe(
      true,
    );
    const oneConnectionPool = new Pool({
      connectionString: connectionUri,
      max: 1,
    });
    const timed = await oneConnectionPool.connect();
    try {
      await beginScoped(
        timed,
        "fb_api_runtime",
        ids.tenantA,
        ids.principalA,
        randomUUID(),
        ids.locationA,
      );
      await timed.query("SET LOCAL statement_timeout='10ms'");
      await expect(timed.query("SELECT pg_sleep(0.05)")).rejects.toThrow();
      await finish(timed, false);
      const retry = await oneConnectionPool.connect();
      await beginScoped(
        retry,
        "fb_api_runtime",
        ids.tenantB,
        ids.principalB,
        randomUUID(),
        ids.locationB,
      );
      expect(
        (
          await retry.query(
            "SELECT current_setting('app.tenant_id',true) AS tenant_id",
          )
        ).rows[0].tenant_id,
      ).toBe(ids.tenantB);
      expect(
        (
          await retry.query(
            "SELECT tenant_id FROM freebyrd_tenant_location.tenant",
          )
        ).rows.map((row) => row.tenant_id),
      ).toEqual([ids.tenantB]);
      await reserve(retry, ids.tenantB, ids.locationB, "retry-after-timeout");
      await finish(retry);
    } finally {
      await oneConnectionPool.end();
    }
  });

  it("denies direct runtime audit/ledger mutation, RLS disablement, definer execution, escalation, DDL and truncation", async () => {
    await expectPrivilegeDenied(
      "fb_api_runtime",
      "INSERT INTO freebyrd_evidence_audit.audit_event(audit_event_id) VALUES ($1)",
      [randomUUID()],
    );
    await expectPrivilegeDenied(
      "fb_api_runtime",
      "UPDATE freebyrd_evidence_audit.audit_event SET result_code='TAMPER'",
    );
    await expectPrivilegeDenied(
      "fb_api_runtime",
      "DELETE FROM freebyrd_evidence_audit.audit_event",
    );
    await expectPrivilegeDenied(
      "fb_api_runtime",
      "ALTER TABLE freebyrd_evidence_audit.audit_event DISABLE ROW LEVEL SECURITY",
    );
    await expectPrivilegeDenied(
      "fb_worker_runtime",
      "TRUNCATE freebyrd_evidence_audit.audit_event",
    );
    await expectPrivilegeDenied(
      "fb_worker_runtime",
      "CREATE TABLE freebyrd_tenant_location.unit2_forbidden(id integer)",
    );
    for (const [table, insert, update] of [
      [
        "normalized_consequence",
        "INSERT INTO freebyrd_action_ledger_delivery.normalized_consequence(normalized_consequence_id) VALUES ($1)",
        "UPDATE freebyrd_action_ledger_delivery.normalized_consequence SET action_kind='DENIED'",
      ],
      [
        "action_reservation",
        "INSERT INTO freebyrd_action_ledger_delivery.action_reservation(action_reservation_id) VALUES ($1)",
        "UPDATE freebyrd_action_ledger_delivery.action_reservation SET state='CANCELLED'",
      ],
      [
        "canonical_event_outbox",
        "INSERT INTO freebyrd_action_ledger_delivery.canonical_event_outbox(canonical_event_id) VALUES ($1)",
        "UPDATE freebyrd_action_ledger_delivery.canonical_event_outbox SET state='PENDING'",
      ],
    ] as const) {
      await expectPrivilegeDenied("fb_worker_runtime", insert, [randomUUID()]);
      await expectPrivilegeDenied("fb_worker_runtime", update);
      await expectPrivilegeDenied(
        "fb_worker_runtime",
        `DELETE FROM freebyrd_action_ledger_delivery.${table}`,
      );
    }
    await expectPrivilegeDenied(
      "fb_worker_runtime",
      "SELECT * FROM freebyrd_action_ledger_delivery.reserve_synthetic_action($1,$2,'LOCATION',$3,'x',$4,'X','x','synthetic',$5,$6,$7,$8,'synthetic://unit2')",
      [
        ids.tenantA,
        ids.locationA,
        randomUUID(),
        randomUUID(),
        randomUUID(),
        randomUUID(),
        randomUUID(),
        hash,
      ],
    );
    const escalation = await pool.connect();
    try {
      await escalation.query("SET SESSION AUTHORIZATION fb_api_runtime");
      await expect(
        escalation.query("SET ROLE fb_migration"),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await escalation.query("RESET SESSION AUTHORIZATION");
      escalation.release();
    }
  });

  it("writes audit/reservation/PENDING outbox atomically and detects every protected audit/head tamper", async () => {
    let consequenceA = "";
    await asApi(ids.tenantA, ids.principalA, ids.locationA, async (client) => {
      const row = await reserve(client, ids.tenantA, ids.locationA, "atomic");
      consequenceA = row.normalized_consequence_id;
      const audit = await client.query(
        "SELECT audit_event_id FROM freebyrd_evidence_audit.audit_event ORDER BY integrity_sequence DESC LIMIT 1",
      );
      auditEventA = audit.rows[0].audit_event_id;
      expect(
        (
          await client.query(
            "SELECT freebyrd_evidence_audit.verify_audit_chain($1) AS ok",
            [ids.tenantA],
          )
        ).rows[0].ok,
      ).toBe(true);
      expect(
        (
          await client.query(
            "SELECT state FROM freebyrd_action_ledger_delivery.canonical_event_outbox",
          )
        ).rows.every((row) => row.state === "PENDING"),
      ).toBe(true);
    });
    await asApi(ids.tenantB, ids.principalB, ids.locationB, async (client) => {
      await reserve(client, ids.tenantB, ids.locationB, "tenant-b-audit");
      auditEventB = (
        await client.query(
          "SELECT audit_event_id FROM freebyrd_evidence_audit.audit_event ORDER BY integrity_sequence DESC LIMIT 1",
        )
      ).rows[0].audit_event_id;
    });
    const owner = await pool.connect();
    try {
      await beginScoped(
        owner,
        "fb_migration",
        ids.tenantA,
        ids.principalA,
        randomUUID(),
        ids.locationA,
      );
      for (const [column, value] of [
        ["policy_ref", "policy-tamper"],
        ["config_ref", "config-tamper"],
        ["approval_ref", "approval-tamper"],
        ["evidence_ref", "evidence-tamper"],
        ["authority_code", "authority-tamper"],
        ["prior_state_ref", "prior-tamper"],
        ["resulting_state_ref", "result-tamper"],
        ["canonical_payload_hash", "c".repeat(64)],
      ]) {
        await owner.query("SAVEPOINT audit_tamper");
        await owner.query(
          `UPDATE freebyrd_evidence_audit.audit_event SET ${column}=$1 WHERE audit_event_id=$2`,
          [value, auditEventA],
        );
        expect(
          (
            await owner.query(
              "SELECT freebyrd_evidence_audit.verify_audit_chain($1) AS ok",
              [ids.tenantA],
            )
          ).rows[0].ok,
        ).toBe(false);
        await owner.query("ROLLBACK TO SAVEPOINT audit_tamper");
      }
      await owner.query("SAVEPOINT audit_version");
      await expect(
        owner.query(
          "UPDATE freebyrd_evidence_audit.audit_event SET integrity_hash_version=2 WHERE audit_event_id=$1",
          [auditEventA],
        ),
      ).rejects.toThrow();
      await owner.query("ROLLBACK TO SAVEPOINT audit_version");
      for (const statement of [
        "UPDATE freebyrd_evidence_audit.audit_head SET current_sequence=current_sequence+1 WHERE tenant_id=$1",
        "UPDATE freebyrd_evidence_audit.audit_head SET current_entry_hash=(CASE WHEN left(current_entry_hash,1)='0' THEN '1' ELSE '0' END) || substring(current_entry_hash FROM 2) WHERE tenant_id=$1",
      ]) {
        await owner.query("SAVEPOINT head_tamper");
        await owner.query(statement, [ids.tenantA]);
        expect(
          (
            await owner.query(
              "SELECT freebyrd_evidence_audit.verify_audit_chain($1) AS ok",
              [ids.tenantA],
            )
          ).rows[0].ok,
        ).toBe(false);
        await owner.query("ROLLBACK TO SAVEPOINT head_tamper");
      }
      const differentPreimage = await owner.query(
        "SELECT freebyrd_evidence_audit.audit_preimage_v1(audit_event_id,tenant_id,location_id,principal_id,actor_type,object_type,object_id,event_type,policy_ref,config_ref,approval_ref,evidence_ref,authority_code,result_code,prior_state_ref,resulting_state_ref,correlation_id,causation_id,stable_action_key,recorded_at,schema_version,canonical_payload_hash,integrity_sequence,2,previous_entry_hash) AS p FROM freebyrd_evidence_audit.audit_event WHERE audit_event_id=$1",
        [auditEventA],
      );
      const actualPreimage = await owner.query(
        "SELECT freebyrd_evidence_audit.audit_preimage_v1(audit_event_id,tenant_id,location_id,principal_id,actor_type,object_type,object_id,event_type,policy_ref,config_ref,approval_ref,evidence_ref,authority_code,result_code,prior_state_ref,resulting_state_ref,correlation_id,causation_id,stable_action_key,recorded_at,schema_version,canonical_payload_hash,integrity_sequence,integrity_hash_version,previous_entry_hash) AS p FROM freebyrd_evidence_audit.audit_event WHERE audit_event_id=$1",
        [auditEventA],
      );
      expect(differentPreimage.rows[0].p).not.toBe(actualPreimage.rows[0].p);
      await owner.query(
        "INSERT INTO freebyrd_action_ledger_delivery.normalized_consequence(normalized_consequence_id,tenant_id,location_id,scope_kind,normalized_consequence_key,action_kind) VALUES ($1,$2,$3,'LOCATION','cross-audit','SYNTHETIC')",
        [randomUUID(), ids.tenantA, ids.locationA],
      );
      const crossConsequence = (
        await owner.query(
          "SELECT normalized_consequence_id FROM freebyrd_action_ledger_delivery.normalized_consequence WHERE normalized_consequence_key='cross-audit'",
        )
      ).rows[0].normalized_consequence_id;
      await expect(
        owner.query(
          "INSERT INTO freebyrd_action_ledger_delivery.action_reservation(action_reservation_id,tenant_id,location_id,scope_kind,normalized_consequence_id,action_kind,stable_action_key,authorization_basis_ref,state,audit_event_id) VALUES ($1,$2,$3,'LOCATION',$4,'SYNTHETIC','cross-audit','synthetic','RESERVED',$5)",
          [
            randomUUID(),
            ids.tenantA,
            ids.locationA,
            crossConsequence,
            auditEventB,
          ],
        ),
      ).rejects.toThrow();
      await expect(
        owner.query(
          "INSERT INTO freebyrd_action_ledger_delivery.canonical_event_outbox(canonical_event_id,tenant_id,location_id,scope_kind,action_reservation_id,contract_version,payload_hash,payload_ref,state) SELECT $1,tenant_id,NULL,'TENANT',action_reservation_id,'unit2.synthetic.v1',$2,'synthetic://mismatch','PENDING' FROM freebyrd_action_ledger_delivery.action_reservation WHERE normalized_consequence_id=$3",
          [randomUUID(), hash, consequenceA],
        ),
      ).rejects.toThrow();
    } finally {
      await finish(owner, false);
    }
  });

  it("returns one reservation for duplicate consequence under same/different action keys and preserves legitimate distinct events", async () => {
    const run = async (
      locationId: string | null,
      consequenceKey: string,
      stableKey = consequenceKey,
    ) => {
      const client = await pool.connect();
      await beginScoped(
        client,
        "fb_api_runtime",
        ids.tenantA,
        ids.principalA,
        randomUUID(),
        locationId ?? undefined,
      );
      try {
        const row = await reserve(
          client,
          ids.tenantA,
          locationId,
          consequenceKey,
          stableKey,
        );
        await finish(client);
        return row;
      } catch (error) {
        await finish(client, false);
        throw error;
      }
    };
    const sameKey = await Promise.all([
      run(ids.locationA, "concurrent-location"),
      run(ids.locationA, "concurrent-location"),
    ]);
    expect(new Set(sameKey.map((row) => row.action_reservation_id)).size).toBe(
      1,
    );
    const sameConsequenceDifferentKeys = await Promise.all([
      run(ids.locationA, "same-consequence-different-key", "one"),
      run(ids.locationA, "same-consequence-different-key", "two"),
    ]);
    expect(
      new Set(
        sameConsequenceDifferentKeys.map((row) => row.action_reservation_id),
      ).size,
    ).toBe(1);
    expect(
      new Set(
        sameConsequenceDifferentKeys.map(
          (row) => row.normalized_consequence_id,
        ),
      ).size,
    ).toBe(1);
    const tenant = await Promise.all([
      run(null, "concurrent-tenant"),
      run(null, "concurrent-tenant"),
    ]);
    expect(new Set(tenant.map((row) => row.action_reservation_id)).size).toBe(
      1,
    );
    const separateScope = await Promise.all([
      run(ids.locationA, "same-key-different-scope"),
      run(null, "same-key-different-scope"),
    ]);
    expect(
      new Set(separateScope.map((row) => row.action_reservation_id)).size,
    ).toBe(2);
    const distinct = await Promise.all([
      run(ids.locationA, "distinct-a"),
      run(ids.locationA, "distinct-b"),
    ]);
    expect(new Set(distinct.map((row) => row.action_reservation_id)).size).toBe(
      2,
    );
  });

  it("rolls back audit, reservation-write and outbox failure and retains PENDING outbox across worker restart simulation", async () => {
    await expect(
      asApi(ids.tenantA, ids.principalA, ids.locationA, async (client) => {
        await client.query(
          "SELECT set_config('app.unit2_inject_audit_failure','true',true)",
        );
        await reserve(client, ids.tenantA, ids.locationA, "audit-rollback");
      }),
    ).rejects.toThrow(/INJECTED_AUDIT_FAILURE/);
    await expect(
      asApi(ids.tenantA, ids.principalA, ids.locationA, async (client) => {
        await client.query(
          "SELECT set_config('app.unit2_inject_reservation_failure','true',true)",
        );
        await reserve(
          client,
          ids.tenantA,
          ids.locationA,
          "reservation-rollback",
        );
      }),
    ).rejects.toThrow(/INJECTED_RESERVATION_FAILURE/);
    await expect(
      asApi(ids.tenantA, ids.principalA, ids.locationA, async (client) => {
        await client.query(
          "SELECT set_config('app.unit2_inject_outbox_failure','true',true)",
        );
        await reserve(client, ids.tenantA, ids.locationA, "outbox-rollback");
      }),
    ).rejects.toThrow(/INJECTED_OUTBOX_FAILURE/);
    for (const [table, column, values] of [
      [
        "freebyrd_action_ledger_delivery.normalized_consequence",
        "normalized_consequence_key",
        [
          "consequence-audit-rollback",
          "consequence-reservation-rollback",
          "consequence-outbox-rollback",
        ],
      ],
      [
        "freebyrd_action_ledger_delivery.action_reservation",
        "stable_action_key",
        [
          "action-audit-rollback",
          "action-reservation-rollback",
          "action-outbox-rollback",
        ],
      ],
      [
        "freebyrd_evidence_audit.audit_event",
        "stable_action_key",
        [
          "action-audit-rollback",
          "action-reservation-rollback",
          "action-outbox-rollback",
        ],
      ],
    ] as const)
      expect(
        (
          await pool.query(
            `SELECT count(*)::int AS n FROM ${table} WHERE ${column}=ANY($1::text[])`,
            [values],
          )
        ).rows[0].n,
      ).toBe(0);
    const readPending = async (workerPool: Pool) => {
      const worker = await workerPool.connect();
      await beginScoped(
        worker,
        "fb_worker_runtime",
        ids.tenantA,
        ids.principalA,
        randomUUID(),
        ids.locationA,
      );
      try {
        const pending = await worker.query(
          "SELECT canonical_event_id,state FROM freebyrd_action_ledger_delivery.canonical_event_outbox ORDER BY canonical_event_id",
        );
        expect(pending.rows.length).toBeGreaterThan(0);
        expect(pending.rows.every((row) => row.state === "PENDING")).toBe(true);
        return pending.rows.map((row) => row.canonical_event_id);
      } finally {
        await finish(worker, false);
      }
    };
    const firstWorkerPool = new Pool({
      connectionString: connectionUri,
      max: 1,
    });
    const beforeRestart = await readPending(firstWorkerPool);
    await firstWorkerPool.end();
    const restartedWorkerPool = new Pool({
      connectionString: connectionUri,
      max: 1,
    });
    try {
      const afterRestart = await readPending(restartedWorkerPool);
      expect(afterRestart).toEqual(beforeRestart);
    } finally {
      await restartedWorkerPool.end();
    }
  });
});
