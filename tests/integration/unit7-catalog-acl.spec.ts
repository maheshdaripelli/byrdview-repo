/**
 * Unit 7 G2 catalog/ACL proofs (work order §3.3, §3.4, §5.3, §7.1, §7.2 items 8, 16, 17). Disposable local/synthetic
 * PostgreSQL only; no provider, credential, network or real data.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  applyUnit7Migrations,
  exportUnit7Catalog,
} from "../../apps/migration/src/unit7.js";
import { unit7 as u7 } from "../../packages/modules/agent-gateway-orchestration/src/index.js";
import {
  GATEWAY_RUNTIME,
  GRANT_AUTHORITY,
  startU6M403Database,
  startU7Database,
  type U6M403Database,
  U7,
  U7_DEFINER,
  type U7Database,
} from "../fixtures/unit7/harness.js";

let db: U7Database;
let p: U6M403Database;
const IN = "freebyrd_event_ingress_normalization";
const DELIVERY_FNS = [
  "subscribe_canonical_delivery_v1",
  "read_canonical_delivery_status_v1",
  "replay_canonical_delivery_v1",
] as const;

beforeAll(async () => {
  // Verifier-differential ruling §3.1: State P (Units 1-6 incl. M403) and State Q (identical, then M501-M503) are two
  // fresh disposable databases built from the same accepted ordered predecessors.
  p = await startU6M403Database();
  db = await startU7Database(process.env.FREEBYRD_U7_RUN_LABEL);
}, 900_000);
afterAll(async () => {
  await p?.pool.end();
  await p?.container.stop();
  await db?.pool.end();
  await db?.container.stop();
});

describe("Unit 7 migration registration and catalog", () => {
  it("applies exactly M501 -> M502 -> M503 after accepted U6 M403", () => {
    expect(db.u7Applied).toEqual([
      "202610010501_unit7_agent_principal_grants",
      "202610010502_unit7_gateway_sdr_subscription",
      "202610010503_unit7_acl_catalog_assertions",
    ]);
  });

  it("exposes exactly the seven §3.4 functions with owner, one composite IN, closed proconfig and sole grantee", async () => {
    const rows = (
      await db.pool.query(
        `SELECT p.proname, pg_get_userbyid(p.proowner) AS owner, p.prosecdef, p.pronargs, p.pronargdefaults,
                p.proconfig, format_type(p.proargtypes[0], NULL) AS arg,
                coalesce((SELECT array_agg(pg_get_userbyid(a.grantee)::text ORDER BY 1) FROM aclexplode(p.proacl) a
                          WHERE a.grantee <> p.proowner), '{}'::text[]) AS grantees
           FROM pg_proc p WHERE p.pronamespace = '${U7}'::regnamespace ORDER BY p.proname`,
      )
    ).rows;
    expect(rows.map((r) => r.proname).sort()).toEqual(
      Object.keys(u7.U7_FUNCTIONS).sort(),
    );
    for (const row of rows) {
      const spec = u7.U7_FUNCTIONS[row.proname as keyof typeof u7.U7_FUNCTIONS];
      expect(row.owner).toBe(U7_DEFINER);
      expect(row.prosecdef).toBe(true);
      expect(row.pronargs).toBe(1);
      expect(row.pronargdefaults).toBe(0);
      expect(row.proconfig).toEqual([spec.proconfig]);
      expect(row.arg).toBe(`${U7}.${spec.argType}`);
      expect(row.grantees).toEqual([...spec.grantees]);
    }
  });

  it("has no excluded callable, alias or overload anywhere", async () => {
    const { rows } = await db.pool.query(
      "SELECT proname FROM pg_proc WHERE proname = ANY($1)",
      [[...u7.U7_EXCLUDED_CALLABLES]],
    );
    expect(rows).toEqual([]);
  });

  it("seeds exactly four UNAVAILABLE routes and no generic row", async () => {
    const { rows } = await db.pool.query(
      `SELECT route_id, route_code, lane_code, permitted_operations, target_contract_name, target_owner_module,
              target_owner_unit, availability_state FROM ${U7}.gateway_target_route ORDER BY route_id`,
    );
    expect(
      rows.map((r) => ({
        routeId: r.route_id,
        routeCode: r.route_code,
        lane: r.lane_code,
        operations: r.permitted_operations,
        targetContract: r.target_contract_name,
        ownerModule: r.target_owner_module,
        ownerUnit: r.target_owner_unit,
      })),
    ).toEqual(
      u7.U7_TARGET_ROUTES.map((r) => ({ ...r, operations: [...r.operations] })),
    );
    expect(rows.every((r) => r.availability_state === "UNAVAILABLE")).toBe(
      true,
    );
  });

  it("keeps the role posture: three NOLOGIN U7 roles, SET-only fb_migration membership, no Unit 9 role", async () => {
    const roles = (
      await db.pool.query(
        `SELECT rolname, rolcanlogin, rolinherit, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication
           FROM pg_roles WHERE rolname LIKE 'fb\\_agent%' OR rolname = 'fb_read_model_export_definer' ORDER BY 1`,
      )
    ).rows;
    expect(roles.map((r) => r.rolname)).toEqual([
      U7_DEFINER,
      GATEWAY_RUNTIME,
      GRANT_AUTHORITY,
    ]);
    for (const r of roles)
      expect([
        r.rolcanlogin,
        r.rolinherit,
        r.rolsuper,
        r.rolbypassrls,
        r.rolcreaterole,
        r.rolcreatedb,
        r.rolreplication,
      ]).toEqual([false, false, false, false, false, false, false]);
    const members = (
      await db.pool.query(
        `SELECT pg_get_userbyid(roleid) AS role, pg_get_userbyid(member) AS member, admin_option, inherit_option, set_option
           FROM pg_auth_members WHERE pg_get_userbyid(roleid) LIKE 'fb\\_agent%' OR pg_get_userbyid(member) LIKE 'fb\\_agent%'`,
      )
    ).rows;
    expect(members).toEqual([
      {
        role: U7_DEFINER,
        member: "fb_migration",
        admin_option: false,
        inherit_option: false,
        set_option: true,
      },
    ]);
  });
});

// ---------- Verifier-differential ruling (SHA-256 bad8b5cb...fcbf) §§2-3: two-state P -> Q proof ----------
const VERIFIER = "db/verification/unit5-u6-foundation-verification.sql";
const VERIFIER_SHA256 =
  "cbf9bd912cf9943ae99f282a8b6102e63b6fa91b026db2a92df6ec45c48ea0fb";
const STATEMENTS = {
  order: "7481fd480d3538ba2c0594a8d52af94c669b8fbbc3e5698993afaff3c50c3f5b",
  m301: null,
  m401: null,
  m402: "7dddedced063fce9f9b3681dbc8926343bb7f245c06087c816c756aa3b052211",
  m302: null,
  m303: null,
  m304: "7af1daf10ad79760460346e9c4d4d64bbb30cb5d5c5baf0bf8c9e6c323294c98",
} as const;
const ORDER_DETAIL =
  "202610010301|202610010401|202610010402|202610010302|202610010303|202610010304|202610010403";
const P_SET = [
  "freebyrd_provider_adapters.read_adapter_registry_fact_v1=fb_provider_capability_health_definer",
  "freebyrd_provider_adapters.record_adapter_inbound_verification_v1=fb_provider_adapter_runtime",
  "freebyrd_provider_adapters.submit_adapter_read_result_v1=fb_provider_adapter_runtime",
  "freebyrd_provider_capability_health.read_u4_restrictive_capability_fact_v1=fb_action_ledger_delivery_definer",
  "freebyrd_provider_capability_health.record_reconciliation_readback_v1=fb_verification",
];
const U7_DELIVERY_ENTRIES = DELIVERY_FNS.map((f) => `${IN}.${f}=${U7_DEFINER}`);
const sha256 = (b: Buffer | string) =>
  createHash("sha256").update(b).digest("hex");

/**
 * Ruling §2.1 slice convention: from the `D` of each top-level `DO $$` through its terminating `$$;` inclusive,
 * excluding the preceding `-- #tag:` line, leading whitespace and the trailing newline. Read-only selection of the
 * unchanged frozen bytes; nothing is written, persisted or presented as a successor verifier.
 */
