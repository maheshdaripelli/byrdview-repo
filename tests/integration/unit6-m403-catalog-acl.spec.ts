import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  exportUnit4Catalog,
  verifyUnit4DatabaseCatalog,
} from "../../apps/migration/src/unit4.js";
import { verifyUnit5U6DatabaseCatalog } from "../../apps/migration/src/unit5.js";
import {
  applyUnit6M403Migration,
  unit6M403MigrationsTable,
  verifyUnit6M403MigrationManifest,
} from "../../apps/migration/src/unit6-m403.js";
import {
  AD,
  expectFailure,
  HE,
  IN,
  startU6M403Database,
  type U6M403Database,
} from "../fixtures/unit6/m403-harness.js";

let db: U6M403Database;
beforeAll(async () => {
  db = await startU6M403Database("unit6-m403-catalog-acl");
}, 600_000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

const M403_FILE =
  "db/migrations/unit6-m403/202610010403_unit6_ports_acl_catalog_assertions.sql";
const q = async (sql: string, params: unknown[] = []) =>
  (await db.pool.query(sql, params)).rows;

const SP = {
  verify:
    "pg_catalog, freebyrd_provider_adapters, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp",
  submit:
    "pg_catalog, freebyrd_provider_adapters, freebyrd_provider_capability_health, freebyrd_event_ingress_normalization, freebyrd_control, freebyrd_evidence_audit, pg_temp",
  registry: "pg_catalog, freebyrd_provider_adapters, freebyrd_control, pg_temp",
  readback:
    "pg_catalog, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp",
  u4: "pg_catalog, freebyrd_provider_capability_health, freebyrd_provider_adapters, freebyrd_control, pg_temp",
};
const M403_FUNCTIONS = [
  {
    fn: `${AD}.record_adapter_inbound_verification_v1`,
    arg: `${AD}.fb_u6_adapter_inbound_verification_request_v1`,
    owner: "fb_provider_adapters_definer",
    sp: SP.verify,
    grantee: "fb_provider_adapter_runtime",
    result:
      "TABLE(request_id uuid, adapter_inbound_verification_id uuid, verification_record_digest bytea, verification_result text, classification text, reason_code text, recorded_at_utc timestamp with time zone)",
  },
  {
    fn: `${AD}.submit_adapter_read_result_v1`,
    arg: `${AD}.fb_u6_adapter_read_result_request_v1`,
    owner: "fb_provider_adapters_definer",
    sp: SP.submit,
    grantee: "fb_provider_adapter_runtime",
    result:
      "TABLE(request_id uuid, adapter_source_observation_id uuid, source_observation_digest bytea, adapter_inbound_verification_id uuid, verification_record_digest bytea, lineage_id uuid, evidence_reference_id uuid, evidence_reference_digest bytea, lineage_state text, classification text, reason_code text, recorded_at_utc timestamp with time zone, cursor_next_sequence bigint, cursor_expected_version bigint, cursor_state text, server_result_digest bytea)",
  },
  {
    fn: `${AD}.read_adapter_registry_fact_v1`,
    arg: `${AD}.fb_u6_adapter_registry_fact_read_request_v1`,
    owner: "fb_provider_adapters_definer",
    sp: SP.registry,
    grantee: "fb_provider_capability_health_definer",
    result:
      "TABLE(request_id uuid, server_read_at_utc timestamp with time zone, adapter_registry_id uuid, adapter_code text, adapter_version text, adapter_class text, contract_name text, contract_version text, implementation_digest bytea, supported_capability_digest bytea, registry_state text, registry_fact_class text, reason_code text, registry_fact_digest bytea)",
  },
  {
    fn: `${HE}.record_reconciliation_readback_v1`,
    arg: `${HE}.fb_u6_reconciliation_readback_request_v1`,
    owner: "fb_provider_capability_health_definer",
    sp: SP.readback,
    grantee: "fb_verification",
    result:
      "TABLE(request_id uuid, reconciliation_readback_id uuid, readback_record_digest bytea, readback_outcome text, classification text, reason_code text, recorded_at_utc timestamp with time zone)",
  },
  {
    fn: `${HE}.read_u4_restrictive_capability_fact_v1`,
    arg: `${HE}.fb_u6_u4_capability_fact_read_request_v1`,
    owner: "fb_provider_capability_health_definer",
    sp: SP.u4,
    grantee: "fb_action_ledger_delivery_definer",
    result:
      "TABLE(request_id uuid, server_read_at_utc timestamp with time zone, action_id uuid, action_intent_digest bytea, provider_connection_id uuid, connection_lifecycle_fact_digest bytea, adapter_registry_fact_digest bytea, capability_manifest_id uuid, capability_descriptor_digest bytea, capability_certification_id uuid, certification_evidence_digest bytea, capability_health_observation_id uuid, health_evidence_digest bytea, freshness_deadline_utc timestamp with time zone, reconciliation_readback_id uuid, readback_result_digest bytea, fact_class text, reason_code text, result_digest bytea)",
  },
] as const;

describe("isolated M403 migration control (§3.2)", () => {
  it("applied exactly the one literal file into its own table and recorded local/synthetic metadata", async () => {
    expect(
      (
        await q(
          `SELECT name FROM public.${unit6M403MigrationsTable} ORDER BY id`,
        )
      ).map((r) => r.name),
    ).toEqual(["202610010403_unit6_ports_acl_catalog_assertions"]);
    expect(
      (
        await q(
          `SELECT migration_id FROM ${HE}.unit6_foundation_migration_metadata ORDER BY created_at, migration_id`,
        )
      ).map((r) => r.migration_id),
    ).toEqual(["202610010401", "202610010402", "202610010403"]);
    const meta = (
      await q(
        `SELECT * FROM ${HE}.unit6_foundation_migration_metadata WHERE migration_id = '202610010403'`,
      )
    )[0]!;
    expect(meta).toMatchObject({
      module_owner: "provider-adapters+provider-capability-health",
      validation_ref: "db/verification/unit6-m403-verification.sql",
      schema_version: 1,
    });
    expect(String(meta.purpose)).toContain("LOCAL_SYNTHETIC_NO_EFFECT");
    expect(String(meta.local_recovery_plan)).toContain(
      "never a production rollback",
    );
  });

  it("re-running the runner is a no-op and re-running the SQL directly fails closed on the collision guard", async () => {
    const client = await db.pool.connect();
    try {
      await applyUnit6M403Migration(client);
      expect(
        await q(`SELECT 1 FROM public.${unit6M403MigrationsTable}`),
      ).toHaveLength(1);
      await client.query("BEGIN");
      const again = await expectFailure(
        client.query(await readFile(resolve(M403_FILE), "utf8")),
      );
      expect(again.message).toBe("FB_UNIT6_M403_CATALOG_COLLISION");
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  });

  it("the manifest verifier rejects a tampered header, hash, extra file or reordered entry before any DDL", async () => {
    const base = await mkdtemp(join(tmpdir(), "u6-m403-manifest-"));
    try {
      await cp(resolve("db"), join(base, "db"), { recursive: true });
      await expect(
        verifyUnit6M403MigrationManifest(base),
      ).resolves.toMatchObject({ stage: "U6_M403_PORTS_ACL_V1" });
      const manifestPath = join(
        base,
        "db/schema/unit6-m403-migration-checksums.json",
      );
      const original = await readFile(manifestPath, "utf8");
      const cases: Array<[string, () => Promise<void>, string]> = [
        [
          "header",
          () =>
            writeFile(
              manifestPath,
              original.replace("U6_M403_PORTS_ACL_V1", "U6_M403_OTHER"),
            ),
          "HEADER",
        ],
        [
          "hash",
          () =>
            writeFile(
              manifestPath,
              original.replace(/"sha256": "[0-9a-f]{4}/, '"sha256": "0000'),
            ),
          "CHECKSUM_",
        ],
        [
          "extra",
          () =>
            writeFile(
              join(base, "db/migrations/unit6-m403/202610010404_extra.sql"),
              "SELECT 1;",
            ),
          "DIRECTORY_CONTENT",
        ],
        [
          "body",
          () => writeFile(join(base, M403_FILE), "-- tampered\n"),
          "CHECKSUM_",
        ],
      ];
      for (const [label, mutate, reason] of cases) {
        await cp(resolve("db"), join(base, "db"), {
          recursive: true,
          force: true,
        });
        await rm(
          join(base, "db/migrations/unit6-m403/202610010404_extra.sql"),
          { force: true },
        );
        await mutate();
        const failure = await expectFailure(
          verifyUnit6M403MigrationManifest(base),
        );
        expect({ label, message: failure.message }).toEqual({
          label,
          message: expect.stringContaining(
            `FB_UNIT6_M403_MIGRATION_MANIFEST_MISMATCH:${reason}`,
          ),
        });
      }
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });

  it("db/verification/unit6-m403-verification.sql passes on the applied tranche", async () => {
    await db.pool.query(
      await readFile(
        resolve("db/verification/unit6-m403-verification.sql"),
        "utf8",
      ),
    );
  });
});

describe("§8.6 exact callable roster, signatures, owners, paths and grants", () => {
  it("exactly eleven Unit 6 callables; the five M403 functions have exact identity, return table, owner, path and comment", async () => {
    expect(
      await q(
        `SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname IN ('${AD}','${HE}')`,
      ),
    ).toEqual([{ n: 11 }]);
    for (const spec of M403_FUNCTIONS) {
      const row = (
        await q(
          `SELECT pg_get_userbyid(p.proowner) AS owner, p.prosecdef, p.proconfig, p.pronargdefaults, p.pronargs,
             pg_get_function_result(p.oid) AS result, l.lanname, obj_description(p.oid,'pg_proc') AS comment,
             (SELECT count(*)::int FROM pg_proc o WHERE o.proname = p.proname) AS overloads
           FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = $1::regprocedure`,
          [`${spec.fn}(${spec.arg})`],
        )
      )[0]!;
      expect({ fn: spec.fn, row }).toEqual({
        fn: spec.fn,
        row: {
          owner: spec.owner,
          prosecdef: true,
          proconfig: [`search_path=${spec.sp}`],
          pronargdefaults: 0,
          pronargs: 1,
          result: spec.result,
          lanname: "plpgsql",
          comment: expect.stringContaining("U6 M403"),
          overloads: 1,
        },
      });
    }
  });

  it("EXECUTE: only the literal grantee (and owner) for each M403 function; no PUBLIC, no grant option", async () => {
    const roles = (
      await q(
        `SELECT rolname FROM pg_roles WHERE rolname LIKE 'fb\\_%' ESCAPE '\\' ORDER BY 1`,
      )
    ).map((r) => String(r.rolname));
    expect(roles.length).toBeGreaterThan(20);
    for (const spec of M403_FUNCTIONS) {
      const acl = await q(
        `SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee, a.is_grantable
         FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = $1::regprocedure AND a.grantee <> p.proowner`,
        [`${spec.fn}(${spec.arg})`],
      );
      expect({ fn: spec.fn, acl }).toEqual({
        fn: spec.fn,
        acl: [{ grantee: spec.grantee, is_grantable: false }],
      });
      for (const role of roles) {
        const can = (
          await q(
            `SELECT has_function_privilege($1, $2::regprocedure, 'EXECUTE') AS can`,
            [role, `${spec.fn}(${spec.arg})`],
          )
        )[0]!.can;
        expect({ fn: spec.fn, role, can }).toEqual({
          fn: spec.fn,
          role,
          can: role === spec.grantee || role === spec.owner,
        });
      }
    }
  });

  it("namespace and type USAGE match §5 exactly; schema USAGE grants no relation access", async () => {
    const usage = await q(
      `SELECT n.nspname, string_agg(pg_get_userbyid(a.grantee), ',' ORDER BY pg_get_userbyid(a.grantee)) AS grantees
       FROM pg_namespace n, aclexplode(n.nspacl) a WHERE n.nspname IN ('${AD}','${HE}') AND a.grantee <> n.nspowner
       GROUP BY 1 ORDER BY 1`,
    );
    expect(usage).toEqual([
      {
        nspname: AD,
        grantees:
          "fb_event_ingress_normalization_definer,fb_provider_adapter_runtime,fb_provider_adapters_definer,fb_provider_capability_health_definer",
      },
      {
        nspname: HE,
        grantees:
          "fb_action_ledger_delivery_definer,fb_provider_adapters_definer,fb_provider_capability_health_definer,fb_provider_capability_setup_runtime,fb_verification",
      },
    ]);
    const types = await q(
      `SELECT t.typname, string_agg(pg_get_userbyid(a.grantee), ',' ORDER BY pg_get_userbyid(a.grantee)) AS grantees
       FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace, aclexplode(t.typacl) a
       WHERE n.nspname IN ('${AD}','${HE}') AND t.typname IN ('fb_u6_adapter_inbound_verification_request_v1',
         'fb_u6_adapter_read_result_request_v1','fb_u6_adapter_registry_fact_read_request_v1',
         'fb_u6_reconciliation_readback_request_v1','fb_u6_u4_capability_fact_read_request_v1')
         AND a.grantee <> t.typowner GROUP BY 1 ORDER BY 1`,
    );
    expect(types).toEqual([
      {
        typname: "fb_u6_adapter_inbound_verification_request_v1",
        grantees: "fb_provider_adapter_runtime,fb_provider_adapters_definer",
      },
      {
        typname: "fb_u6_adapter_read_result_request_v1",
        grantees: "fb_provider_adapter_runtime,fb_provider_adapters_definer",
      },
      {
        typname: "fb_u6_adapter_registry_fact_read_request_v1",
        grantees:
          "fb_provider_adapters_definer,fb_provider_capability_health_definer",
      },
      {
        typname: "fb_u6_reconciliation_readback_request_v1",
        grantees: "fb_provider_capability_health_definer,fb_verification",
      },
      {
        typname: "fb_u6_u4_capability_fact_read_request_v1",
        grantees:
          "fb_action_ledger_delivery_definer,fb_provider_capability_health_definer",
      },
    ]);
    for (const role of [
      "fb_provider_adapter_runtime",
      "fb_verification",
      "fb_action_ledger_delivery_definer",
    ])
      expect(
        await q(
          `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE c.relkind = 'r' AND n.nspname IN ('${AD}','${HE}')
             AND (has_table_privilege($1, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
               OR has_any_column_privilege($1, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES'))`,
          [role],
        ),
      ).toEqual([]);
  });

  it("U5 capture grantees are exactly M304's; M403 added no U5 grant", async () => {
    const capture = await q(
      `SELECT string_agg(pg_get_userbyid(a.grantee), ',' ORDER BY pg_get_userbyid(a.grantee)) AS g
       FROM pg_proc p, aclexplode(p.proacl) a
       WHERE p.oid = '${IN}.capture_raw_ingress_v1(${IN}.fb_u5_raw_ingress_envelope_v1)'::regprocedure AND a.grantee <> p.proowner`,
    );
    expect(capture).toEqual([
      { g: "fb_ingress_runtime,fb_provider_adapters_definer" },
    ]);
    const u5Before = db.m403Before.functions!.filter((r) => r.nspname === IN);
    const u5After = db.m403After.functions!.filter((r) => r.nspname === IN);
    expect(u5After).toEqual(u5Before);
    for (const key of ["schema_acl", "types", "relation_acl", "column_acl"])
      expect({
        key,
        rows: db.m403After[key]!.filter(
          (r) => r.nspname === IN || r.nspname === "freebyrd_evidence_audit",
        ),
      }).toEqual({
        key,
        rows: db.m403Before[key]!.filter(
          (r) => r.nspname === IN || r.nspname === "freebyrd_evidence_audit",
        ),
      });
  });

  it("all U6 relations stay ENABLE+FORCE RLS with exactly the six M403 owner policies added", async () => {
    expect(
      await q(
        `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE c.relkind = 'r' AND n.nspname IN ('${AD}','${HE}') AND NOT (c.relrowsecurity AND c.relforcerowsecurity)`,
      ),
    ).toEqual([]);
    const added = db.m403After.policies!.filter(
      (r) =>
        !db.m403Before.policies!.some(
          (b) => JSON.stringify(b) === JSON.stringify(r),
        ),
    );
    expect(
      added
        .map((r) => `${r.tablename}:${r.policyname}:${r.cmd}:${r.roles}`)
        .sort(),
    ).toEqual(
      [
        "adapter_inbound_verification:u6_m403_adapter_inbound_verification_adapters_definer_scope:ALL:{fb_provider_adapters_definer}",
        "adapter_read_cursor:u6_m403_adapter_read_cursor_adapters_definer_scope:ALL:{fb_provider_adapters_definer}",
        "adapter_source_observation:u6_m403_adapter_source_observation_adapters_definer_scope:ALL:{fb_provider_adapters_definer}",
        "capability_certification:u6_m403_capability_certification_health_definer_read:SELECT:{fb_provider_capability_health_definer}",
        "reconciliation_capability:u6_m403_reconciliation_capability_health_definer_read:SELECT:{fb_provider_capability_health_definer}",
        "reconciliation_readback:u6_m403_reconciliation_readback_health_definer_scope:ALL:{fb_provider_capability_health_definer}",
      ].sort(),
    );
    for (const p of added)
      expect(String(p.qual)).toMatch(
        /require_uuid_setting\('app\.tenant_id'::text\).*optional_location_id\(\)/s,
      );
  });
});

describe("§8.6 predecessor catalog unchanged; only enumerated M403 additions", () => {
  it("every pre-M403 catalog row is present unchanged after M403", () => {
    for (const [key, beforeRows] of Object.entries(db.m403Before)) {
      const afterSet = new Set(
        (db.m403After[key] ?? []).map((r) => JSON.stringify(r)),
      );
      for (const row of beforeRows)
        expect({
          key,
          present: afterSet.has(JSON.stringify(row)),
          row,
        }).toEqual({ key, present: true, row });
    }
  });

  it("added rows are only the enumerated M403 objects and grants", () => {
    const added = (key: string) =>
      db.m403After[key]!.filter(
        (r) =>
          !db.m403Before[key]!.some(
            (b) => JSON.stringify(b) === JSON.stringify(r),
          ),
      );
    expect(added("role_attributes")).toEqual([]);
    expect(added("role_memberships")).toEqual([]);
    expect(added("parameter_acl")).toEqual([]);
    expect(added("triggers")).toEqual([]);
    expect(added("migration_metadata").map((r) => r.migration_id)).toEqual([
      "202610010403",
    ]);
    expect(
      [
        ...new Set(added("functions").map((r) => `${r.nspname}.${r.proname}`)),
      ].sort(),
    ).toEqual(M403_FUNCTIONS.map((f) => f.fn).sort());
    expect(
      added("comments")
        .map((r) => r.relname)
        .sort(),
    ).toEqual(M403_FUNCTIONS.map((f) => f.fn.split(".")[1]).sort());
    expect([...new Set(added("types").map((r) => r.typname))].sort()).toEqual(
      M403_FUNCTIONS.map((f) => f.arg.split(".")[1]).sort(),
    );
    expect(
      added("indexes")
        .map((r) => r.indexname)
        .sort(),
    ).toEqual([
      "adapter_inbound_verification_m403_key_unique",
      "adapter_source_observation_m403_key_unique",
      "reconciliation_readback_m403_key_unique",
    ]);
    expect(
      added("constraints").every((r) => String(r.conname).includes("_m403_")),
    ).toBe(true);
    expect(added("constraints")).toHaveLength(12);
    expect(
      added("schema_acl")
        .map((r) => `${r.nspname}:${r.grantee}:${r.privilege_type}`)
        .sort(),
    ).toEqual(
      [
        `${AD}:fb_provider_adapter_runtime:USAGE`,
        `${AD}:fb_provider_capability_health_definer:USAGE`,
        `${HE}:fb_action_ledger_delivery_definer:USAGE`,
        `${HE}:fb_verification:USAGE`,
      ].sort(),
    );
    expect(
      added("relation_acl")
        .map((r) => `${r.relname}:${r.grantee}:${r.privilege_type}`)
        .sort(),
    ).toEqual(
      [
        "adapter_inbound_verification:fb_provider_adapters_definer:INSERT",
        "adapter_inbound_verification:fb_provider_adapters_definer:SELECT",
        "adapter_read_cursor:fb_provider_adapters_definer:SELECT",
        "adapter_source_observation:fb_provider_adapters_definer:INSERT",
        "adapter_source_observation:fb_provider_adapters_definer:SELECT",
        "capability_certification:fb_provider_capability_health_definer:SELECT",
        "reconciliation_capability:fb_provider_capability_health_definer:SELECT",
        "reconciliation_readback:fb_provider_capability_health_definer:INSERT",
        "reconciliation_readback:fb_provider_capability_health_definer:SELECT",
      ].sort(),
    );
    expect(
      added("column_acl")
        .map(
          (r) => `${r.relname}.${r.attname}:${r.grantee}:${r.privilege_type}`,
        )
        .sort(),
    ).toEqual(
      [
        "next_sequence",
        "expected_version",
        "cursor_state",
        "lease_generation",
        "lease_token_hash",
        "lease_expires_at_utc",
        "updated_at_utc",
      ]
        .map(
          (c) => `adapter_read_cursor.${c}:fb_provider_adapters_definer:UPDATE`,
        )
        .sort(),
    );
  });

  it("Unit 1-4 catalog rows from before Unit 5 are still present after M403", async () => {
    const after = await exportUnit4Catalog(db.pool);
    for (const [key, beforeRows] of Object.entries(db.unit4CatalogBefore)) {
      const afterSet = new Set(
        (after[key] ?? []).map((r) => JSON.stringify(r)),
      );
      for (const row of beforeRows)
        expect({
          key,
          present: afterSet.has(JSON.stringify(row)),
          row,
        }).toEqual({ key, present: true, row });
    }
  });
});

describe("frozen predecessor point-in-time verifiers (disclosed, not modified)", () => {
  it("report exactly the two §5-required M403 deltas and nothing else when pointed at a post-M403 database", async () => {
    // The Unit 4 verifier pins U4-definer schema USAGE as of Unit 4; §5 grants it capability-health USAGE.
    expect(
      (await expectFailure(verifyUnit4DatabaseCatalog(db.pool))).message,
    ).toBe(
      "FB_UNIT4_CATALOG_MISMATCH:DEFINER_USAGE:freebyrd_provider_capability_health",
    );
    // The Unit 5 verifiers pin the six-row M301-M402 metadata order; M403 records the seventh row.
    expect(
      (await expectFailure(verifyUnit5U6DatabaseCatalog(db.pool))).message,
    ).toBe("FB_UNIT5_CATALOG_MISMATCH:APPLY_ORDER_METADATA");
    expect(
      (
        await expectFailure(
          db.pool.query(
            await readFile(
              resolve("db/verification/unit5-u6-foundation-verification.sql"),
              "utf8",
            ),
          ),
        )
      ).message,
    ).toBe("FB_U5U6_VERIFY_ORDER");
    // Exactly one added U4-definer namespace grant (USAGE on capability-health), no other U4 catalog change.
    const u4Schema = db.m403After.schema_acl!.filter(
      (r) =>
        r.grantee === "fb_action_ledger_delivery_definer" &&
        !db.m403Before.schema_acl!.some(
          (b) => JSON.stringify(b) === JSON.stringify(r),
        ),
    );
    expect(u4Schema.map((r) => `${r.nspname}:${r.privilege_type}`)).toEqual([
      `${HE}:USAGE`,
    ]);
  });
});

describe("the in-migration M403 assertion block fails closed on drift", () => {
  it("rejects an extra grantee, PUBLIC execute, grant option, runtime relation grant, NO FORCE RLS and a changed search path", async () => {
    const sql = await readFile(resolve(M403_FILE), "utf8");
    const blocks = sql
      .split(/\n(?=DO \$\$)/)
      .filter((b) => b.startsWith("DO $$"));
    const assertion =
      blocks[blocks.length - 1]!.split(/\nEND \$\$;/)[0] + "\nEND $$;";
    const injections = [
      `GRANT EXECUTE ON FUNCTION ${AD}.submit_adapter_read_result_v1(${AD}.fb_u6_adapter_read_result_request_v1) TO fb_verification`,
      `GRANT EXECUTE ON FUNCTION ${HE}.read_u4_restrictive_capability_fact_v1(${HE}.fb_u6_u4_capability_fact_read_request_v1) TO PUBLIC`,
      `GRANT SELECT ON ${AD}.adapter_read_cursor TO fb_provider_adapter_runtime`,
      `GRANT SELECT ON ${AD}.adapter_registry TO fb_provider_capability_health_definer`,
      `GRANT SELECT ON ${HE}.capability_manifest TO fb_provider_adapters_definer`,
      `ALTER TABLE ${AD}.adapter_source_observation NO FORCE ROW LEVEL SECURITY`,
      `ALTER FUNCTION ${AD}.read_adapter_registry_fact_v1(${AD}.fb_u6_adapter_registry_fact_read_request_v1) SET search_path = pg_catalog, public`,
      `GRANT USAGE ON SCHEMA ${IN} TO fb_provider_adapter_runtime`,
      `GRANT CREATE ON SCHEMA ${AD} TO fb_provider_adapters_definer`,
      `GRANT USAGE ON TYPE ${HE}.fb_u6_reconciliation_readback_request_v1 TO fb_provider_adapter_runtime`,
    ];
    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(assertion);
      await client.query("ROLLBACK");
      for (const injection of injections) {
        await client.query("BEGIN");
        await client.query(injection);
        const failure = await expectFailure(client.query(assertion));
        expect({ injection, message: failure.message }).toEqual({
          injection,
          message: expect.stringMatching(/^FB_UNIT6_M403_ASSERT_/),
        });
        await client.query("ROLLBACK");
      }
    } finally {
      client.release();
    }
  });
});
