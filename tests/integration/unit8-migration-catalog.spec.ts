import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  applyUnit8Migrations,
  expectedUnit8MigrationNames,
  exportUnit8Catalog,
} from "../../apps/migration/src/unit8.js";
import { unit8 as u8 } from "../../packages/modules/migration-readiness/src/index.js";
import {
  count,
  expectFailure,
  READINESS_DEFINER,
  READINESS_RUNTIME,
  RECOVERY_AUTHORITY,
  seedTenant,
  startU8Database,
  TARGET_DEFINER,
  U8,
  type U8Database,
} from "../fixtures/unit8/harness.js";

/**
 * Unit 8 migration/catalog proof (work order §6.3, §7.2): M601 -> M602 -> M603 apply once in order and fail on reapply;
 * metadata-only exports show zero removals and only the declared predecessor additions; exact ACL/RLS/type/function/
 * role/policy posture; the empty-then-one-row registry; fixture-only target status; no predecessor mutation.
 */
let db: U8Database;
const label = process.env.FREEBYRD_U8_RUN_LABEL ?? "unit8-migration-catalog";

beforeAll(async () => {
  db = await startU8Database(label);
}, 600_000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

const key = (r: Record<string, unknown>) =>
  JSON.stringify(
    r,
    Object.keys(r)
      .filter((k) => k !== "created_at")
      .sort(),
  );

describe("U8 migration order, register and reapply", () => {
  it("applies exactly M601 -> M602 -> M603 once, in order, into the U8-owned register only", async () => {
    expect(db.u8Applied).toEqual(
      expectedUnit8MigrationNames.map((n) => n.replace(/\.sql$/, "")),
    );
    const rows = (
      await db.pool.query(
        `SELECT migration_id, manifest_stage FROM ${U8}.unit8_migration_metadata ORDER BY migration_id`,
      )
    ).rows;
    expect(rows).toEqual([
      { migration_id: "202610010601", manifest_stage: u8.U8_STAGE },
      { migration_id: "202610010602", manifest_stage: u8.U8_STAGE },
      { migration_id: "202610010603", manifest_stage: u8.U8_STAGE },
    ]);
    expect(
      await count(
        db.pool,
        "SELECT 1 FROM freebyrd_agent_gateway_orchestration.unit7_migration_metadata WHERE migration_id LIKE '2026100106%'",
      ),
    ).toBe(0);
  });

  it("a second runner pass applies nothing; re-executing any U8 migration fails closed on collision", async () => {
    const client = await db.pool.connect();
    try {
      const applied: string[] = [];
      await applyUnit8Migrations(client, (id) => applied.push(id));
      expect(applied).toHaveLength(3);
      expect(
        await count(db.pool, "SELECT 1 FROM public.freebyrd_unit8_migrations"),
      ).toBe(3);
      for (const name of expectedUnit8MigrationNames) {
        const sql = await readFile(
          resolve("db/migrations/unit8", name),
          "utf8",
        );
        const failure = await expectFailure(client.query(sql));
        expect(failure.message).toMatch(
          /FB_UNIT8_CATALOG_COLLISION|FB_UNIT8_PREDECESSOR_REGISTRY_NOT_EMPTY/,
        );
      }
    } finally {
      client.release();
    }
  });

  it("the read-only verification SQL passes after M603", async () => {
    await db.pool.query(
      await readFile(resolve("db/verification/unit8-verification.sql"), "utf8"),
    );
  });
});

describe("U8 metadata-only catalog delta (pre-M601 vs post-M603)", () => {
  it("zero removals in every dimension; outside the U8 schema only the six definer grants and the RI triggers appear", async () => {
    const outside: string[] = [];
    for (const [dimension, rows] of Object.entries(db.u8After)) {
      const before = db.u8Before[dimension] ?? [];
      const pre = new Set(before.map(key));
      const post = new Set(rows.map(key));
      expect({
        dimension,
        removed: before.filter((r) => !post.has(key(r))).length,
      }).toEqual({ dimension, removed: 0 });
      if (
        [
          "unit8_migration_metadata",
          "role_attributes",
          "role_memberships",
        ].includes(dimension)
      )
        continue;
      for (const r of rows.filter((x) => !pre.has(key(x)))) {
        const ns = (r.nspname ?? r.schemaname) as string | undefined;
        if (ns === U8) continue;
        outside.push(
          `${dimension}|${ns}|${String(r.proname ?? r.relname ?? r.typname ?? "")}|${String(r.grantee ?? "")}|${String(r.privilege_type ?? r.conname ?? "")}`,
        );
      }
    }
    const fks = [
      ["freebyrd_tenant_location", "tenant", "source_inventory_tenant_fk"],
      ["freebyrd_tenant_location", "location", "source_inventory_location_fk"],
      ["freebyrd_identity_scope", "principal", "source_inventory_principal_fk"],
      [
        "freebyrd_tenant_location",
        "tenant",
        "migration_rehearsal_run_tenant_fk",
      ],
      [
        "freebyrd_tenant_location",
        "location",
        "migration_rehearsal_run_location_fk",
      ],
      [
        "freebyrd_identity_scope",
        "principal",
        "migration_rehearsal_run_principal_fk",
      ],
    ];
    expect(outside.sort()).toEqual(
      [
        `schema_acl|freebyrd_control||${READINESS_DEFINER}|USAGE`,
        `schema_acl|freebyrd_evidence_audit||${READINESS_DEFINER}|USAGE`,
        `functions|freebyrd_control|require_uuid_setting|${READINESS_DEFINER}|EXECUTE`,
        `functions|freebyrd_control|optional_location_id|${READINESS_DEFINER}|EXECUTE`,
        `functions|freebyrd_control|assert_scope_context|${READINESS_DEFINER}|EXECUTE`,
        `functions|freebyrd_evidence_audit|append_audit_event|${READINESS_DEFINER}|EXECUTE`,
        ...fks.flatMap(([n, r, c]) =>
          [0, 1].map(() => `triggers|${n}|${r}||${c}`),
        ),
      ].sort(),
    );
    for (const dimension of ["role_attributes", "role_memberships"]) {
      const pre = new Set((db.u8Before[dimension] ?? []).map(key));
      for (const r of (db.u8After[dimension] ?? []).filter(
        (x) => !pre.has(key(x)),
      ))
        expect(Object.values(u8.U8_ROLES)).toContain(
          String(r.rolname ?? r.parent_role),
        );
    }
    const fresh = await exportUnit8Catalog(db.pool);
    expect(fresh.unit8_migration_metadata).toHaveLength(3);
  });
});

describe("U8 ACL, RLS, roles and registry posture", () => {
  it("no runtime, recovery or target role has a relation, column or sequence privilege outside its roster", async () => {
    for (const role of [READINESS_RUNTIME, RECOVERY_AUTHORITY])
      expect(
        await count(
          db.pool,
          `SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname LIKE 'freebyrd%' AND c.relkind IN ('r','p','v','m','S','f')
              AND (has_table_privilege($1, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                   OR has_any_column_privilege($1, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES'))`,
          [role],
        ),
      ).toBe(0);
    expect(
      (
        await db.pool.query(
          `SELECT n.nspname || '.' || c.relname AS rel FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname LIKE 'freebyrd%' AND c.relkind = 'r' AND has_table_privilege($1, c.oid, 'SELECT,INSERT,UPDATE,DELETE')`,
          [TARGET_DEFINER],
        )
      ).rows.map((r) => r.rel),
    ).toEqual([`${U8}.synthetic_rehearsal_target_status`]);
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM pg_class c WHERE c.relnamespace = '${U8}'::regnamespace AND c.relkind = 'r' AND NOT (c.relrowsecurity AND c.relforcerowsecurity)`,
      ),
    ).toBe(0);
  });

  it("the sealed reader is executable only by the readiness definer; no runtime/recovery/PUBLIC role can call it", async () => {
    const fn = u8.U8_TARGET.functionIdentity;
    expect(
      (
        await db.pool.query(
          "SELECT has_function_privilege($1, $2, 'EXECUTE') AS ok",
          [READINESS_DEFINER, fn],
        )
      ).rows[0].ok,
    ).toBe(true);
    for (const role of [
      READINESS_RUNTIME,
      RECOVERY_AUTHORITY,
      "fb_api_runtime",
      "fb_worker_runtime",
      "fb_agent_gateway_runtime",
    ])
      expect({
        role,
        ok: (
          await db.pool.query(
            "SELECT has_function_privilege($1, $2, 'EXECUTE') AS ok",
            [role, fn],
          )
        ).rows[0].ok,
      }).toEqual({ role, ok: false });
  });

  it("exactly four roles, the two SET-only memberships, and no Unit 9 role", async () => {
    const members = (
      await db.pool.query(
        `SELECT pg_get_userbyid(roleid) AS role, pg_get_userbyid(member) AS member, set_option, inherit_option, admin_option
         FROM pg_auth_members WHERE pg_get_userbyid(roleid) = ANY($1) OR pg_get_userbyid(member) = ANY($1) ORDER BY 1`,
        [Object.values(u8.U8_ROLES)],
      )
    ).rows;
    expect(members).toEqual(
      [...u8.U8_SET_ONLY_DEFINERS].sort().map((role) => ({
        role,
        member: "fb_migration",
        set_option: true,
        inherit_option: false,
        admin_option: false,
      })),
    );
    expect(
      await count(
        db.pool,
        "SELECT 1 FROM pg_roles WHERE rolname = 'fb_read_model_export_definer'",
      ),
    ).toBe(0);
  });

  it("the registry holds exactly the one literal row; target status is still empty (fixture-only, seeded later)", async () => {
    const rows = (
      await db.pool.query(`SELECT * FROM ${U8}.rehearsal_target_registry`)
    ).rows;
    expect(rows).toHaveLength(1);
    const digests = u8.targetRegistryDigests();
    expect(rows[0]).toMatchObject({
      registry_code: u8.U8_TARGET.registryCode,
      target_contract_name: u8.U8_TARGET.contractName,
      target_function_identity: u8.U8_TARGET.functionIdentity,
      target_owner_role: u8.U8_TARGET.ownerRole,
      read_only: true,
      availability_posture: u8.U8_TARGET.availabilityPosture,
    });
    expect(
      Buffer.from(rows[0].request_return_contract_digest).equals(
        digests.requestReturnContract,
      ),
    ).toBe(true);
    expect(Buffer.from(rows[0].registry_digest).equals(digests.registry)).toBe(
      true,
    );
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${U8}.synthetic_rehearsal_target_status`,
      ),
    ).toBe(0);
    const second = await expectFailure(
      db.pool.query(
        `INSERT INTO ${U8}.rehearsal_target_registry SELECT * FROM ${U8}.rehearsal_target_registry`,
      ),
    );
    expect(second.code).toBe("23505");
  });

  it("the Unit 7 route registry is still the four literal UNAVAILABLE rows", async () => {
    const routes = (
      await db.pool.query(
        "SELECT route_code, availability_state FROM freebyrd_agent_gateway_orchestration.gateway_target_route ORDER BY route_code",
      )
    ).rows;
    expect(routes).toHaveLength(4);
    expect(routes.every((r) => r.availability_state === "UNAVAILABLE")).toBe(
      true,
    );
  });

  it("absent context and cross-tenant reads are denied for the definer by forced RLS", async () => {
    const a = await seedTenant(db.pool);
    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SET LOCAL ROLE ${READINESS_DEFINER}`);
      const failure = await expectFailure(
        client.query(`SELECT count(*) FROM ${U8}.source_inventory`),
      );
      expect(failure.message).toMatch(/FB_SCOPE_MISSING_TENANT_ID/);
      await client.query("ROLLBACK");
      await client.query("BEGIN");
      await client.query(`SET LOCAL ROLE ${READINESS_DEFINER}`);
      await client.query(
        "SELECT set_config('app.tenant_id',$1,true), set_config('app.location_id','',true)",
        [a.tenantId],
      );
      expect(
        Number(
          (
            await client.query(
              `SELECT count(*) AS n FROM ${U8}.migration_rehearsal_run WHERE tenant_id <> $1`,
              [a.tenantId],
            )
          ).rows[0].n,
        ),
      ).toBe(0);
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  });
});