async function frozenStatements(): Promise<{
  file: Buffer;
  blocks: Record<string, string>;
}> {
  const file = await readFile(resolve(process.cwd(), VERIFIER));
  const text = file.toString("utf8");
  const blocks: Record<string, string> = {};
  const re = /^-- #([a-z0-9]+):[^\n]*\n(DO \$\$[\s\S]*?^END \$\$;)/gm;
  for (const m of text.matchAll(re)) blocks[m[1]!] = m[2]!;
  return { file, blocks };
}

type Pg = { pool: { connect(): Promise<import("pg").PoolClient> } };
async function runStatement(
  state: Pg,
  sql: string,
): Promise<
  { ok: true } | { ok: false; code?: string; message: string; detail: string }
> {
  const client = await state.pool.connect();
  try {
    await client.query(sql);
    return { ok: true };
  } catch (error) {
    const e = error as { code?: string; message: string; detail?: string };
    return {
      ok: false,
      code: e.code,
      message: e.message,
      detail: e.detail ?? "",
    };
  } finally {
    client.release();
  }
}
const detailSet = (detail: string) => detail.split("; ").filter(Boolean);

describe("§7.2 item 17 (as corrected): frozen U5/U6 verifier two-state P -> Q differential", () => {
  it("binds the byte-identical frozen file and the three exact statement hashes before any execution", async () => {
    const { file, blocks } = await frozenStatements();
    expect(sha256(file)).toBe(VERIFIER_SHA256);
    expect(file.length).toBe(12_104);
    expect(Object.keys(blocks)).toEqual(Object.keys(STATEMENTS));
    for (const [tag, hash] of Object.entries(STATEMENTS))
      if (hash)
        expect({ tag, hash: sha256(blocks[tag]!) }).toEqual({ tag, hash });
  });

  it("the complete unmodified verifier stops at FB_U5U6_VERIFY_ORDER with the identical seven-row detail in P and Q", async () => {
    const { file } = await frozenStatements();
    for (const [label, state] of [
      ["P", p],
      ["Q", db],
    ] as const) {
      const r = await runStatement(state, file.toString("utf8"));
      expect({ label, r }).toEqual({
        label,
        r: {
          ok: false,
          code: "P0001",
          message: "FB_U5U6_VERIFY_ORDER",
          detail: ORDER_DETAIL,
        },
      });
    }
  });

  it("#m402 raises the accepted M403 baseline FB_U5U6_VERIFY_M402_INERT_GRANT in P and Q; #m301/#m401/#m302/#m303 pass", async () => {
    const { blocks } = await frozenStatements();
    for (const [label, state] of [
      ["P", p],
      ["Q", db],
    ] as const) {
      const m402 = await runStatement(state, blocks.m402!);
      expect({
        label,
        ok: m402.ok,
        message: m402.ok ? "" : m402.message,
        code: m402.ok ? "" : m402.code,
      }).toEqual({
        label,
        ok: false,
        message: "FB_U5U6_VERIFY_M402_INERT_GRANT",
        code: "P0001",
      });
      for (const tag of ["m301", "m401", "m302", "m303"])
        expect({
          label,
          tag,
          r: await runStatement(state, blocks[tag]!),
        }).toEqual({
          label,
          tag,
          r: { ok: true },
        });
    }
  });

  it("#m304: P is exactly the five-entry M403 baseline; Q is P plus exactly the three U7 delivery entries; P - Q is empty", async () => {
    const { blocks } = await frozenStatements();
    const sets: Record<string, string[]> = {};
    for (const [label, state] of [
      ["P", p],
      ["Q", db],
    ] as const) {
      const r = await runStatement(state, blocks.m304!);
      if (r.ok) throw new Error(`FB_TEST_M304_UNEXPECTED_PASS:${label}`);
      expect([r.code, r.message]).toEqual([
        "P0001",
        "FB_U5U6_VERIFY_M304_FUNCTION_ACL",
      ]);
      const entries = detailSet(r.detail);
      expect(new Set(entries).size, `${label} duplicates`).toBe(entries.length);
      sets[label] = [...entries].sort();
    }
    expect(sets.P).toEqual([...P_SET].sort());
    expect(sets.Q).toEqual([...P_SET, ...U7_DELIVERY_ENTRIES].sort());
    expect(sets.Q!.filter((e) => !sets.P!.includes(e)).sort()).toEqual(
      [...U7_DELIVERY_ENTRIES].sort(),
    );
    expect(sets.P!.filter((e) => !sets.Q!.includes(e))).toEqual([]);
  });

  it("§3.4: P -> Q adds exactly the nine U5 consumer ACL entries (non-grantable) and changes nothing else in U5/U6", async () => {
    const strip = (rows: readonly Record<string, unknown>[]) =>
      rows
        .filter(
          (r) =>
            r.nspname !== U7 &&
            r.schemaname !== U7 &&
            !String(r.rolname ?? r.parent_role ?? "").startsWith("fb_agent") &&
            !String(r.member_role ?? "").startsWith("fb_agent"),
        )
        .map((r) => JSON.stringify(r));
    const catalogP = await exportUnit7Catalog(p.pool);
    const catalogQ = await exportUnit7Catalog(db.pool);
    const added: string[] = [];
    for (const name of Object.keys(catalogP)) {
      if (name === "unit7_migration_metadata") continue;
      const before = new Set(strip(catalogP[name]!));
      const after = new Set(strip(catalogQ[name]!));
      expect({
        name,
        removed: [...before].filter((x) => !after.has(x)),
      }).toEqual({ name, removed: [] });
      for (const x of after) if (!before.has(x)) added.push(`${name}|${x}`);
    }
    const parsed = added.map((a) => {
      const [name, json] = [
        a.slice(0, a.indexOf("|")),
        a.slice(a.indexOf("|") + 1),
      ];
      return { name, row: JSON.parse(json) as Record<string, unknown> };
    });
    // §4 scope-spine FKs (U7 relations -> Unit 2 tenant/location/principal) imply exactly eight internal RI triggers on
    // the referenced Unit 2 tables, each owned by a U7 constraint. They are not U5/U6 changes and carry no privilege.
    const triggers = parsed.filter(({ name }) => name === "triggers");
    expect(
      triggers
        .map(({ row }) =>
          [
            row.nspname,
            row.relname,
            row.tgisinternal,
            row.constraint_nspname,
            row.constraint_relname,
            row.conname,
          ].join(":"),
        )
        .sort(),
    ).toEqual(
      [
        ...["agent_principal_identity_fk"].flatMap((c) =>
          [0, 1].map(
            () =>
              `freebyrd_identity_scope:principal:true:${U7}:agent_principal:${c}`,
          ),
        ),
        ...["agent_principal_location_fk"].flatMap((c) =>
          [0, 1].map(
            () =>
              `freebyrd_tenant_location:location:true:${U7}:agent_principal:${c}`,
          ),
        ),
        ...["agent_redaction_policy_location_fk"].flatMap((c) =>
          [0, 1].map(
            () =>
              `freebyrd_tenant_location:location:true:${U7}:agent_redaction_policy:${c}`,
          ),
        ),
        ...["agent_redaction_policy_tenant_fk"].flatMap((c) =>
          [0, 1].map(
            () =>
              `freebyrd_tenant_location:tenant:true:${U7}:agent_redaction_policy:${c}`,
          ),
        ),
      ].sort(),
    );
    parsed.splice(
      0,
      parsed.length,
      ...parsed.filter(({ name }) => name !== "triggers"),
    );
    for (const { name, row } of parsed) {
      expect({
        name,
        grantee: row.grantee,
        grantable: row.is_grantable ?? false,
      }).toEqual({
        name,
        grantee: U7_DEFINER,
        grantable: false,
      });
    }
    // §5.3: outside U5, the only predecessor additions are the six scope-helper/audit grants to the definer.
    expect(
      parsed
        .filter(({ row }) => row.nspname !== IN)
        .map(
          ({ name, row }) =>
            `${name}:${String(row.nspname)}.${String(row.proname ?? "")}:${String(row.privilege_type)}`,
        )
        .sort(),
    ).toEqual(
      [
        "schema_acl:freebyrd_control.:USAGE",
        "functions:freebyrd_control.require_uuid_setting:EXECUTE",
        "functions:freebyrd_control.optional_location_id:EXECUTE",
        "functions:freebyrd_control.assert_scope_context:EXECUTE",
        "schema_acl:freebyrd_evidence_audit.:USAGE",
        "functions:freebyrd_evidence_audit.append_audit_event:EXECUTE",
      ].sort(),
    );
    expect(
      parsed
        .filter(({ row }) => row.nspname === IN)
        .map(
          ({ name, row }) =>
            `${name}:${String(row.typname ?? row.proname ?? "")}:${String(row.privilege_type)}`,
        )
        .sort(),
    ).toEqual(
      [
        "schema_acl::USAGE",
        "types:fb_u5_canonical_delivery_subscription_request_v1:USAGE",
        "types:fb_u5_canonical_delivery_status_request_v1:USAGE",
        "types:fb_u5_canonical_delivery_replay_request_v1:USAGE",
        "types:fb_u5_canonical_delivery_v1:USAGE",
        "types:fb_u5_canonical_delivery_fact_v1:USAGE",
        ...DELIVERY_FNS.map((f) => `functions:${f}:EXECUTE`),
      ].sort(),
    );
    // U5/U6 migration metadata unchanged (U7 records its own application only in its own register).
    const ids = async (s: Pg & { pool: import("pg").Pool }) =>
      (
        await s.pool.query(
          `SELECT migration_id FROM ${IN}.unit5_migration_metadata UNION ALL
           SELECT migration_id FROM freebyrd_provider_capability_health.unit6_foundation_migration_metadata ORDER BY 1`,
        )
      ).rows.map((r) => r.migration_id as string);
    expect(await ids(db)).toEqual(await ids(p));
  });

  it("no Unit 7 runtime holds any U5 schema, type or function privilege", async () => {
    for (const role of [GATEWAY_RUNTIME, GRANT_AUTHORITY]) {
      const { rows } = await db.pool.query(
        `SELECT 'schema' AS k FROM pg_namespace n WHERE n.nspname = '${IN}' AND has_schema_privilege($1, n.oid, 'USAGE,CREATE')
         UNION ALL SELECT 'type:' || t.typname FROM pg_type t WHERE t.typnamespace = '${IN}'::regnamespace AND t.typtype = 'c'
           AND has_type_privilege($1, t.oid, 'USAGE') AND NOT EXISTS (SELECT 1 FROM aclexplode(acldefault('T', t.typowner)) a
             WHERE a.grantee = 0) AND t.typacl IS NOT NULL
         UNION ALL SELECT 'function:' || p.proname FROM pg_proc p WHERE p.pronamespace = '${IN}'::regnamespace
           AND has_function_privilege($1, p.oid, 'EXECUTE')`,
        [role],
      );
      expect({ role, rows }).toEqual({ role, rows: [] });
    }
  });
});

