import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { unit7 as u7 } from "../../packages/modules/agent-gateway-orchestration/src/index.js";
import {
  expectedUnit7MigrationNames,
  unit7MigrationsTable,
  unit7Stage,
  verifyUnit7MigrationManifest,
} from "../../apps/migration/src/unit7.js";

/** Engine-free Unit 7 contract checks: composite/return shapes, roster, routes, digests, manifest and frozen inputs. */
const M501 =
  "db/migrations/unit7/202610010501_unit7_agent_principal_grants.sql";
const M502 =
  "db/migrations/unit7/202610010502_unit7_gateway_sdr_subscription.sql";
const M503 =
  "db/migrations/unit7/202610010503_unit7_acl_catalog_assertions.sql";
const text = async () =>
  (await readFile(resolve(M501), "utf8")) +
  (await readFile(resolve(M502), "utf8"));
const sha256 = (b: Buffer | string) =>
  createHash("sha256").update(b).digest("hex");

function compositeFields(sql: string, type: string): string[] {
  const m = sql.match(
    new RegExp(`CREATE TYPE [a-z_]+\\.${type} AS \\((.*?)\\n\\);`, "s"),
  );
  if (!m) throw new Error(`type ${type} not found`);
  return m[1]!
    .split(",")
    .map((f) => f.trim().split(/\s+/)[0]!)
    .filter(Boolean);
}
function returnFields(sql: string, fn: string): string[] {
  const m = sql.match(
    new RegExp(
      `CREATE FUNCTION [a-z_]+\\.${fn}\\([^)]*\\)\\s*RETURNS TABLE\\((.*?)\\)\\nLANGUAGE`,
      "s",
    ),
  );
  if (!m) throw new Error(`function ${fn} not found`);
  return m[1]!.split(",").map((f) => f.trim().split(/\s+/)[0]!);
}

const ENVELOPE = [
  "contract_name",
  "contract_version",
  "request_id",
  "idempotency_key",
  "tenant_id",
  "location_id",
  "scope_kind",
  "principal_ref",
  "actor_ref",
  "correlation_id",
  "causation_id",
  "classification",
  "provenance_digest",
  "request_digest",
  "occurred_at_utc",
];

describe("U7 composites and return shapes (§3.4, §5.1, §5.2)", () => {
  it("every U7 composite matches the exported field order and every request composite starts with the §5.1 envelope", async () => {
    const sql = await text();
    for (const [type, fields] of Object.entries(u7.U7_REQUEST_FIELDS)) {
      expect({ type, fields: compositeFields(sql, type) }).toEqual({
        type,
        fields: [...fields],
      });
      if (type !== "fb_u7_sdr_fact_v1")
        expect(fields.slice(0, ENVELOPE.length)).toEqual(ENVELOPE);
    }
    expect(Object.keys(u7.U7_REQUEST_FIELDS).sort()).toEqual(
      [
        ...Object.values(u7.U7_FUNCTIONS).map((f) => f.argType),
        "fb_u7_sdr_fact_v1",
      ].sort(),
    );
  });

  it("operational ports return the Rev-5 five columns; SDR respond, read and export status have their literal shapes", async () => {
    const sql = await text();
    const five = [
      "request_or_subject_id",
      "classification",
      "state",
      "response_digest",
      "reason_code",
    ];
    for (const fn of [
      "submit_agent_intent_v1",
      "create_structured_decision_request_v1",
      "manage_agent_event_subscription_v1",
      "revoke_agent_grant_v1",
    ])
      expect({ fn, cols: returnFields(sql, fn) }).toEqual({ fn, cols: five });
    expect(returnFields(sql, "request_agent_read_v1")).toEqual([
      ...five,
      "delivery",
    ]);
    expect(
      returnFields(sql, "respond_to_structured_decision_request_v1"),
    ).toEqual([
      "sdr_id",
      "classification",
      "sdr_state",
      "response_id",
      "response_digest",
      "reason_code",
    ]);
    expect(returnFields(sql, "read_agent_export_grant_status_v1")).toEqual([
      "grant_status",
      "agent_principal_id",
      "contract_grant_id",
      "data_scope_id",
      "export_definition_code",
      "purpose_code",
      "redaction_policy_id",
      "redaction_policy_digest",
      "max_classification",
      "scope_kind",
      "effective_until_utc",
      "grant_version",
      "fact_digest",
    ]);
  });

  it("names no U5 composite in any U7 function signature or declaration (final-owner creation before M503)", async () => {
    const sql = await readFile(resolve(M502), "utf8");
    const headers = [...sql.matchAll(/CREATE FUNCTION[\s\S]*?\nBEGIN\n/g)].map(
      (m) => m[0],
    );
    expect(headers).toHaveLength(6);
    for (const h of headers)
      expect(h).not.toMatch(/freebyrd_event_ingress_normalization\.fb_u5_/);
    expect(sql).not.toMatch(/OWNER TO/);
  });

  it("each of the seven functions is created inside a SET ROLE fb_agent_gateway_definer section", async () => {
    for (const [file, n] of [
      [M501, 1],
      [M502, 6],
    ] as const) {
      const sql = await readFile(resolve(file), "utf8");
      const section = sql.slice(
        sql.indexOf("SET ROLE fb_agent_gateway_definer;"),
        sql.lastIndexOf("RESET ROLE;"),
      );
      expect((section.match(/^CREATE FUNCTION /gm) ?? []).length).toBe(n);
      expect((sql.match(/^CREATE FUNCTION /gm) ?? []).length).toBe(n);
    }
  });
});