const M503_FILE =
  "db/migrations/unit7/202610010503_unit7_acl_catalog_assertions.sql";

describe("runner, register and read-only verification", () => {
  it("db/verification/unit7-verification.sql passes on the applied tranche", async () => {
    await db.pool.query(
      await readFile(
        resolve(process.cwd(), "db/verification/unit7-verification.sql"),
        "utf8",
      ),
    );
  });

  it("records U7 metadata only in its own register; re-running the runner is a no-op; direct re-apply fails closed", async () => {
    const meta = (
      await db.pool.query(
        `SELECT migration_id, validation_ref, purpose FROM ${U7}.unit7_migration_metadata ORDER BY migration_id`,
      )
    ).rows;
    expect(meta.map((m) => m.migration_id)).toEqual([
      "202610010501",
      "202610010502",
      "202610010503",
    ]);
    for (const m of meta) {
      expect(m.validation_ref).toBe("db/verification/unit7-verification.sql");
      expect(String(m.purpose)).toContain("LOCAL_SYNTHETIC_NO_EFFECT");
    }
    const client = await db.pool.connect();
    try {
      await applyUnit7Migrations(client);
      expect(
        (await client.query("SELECT 1 FROM public.freebyrd_unit7_migrations"))
          .rows,
      ).toHaveLength(3);
      for (const [file, code] of [
        [
          "db/migrations/unit7/202610010501_unit7_agent_principal_grants.sql",
          "FB_UNIT7_CATALOG_COLLISION",
        ],
        [
          "db/migrations/unit7/202610010502_unit7_gateway_sdr_subscription.sql",
          "FB_UNIT7_CATALOG_COLLISION",
        ],
        [M503_FILE, "FB_UNIT7_CATALOG_COLLISION"],
      ] as const) {
        await client.query("BEGIN");
        const again = await expectFailureOf(
          client.query(await readFile(resolve(process.cwd(), file), "utf8")),
        );
        expect({ file, message: again.message }).toEqual({
          file,
          message: code,
        });
        await client.query("ROLLBACK");
      }
    } finally {
      client.release();
    }
  });
});

describe("the in-migration M503 assertion block fails closed on drift", () => {
  it("rejects every injected extra privilege, PUBLIC execute, grant option, runtime relation/U5 access, NO FORCE RLS and path change", async () => {
    const sql = await readFile(resolve(process.cwd(), M503_FILE), "utf8");
    const blocks = sql
      .split(/\n(?=DO \$\$)/)
      .filter((b) => b.startsWith("DO $$"));
    const assertion =
      blocks[blocks.length - 1]!.split(/\nEND \$\$;/)[0] + "\nEND $$;";
    const fn = (name: string, type: string) => `${U7}.${name}(${U7}.${type})`;
    const injections = [
      `GRANT EXECUTE ON FUNCTION ${fn("read_agent_export_grant_status_v1", "fb_u7_export_grant_status_request_v1")} TO ${GATEWAY_RUNTIME}`,
      `GRANT EXECUTE ON FUNCTION ${fn("submit_agent_intent_v1", "fb_u7_agent_intent_request_v1")} TO PUBLIC`,
      `GRANT EXECUTE ON FUNCTION ${fn("revoke_agent_grant_v1", "fb_u7_agent_grant_revoke_request_v1")} TO ${GATEWAY_RUNTIME}`,
      `GRANT SELECT ON ${U7}.agent_principal TO ${GATEWAY_RUNTIME}`,
      `GRANT DELETE ON ${U7}.agent_revocation TO ${U7_DEFINER}`,
      `GRANT UPDATE ON ${U7}.agent_principal TO ${U7_DEFINER}`,
      `ALTER TABLE ${U7}.agent_gateway_request NO FORCE ROW LEVEL SECURITY`,
      `ALTER FUNCTION ${fn("submit_agent_intent_v1", "fb_u7_agent_intent_request_v1")} SET search_path = pg_catalog, public`,
      `GRANT USAGE ON SCHEMA ${IN} TO ${GATEWAY_RUNTIME}`,
      `GRANT EXECUTE ON FUNCTION ${IN}.replay_canonical_delivery_v1(${IN}.fb_u5_canonical_delivery_replay_request_v1) TO ${GATEWAY_RUNTIME}`,
      `GRANT USAGE ON TYPE ${U7}.fb_u7_export_grant_status_request_v1 TO ${GATEWAY_RUNTIME}`,
      `GRANT USAGE ON TYPE ${U7}.fb_u7_sdr_fact_v1 TO ${GATEWAY_RUNTIME}`,
      `GRANT CREATE ON SCHEMA ${U7} TO ${U7_DEFINER}`,
      `GRANT SELECT ON ${IN}.canonical_publication_log TO ${U7_DEFINER}`,
      `GRANT EXECUTE ON FUNCTION freebyrd_evidence_audit.verify_audit_chain(uuid) TO ${U7_DEFINER}`,
      `UPDATE ${U7}.gateway_target_route SET availability_state = 'AVAILABLE' WHERE route_code = 'CSA_REMEDY_READ'`,
      `CREATE ROLE fb_read_model_export_definer NOLOGIN`,
      `GRANT ${GATEWAY_RUNTIME} TO fb_migration`,
    ];
    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(assertion);
      await client.query("ROLLBACK");
      for (const injection of injections) {
        await client.query("BEGIN");
        await client.query(injection);
        const failure = await expectFailureOf(client.query(assertion));
        expect({ injection, message: failure.message }).toEqual({
          injection,
          message: expect.stringMatching(/^FB_UNIT7_ASSERT_/),
        });
        await client.query("ROLLBACK");
      }
    } finally {
      client.release();
    }
  });
});