describe("closed roster, routes and literals", () => {
  it("seven functions, four lanes, four UNAVAILABLE routes; no excluded callable anywhere in source", async () => {
    expect(Object.keys(u7.U7_FUNCTIONS)).toHaveLength(7);
    expect(u7.U7_LANES).toEqual([
      "ONBOARDING",
      "CSA",
      "VGM",
      "INBOUND_SHIFTFREE_SALES",
    ]);
    expect(u7.U7_TARGET_ROUTES).toHaveLength(4);
    const all = (await text()) + (await readFile(resolve(M503), "utf8"));
    for (const name of u7.U7_EXCLUDED_CALLABLES)
      expect({
        name,
        created: new RegExp(
          `CREATE (OR REPLACE )?FUNCTION [a-z_]+\\.${name}\\b`,
        ).test(all),
      }).toEqual({ name, created: false });
    expect(all).not.toMatch(/'AVAILABLE'\s*,\s*'20/);
  });
});

describe("canonical digests", () => {
  it("are deterministic and sensitive to every request field", () => {
    const base = {
      contract_name: u7.U7_CONTRACTS.grantRevoke,
      contract_version: "1",
      request_id: "00000000-0000-4000-8000-000000000001",
      idempotency_key: "00000000-0000-4000-8000-000000000002",
      tenant_id: "00000000-0000-4000-8000-000000000003",
      location_id: null,
      scope_kind: "TENANT" as const,
      principal_ref: "00000000-0000-4000-8000-000000000004",
      actor_ref: "00000000-0000-4000-8000-000000000004",
      correlation_id: "00000000-0000-4000-8000-000000000005",
      causation_id: null,
      classification: "INTERNAL" as const,
      provenance_digest: Buffer.alloc(32, 1),
      occurred_at_utc: null,
      agent_principal_id: "00000000-0000-4000-8000-000000000006",
      grant_kind: "LANE" as const,
      grant_id: "00000000-0000-4000-8000-000000000007",
      expected_grant_version: 1,
      reason_code: "SYNTHETIC_REASON",
      evidence_digest: Buffer.alloc(32, 2),
      effective_at_utc: new Date("2026-10-04T00:00:00.000Z"),
    };
    const d = u7.agentGrantRevokeRequestDigest(base);
    expect(u7.agentGrantRevokeRequestDigest({ ...base })).toEqual(d);
    for (const [k, v] of Object.entries({
      expected_grant_version: 2,
      grant_kind: "CONTRACT",
      location_id: "00000000-0000-4000-8000-000000000009",
      occurred_at_utc: new Date(0),
    }))
      expect(
        u7
          .agentGrantRevokeRequestDigest({ ...base, [k]: v } as typeof base)
          .equals(d),
      ).toBe(false);
  });

  it("encodes ordered facts as one length-prefixed field", () => {
    const fact = {
      fact_ordinal: 1,
      source_label: "SRC_LABEL",
      fact_ref_type: "REF_TYPE",
      fact_ref: "00000000-0000-4000-8000-00000000000a",
      fact_digest: Buffer.alloc(32, 3),
      observed_at_utc: new Date("2026-10-04T00:00:00.000Z"),
      fact_classification: "INTERNAL" as const,
    };
    expect(u7.sdrFactsText([])).toBeNull();
    expect(u7.sdrFactsText([fact])).toBe(
      `1:19:SRC_LABEL8:REF_TYPE36:00000000-0000-4000-8000-00000000000a64:${"03".repeat(32)}27:2026-10-04T00:00:00.000000Z8:INTERNAL`,
    );
  });
});

describe("migration manifest and frozen predecessor inputs", () => {
  it("the three-entry manifest verifies against on-disk bytes", async () => {
    const m = await verifyUnit7MigrationManifest();
    expect(m.stage).toBe(unit7Stage);
    expect(m.migrations.map((e) => e.name)).toEqual([
      ...expectedUnit7MigrationNames,
    ]);
    expect(unit7MigrationsTable).toBe("freebyrd_unit7_migrations");
  });

  it("frozen verifier/spec and predecessor M403 sources are byte-identical to their bound hashes", async () => {
    const bound: Record<string, string> = {
      "db/verification/unit5-u6-foundation-verification.sql":
        "cbf9bd912cf9943ae99f282a8b6102e63b6fa91b026db2a92df6ec45c48ea0fb",
      "tests/integration/unit5-migration-catalog.spec.ts":
        "59e30077a4ed6c9ddb598e88c6e6eba17462ed19670729bc0ee33add6b642759",
      "db/migrations/unit6-m403/202610010403_unit6_ports_acl_catalog_assertions.sql":
        "58c31f73e742950175914f5f1d6c17e2565a71fe79c7f282dcf119bac1729eb2",
      "tests/integration/unit6-m403-catalog-acl.spec.ts":
        "5a2f6c6bbec662e8614501d1acfa22bce867b4d18e84f1dcc8b3ca526d4c1f3c",
    };
    for (const [path, hash] of Object.entries(bound))
      expect({ path, hash: sha256(await readFile(resolve(path))) }).toEqual({
        path,
        hash,
      });
  });
});