describe("§7.2 item 16: direct access, PUBLIC, CREATE, grant option and membership negatives", () => {
  it("every U7 role is denied direct DML on every U7 relation (definer: only its exact grants; runtimes: nothing)", async () => {
    const tables = (
      await db.pool.query(
        `SELECT relname FROM pg_class WHERE relnamespace='${U7}'::regnamespace AND relkind='r' ORDER BY 1`,
      )
    ).rows.map((r) => r.relname as string);
    expect(tables).toHaveLength(16);
    for (const role of [GATEWAY_RUNTIME, GRANT_AUTHORITY]) {
      for (const t of tables) {
        const client = await db.pool.connect();
        try {
          await client.query("BEGIN");
          await client.query(`SET LOCAL ROLE ${role}`);
          const e = await expectFailureOf(
            client.query(`SELECT 1 FROM ${U7}.${t} LIMIT 1`),
          );
          expect({ role, t, code: e.code }).toEqual({ role, t, code: "42501" });
        } finally {
          await client.query("ROLLBACK");
          client.release();
        }
      }
    }
    for (const [t, sql] of [
      ["agent_principal", `INSERT INTO ${U7}.agent_principal DEFAULT VALUES`],
      ["agent_lane_grant", `INSERT INTO ${U7}.agent_lane_grant DEFAULT VALUES`],
      ["agent_revocation", `DELETE FROM ${U7}.agent_revocation`],
      [
        "agent_gateway_request",
        `UPDATE ${U7}.agent_gateway_request SET reason_code = 'X'`,
      ],
      [
        "gateway_target_route",
        `UPDATE ${U7}.gateway_target_route SET availability_state = 'AVAILABLE'`,
      ],
      [
        "structured_decision_response",
        `DELETE FROM ${U7}.structured_decision_response`,
      ],
      [
        "agent_event_subscription",
        `UPDATE ${U7}.agent_event_subscription SET event_type_filter = 'X'`,
      ],
    ] as const) {
      const client = await db.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          "SELECT set_config('app.tenant_id',$1,true), set_config('app.principal_id',$2,true), set_config('app.correlation_id',$3,true), set_config('app.location_id','',true)",
          [randomUUID(), randomUUID(), randomUUID()],
        );
        await client.query(`SET LOCAL ROLE ${U7_DEFINER}`);
        const e = await expectFailureOf(client.query(sql));
        expect({ t, code: e.code }).toEqual({ t, code: "42501" });
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    }
  });

  it("no PUBLIC execute, runtime CREATE, grant option or runtime membership; runtimes cannot reach U4, U5 publication or U6", async () => {
    const { rows } = await db.pool.query(
      `SELECT 'public:' || p.proname AS x FROM pg_proc p WHERE p.pronamespace = '${U7}'::regnamespace AND has_function_privilege('public', p.oid, 'EXECUTE')
       UNION ALL SELECT 'create:' || r FROM unnest(ARRAY['${GATEWAY_RUNTIME}','${GRANT_AUTHORITY}','${U7_DEFINER}']) r, pg_namespace n
         WHERE n.nspname LIKE 'freebyrd%' AND has_schema_privilege(r, n.oid, 'CREATE')
       UNION ALL SELECT 'member:' || pg_get_userbyid(m.member) FROM pg_auth_members m
         WHERE pg_get_userbyid(m.roleid) IN ('${GATEWAY_RUNTIME}','${GRANT_AUTHORITY}')`,
    );
    expect(rows).toEqual([]);
    for (const target of [
      "freebyrd_action_ledger_delivery.accept_authorized_action_intent_v1",
      `${IN}.publish_canonical_event_v1`,
      `${IN}.request_canonical_event_publication_v1`,
      "freebyrd_provider_adapters.submit_adapter_read_result_v1",
    ]) {
      const [schema, name] = target.split(".");
      for (const role of [GATEWAY_RUNTIME, GRANT_AUTHORITY, U7_DEFINER]) {
        const ok = (
          await db.pool.query(
            `SELECT bool_or(has_function_privilege($1, p.oid, 'EXECUTE')) AS ok FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
              WHERE n.nspname=$2 AND p.proname=$3`,
            [role, schema, name],
          )
        ).rows[0].ok;
        expect({ role, target, ok }).toEqual({
          role,
          target,
          ok: ok === null ? null : false,
        });
      }
    }
  });
});

async function expectFailureOf(
  promise: Promise<unknown>,
): Promise<{ code?: string; message: string }> {
  return promise.then(
    () => {
      throw new Error("FB_TEST_EXPECTED_FAILURE_BUT_SUCCEEDED");
    },
    (reason: unknown) => {
      const e = reason as { code?: string; message?: string };
      if (e.message === "FB_TEST_EXPECTED_FAILURE_BUT_SUCCEEDED") throw reason;
      return { code: e.code, message: String(e.message) };
    },
  );
}
