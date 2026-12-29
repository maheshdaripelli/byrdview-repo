import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { unit8 as u8 } from "../../packages/modules/migration-readiness/src/index.js";
import * as canonical8 from "../../packages/modules/migration-readiness/src/unit8/canonical.js";
import * as contracts8 from "../../packages/modules/migration-readiness/src/unit8/contracts.js";
import * as digest8 from "../../packages/modules/migration-readiness/src/unit8/digest.js";
import * as index8 from "../../packages/modules/migration-readiness/src/unit8/index.js";
import { moduleBoundary } from "../../packages/modules/migration-readiness/src/index.js";
import { unit7 as u7 } from "../../packages/modules/agent-gateway-orchestration/src/index.js";
import {
  expectedUnit8MigrationNames,
  unit8MigrationsTable,
  unit8Stage,
  unit8VerificationRef,
  verifyUnit8MigrationManifest,
} from "../../apps/migration/src/unit8.js";
import { verifyUnit7MigrationManifest } from "../../apps/migration/src/unit7.js";
import * as kit8 from "../fixtures/unit8/kit.js";

/**
 * Engine-free Unit 8 contract checks (work order §7.1; packaging ruling §3): composite and return shapes, digest
 * determinism and sensitivity, the exact eight-function roster, the sealed target reader, the closed reason-code set,
 * the literal registry, no target write, the preserved U7 UNAVAILABLE registry, manifest/predecessor identity and
 * frozen lockfile/configuration bytes. No database, container or network.
 */
const DIR = "db/migrations/unit8";
const M601 = `${DIR}/202610010601_unit8_source_inventory_mapping.sql`;
const M602 = `${DIR}/202610010602_unit8_rehearsal_checkpoint_reconciliation.sql`;
const M603 = `${DIR}/202610010603_unit8_ports_acl_catalog_assertions.sql`;
const read = (p: string) => readFile(resolve(p), "utf8");
const all = async () =>
  (await read(M601)) + (await read(M602)) + (await read(M603));
const sha256 = (b: Buffer | string) =>
  createHash("sha256").update(b).digest("hex");

function compositeFields(sql: string, type: string): [string, string][] {
  const m = sql.match(
    new RegExp(`CREATE TYPE [a-z_]+\\.${type} AS \\((.*?)\\n\\);`, "s"),
  );
  if (!m) throw new Error(`type ${type} not found`);
  return m[1]!
    .split(",")
    .map((f) => f.trim())
    .filter(Boolean)
    .map((f) => {
      const [name, ...rest] = f.split(/\s+/);
      return [name!, rest.join(" ")];
    });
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
function functionBody(sql: string, fn: string): string {
  const start = sql.indexOf(
    `CREATE FUNCTION freebyrd_migration_readiness.${fn}(`,
  );
  if (start < 0) throw new Error(`function ${fn} not found`);
  const end = sql.indexOf("\n$$;", start);
  return sql.slice(start, end);
}
/** The ARRAY[...] fed to the request-digest recomputation that follows `'<prefix>|1|'`. */
function digestArray(body: string, prefix: string): string[] {
  const at = body.indexOf(`'${prefix}|1|'`);
  if (at < 0) throw new Error(`digest ${prefix} not found`);
  const arr = body.slice(
    body.indexOf("ARRAY[", at) + 6,
    body.indexOf("]::text[]", at),
  );
  return arr
    .split(/,(?![^()]*\))/)
    .map((s) => s.trim())
    .filter(Boolean);
}
/** Field name referenced by one digest array element (p_request.x / v_ref.x / literal). */
const elementField = (e: string): string =>
  e.match(/(?:p_request|v_ref)\.([a-z_]+)/)?.[1] ?? `literal:${e}`;

const FROZEN = {
  "pnpm-lock.yaml":
    "2a8c3dd8fd2c96156d41ad0a35248c44365f6c3d5ff6b293a9e0e0bfbabe15c5",
  "pnpm-workspace.yaml":
    "9c5d60331f78fbcd1238de7469b970667e6cf73e10bfe979b04b42b75827787b",
  "package.json":
    "8497010dac84065bcc483aad2f17d2f8f515644e91b781c8aa0623af4ef17b35",
  "tsconfig.json":
    "5e3f83ffd8fe7b7f9903d74d3cab8255b982323f10012e29d377654efa2a4674",
  "tsconfig.tests.json":
    "29e64dd9ea362ee75d6d71626951d840be7374d10967017dcc9016787242ba84",
  ".dependency-cruiser.cjs":
    "e66a0abe19c82659d2ed68d1fe606b11a0e72516bf7905f1c87769b6264663b4",
} as const;
const PREDECESSORS = {
  "db/migrations/202609300003_unit2_append_only_audit.sql":
    "1a92d59176522aa9655770adfe403f4ba2492d43b8a4bc52942788303a5e7f66",
  "db/migrations/unit5/202610010303_unit5_canonical_event_ports.sql":
    "fb9f89e229b3de38bb362b163fc2610fb25437977d94fb86fa544bd6577ea567",
  "db/migrations/unit5/202610010304_unit5_acl_rls_catalog_assertions.sql":
    "c7fe6873a758ccf7f1c2974f2e8534a5e1b3f648a98e1c21eb63224b4c6cc25f",
  "db/migrations/unit6-m403/202610010403_unit6_ports_acl_catalog_assertions.sql":
    "58c31f73e742950175914f5f1d6c17e2565a71fe79c7f282dcf119bac1729eb2",
  "db/migrations/unit7/202610010501_unit7_agent_principal_grants.sql":
    "6f94ee042e7694d58052ceae945759715d5c8cd8ef3cdef055cd74e45edcaeea",
  "db/migrations/unit7/202610010502_unit7_gateway_sdr_subscription.sql":
    "9042d215de0d8cd34e4925fde46d6b63e02fbeb98b36de82494af6179f99cef2",
  "db/migrations/unit7/202610010503_unit7_acl_catalog_assertions.sql":
    "8d1a6b77d31a9f4a0512f58b069a1a37b262d55d48fa9c3298368d289c1de922",
  "apps/migration/src/unit7.ts":
    "c920726be54b417cd130de471ff995dc953c927c5dc34fbebbaec580c4550af3",
  "db/verification/unit7-verification.sql":
    "5ae9e0447028183adf5317323077c45a231dcb2ec913a2cc7eee29f83d18ee11",
} as const;

const scope = {
  tenantId: "a8000000-0000-4000-8000-000000000001",
  principalId: "a8000000-0000-4000-8000-000000000002",
  locationId: null,
  scopeKind: "TENANT" as const,
};

describe("U8 manifest, predecessor identity and frozen bytes (§1.2, §2.3, packaging ruling §2.2)", () => {
  it("the three-entry manifest verifies against the directory and on-disk hashes", async () => {
    const manifest = await verifyUnit8MigrationManifest();
    expect(manifest.stage).toBe("U8_MIGRATION_READINESS_V1");
    expect(unit8Stage).toBe(u8.U8_STAGE);
    expect(unit8MigrationsTable).toBe("freebyrd_unit8_migrations");
    expect(unit8VerificationRef).toBe("db/verification/unit8-verification.sql");
    expect(manifest.migrations.map((m) => m.name)).toEqual([
      ...expectedUnit8MigrationNames,
    ]);
    for (const m of manifest.migrations)
      expect(sha256(await readFile(resolve(DIR, m.name)))).toBe(m.sha256);
    await verifyUnit7MigrationManifest();
  });

  it("every bound predecessor input is byte-identical (no Unit 1-7 edit)", async () => {
    for (const [path, hash] of Object.entries(PREDECESSORS))
      expect({ path, hash: sha256(await readFile(resolve(path))) }).toEqual({
        path,
        hash,
      });
  });

  it("the lockfile and every frozen root/workspace configuration file is byte-identical", async () => {
    for (const [path, hash] of Object.entries(FROZEN))
      expect({ path, hash: sha256(await readFile(resolve(path))) }).toEqual({
        path,
        hash,
      });
    const lock = await read("pnpm-lock.yaml");
    expect(lock).not.toMatch(/migration-readiness/);
  });

  it("the module is a source directory only: exactly the five permitted files, no package or build artifact", async () => {
    const base = "packages/modules/migration-readiness";
    const found: string[] = [];
    const walk = async (d: string): Promise<void> => {
      for (const e of await readdir(resolve(d), { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) await walk(p);
        else found.push(p);
      }
    };
    await walk(base);
    expect(found.sort()).toEqual(
      [
        `${base}/src/index.ts`,
        `${base}/src/unit8/canonical.ts`,
        `${base}/src/unit8/contracts.ts`,
        `${base}/src/unit8/digest.ts`,
        `${base}/src/unit8/index.ts`,
      ].sort(),
    );
    for (const absent of ["package.json", "tsconfig.json", "dist"])
      await expect(stat(resolve(base, absent))).rejects.toThrow();
  });

  it("each of the five source files is reached by a direct relative import here and exports what Unit 8 uses", () => {
    expect(moduleBoundary.name).toBe("migration-readiness");
    expect(index8.u8RequestDigest).toBe(u8.u8RequestDigest);
    expect(index8.canonicalDigest).toBe(canonical8.canonicalDigest);
    expect(contracts8.U8_FUNCTIONS).toBe(u8.U8_FUNCTIONS);
    expect(digest8.targetFactDigest).toBe(u8.targetFactDigest);
    expect(typeof canonical8.boolPart).toBe("function");
  });
});

describe("U8 composites and return shapes (§5.1-§5.3)", () => {
  it("every composite matches the exported field order and SQL type, and every public request starts with the envelope", async () => {
    const sql = await all();
    for (const [type, fields] of Object.entries(u8.U8_REQUEST_FIELDS)) {
      expect({ type, fields: compositeFields(sql, type) }).toEqual({
        type,
        fields: fields.map(([name, kind]) => [
          name,
          u8.U8_FIELD_SQL_TYPES[kind],
        ]),
      });
      if (
        type !== "fb_u8_target_rehearsal_evidence_ref_v1" &&
        type !== u8.U8_TARGET.requestType
      )
        expect(fields.slice(0, u8.U8_ENVELOPE_FIELDS.length)).toEqual([
          ...u8.U8_ENVELOPE_FIELDS,
        ]);
    }
    expect(Object.keys(u8.U8_REQUEST_FIELDS).sort()).toEqual(
      [
        ...Object.values(u8.U8_FUNCTIONS).map((f) => f.argType),
        "fb_u8_target_rehearsal_evidence_ref_v1",
      ].sort(),
    );
    expect(sql.match(/CREATE TYPE /g)).toHaveLength(9);
    expect(sql).not.toMatch(/recorded_at_utc timestamptz,?\s*(\n|\))/);
  });

  it("the seven ports return exactly the five Rev-5 columns; the sealed reader returns the ruling's tuple", async () => {
    const sql = await all();
    for (const fn of u8.U8_PUBLIC_PORTS)
      expect({ fn, cols: returnFields(sql, fn) }).toEqual({
        fn,
        cols: [...u8.U8_PORT_RETURN],
      });
    expect(returnFields(sql, u8.U8_TARGET.functionName)).toEqual([
      ...u8.U8_TARGET_RETURN,
    ]);
  });

  it("each server request-digest recomputation hashes exactly the composite fields in order (request_digest excluded)", async () => {
    const sql = await all();
    for (const [fn, spec] of Object.entries(u8.U8_FUNCTIONS)) {
      const body = functionBody(sql, fn);
      const expected = (
        u8.U8_REQUEST_FIELDS[spec.argType] as readonly (readonly [
          string,
          string,
        ])[]
      )
        .filter(([name]) => name !== "request_digest")
        .flatMap(([name, kind]) =>
          kind === "ref" ? u8.U8_EVIDENCE_REF_FIELDS.map(([n]) => n) : [name],
        );
      expect({
        fn,
        fields: digestArray(body, spec.contract).map(elementField),
      }).toEqual({ fn, fields: expected });
    }
  });

  it("the checkpoint port builds the reader request in the reader's field order from locator + server-derived fence", async () => {
    const body = functionBody(
      await read(M602),
      "advance_rehearsal_checkpoint_v1",
    );
    const elements = digestArray(body, u8.U8_TARGET.contractName);
    expect(elements).toHaveLength(14);
    expect(elements.slice(0, 2)).toEqual([
      `'${u8.U8_TARGET.contractName}'`,
      "'1'",
    ]);
    expect(elements[9]).toBe("v_ref.target_response_id::text");
    expect(elements[11]).toBe("v_cp.checkpoint_sequence::text");
    expect(elements[12]).toBe("encode(v_cp.mapping_set_digest,'hex')");
    expect(elements[13]).toMatch(/^to_char\(v_floor /);
    expect(body).toMatch(
      /v_floor timestamptz := clock_timestamp\(\) - interval '1 hour'/,
    );
    expect(u8.U8_TARGET.freshnessSeconds).toBe(3600);
  });
});

describe("U8 canonical digests (deterministic, sensitive, SQL-equivalent encoding)", () => {
  it("encodes NULL as -1: and UTF-8 octet lengths exactly as the SQL form", () => {
    const manual = createHash("sha256")
      .update("p|1|" + "-1:" + "2:ab" + "3:é1", "utf8")
      .digest();
    expect(canonical8.canonicalDigest("p|1|", [null, "ab", "é1"])).toEqual(
      manual,
    );
    expect(canonical8.timestampPart(new Date("2026-10-05T01:02:03.456Z"))).toBe(
      "2026-10-05T01:02:03.456000Z",
    );
    expect(
      canonical8.uuidsPart(["A8000000-0000-4000-8000-000000000001", "b"]),
    ).toBe("a8000000-0000-4000-8000-000000000001,b");
    expect(canonical8.boolPart(false)).toBe("false");
  });

  const builders: [
    string,
    () => Record<string, unknown>,
    u8.U8CompositeType,
  ][] = [
    [
      "inventory",
      () => kit8.buildInventory(scope, "c8000000-0000-4000-8000-000000000001"),
      "fb_u8_source_inventory_request_v1",
    ],
    [
      "mapping",
      () =>
        kit8.buildMapping(
          scope,
          "c8000000-0000-4000-8000-000000000001",
          "e8000000-0000-4000-8000-000000000001",
        ),
      "fb_u8_field_mapping_request_v1",
    ],
    [
      "start",
      () =>
        kit8.buildRehearsalStart(
          scope,
          "c8000000-0000-4000-8000-000000000001",
          "e8000000-0000-4000-8000-000000000001",
          [
            {
              id: "f8000000-0000-4000-8000-000000000001",
              mappingDigest: kit8.u8SyntheticDigest("m"),
            },
          ],
        ),
      "fb_u8_rehearsal_start_request_v1",
    ],
    [
      "run-advance",
      () =>
        kit8.buildRunAdvance(
          scope,
          "c8000000-0000-4000-8000-000000000001",
          "d8000000-0000-4000-8000-000000000001",
          1,
          "EXPANDED",
        ),
      "fb_u8_checkpoint_advance_request_v1",
    ],
    [
      "reconciliation",
      () =>
        kit8.buildReconciliation(
          scope,
          "c8000000-0000-4000-8000-000000000001",
          "d8000000-0000-4000-8000-000000000001",
          "d8000000-0000-4000-8000-000000000002",
          2,
          kit8.u8SyntheticDigest("set"),
          "MATCH",
        ),
      "fb_u8_reconciliation_request_v1",
    ],
    [
      "recovery",
      () =>
        kit8.buildRecovery(
          scope,
          "c8000000-0000-4000-8000-000000000001",
          "d8000000-0000-4000-8000-000000000001",
          "PROPOSE",
        ),
      "fb_u8_recovery_plan_request_v1",
    ],
    [
      "read",
      () =>
        kit8.buildReadinessRead(
          scope,
          "c8000000-0000-4000-8000-000000000001",
          "e8000000-0000-4000-8000-000000000001",
        ),
      "fb_u8_readiness_read_request_v1",
    ],
  ];

  it("each request digest is deterministic and changes when any single field changes", () => {
    for (const [label, build, type] of builders) {
      const request = build();
      const { request_digest, ...unsigned } = request as Record<
        string,
        unknown
      > & { request_digest: Buffer };
      expect({
        label,
        same: u8.u8RequestDigest(type, unsigned).equals(request_digest),
      }).toEqual({ label, same: true });
      for (const [name, kind] of u8.U8_REQUEST_FIELDS[
        type
      ] as readonly (readonly [string, string])[]) {
        if (name === "request_digest") continue;
        const v = unsigned[name];
        const changed =
          kind === "bytea"
            ? kit8.u8SyntheticDigest(`changed|${name}`)
            : kind === "ts"
              ? new Date("2030-01-01T00:00:00.000Z")
              : kind === "bool"
                ? !(v as boolean)
                : kind === "int" || kind === "bigint"
                  ? Number(v ?? 0) + 7
                  : kind === "uuids"
                    ? ["f8000000-0000-4000-8000-0000000000ff"]
                    : kind === "uuid"
                      ? "f8000000-0000-4000-8000-0000000000ee"
                      : kind === "ref"
                        ? {
                            ...kit8.buildCheckpointApply(
                              scope,
                              "c",
                              "d",
                              1,
                              "e",
                              1,
                              kit8.checkpointPosition(
                                "d",
                                1,
                                kit8.u8SyntheticDigest("s"),
                              ),
                              {
                                target_contract_name: "x",
                                target_contract_version: "1",
                                target_response_id:
                                  "f8000000-0000-4000-8000-0000000000dd",
                                target_response_digest:
                                  kit8.u8SyntheticDigest("r"),
                                source_sequence: 1,
                                tenant_id: scope.tenantId,
                                location_id: null,
                                scope_kind: "TENANT",
                                mapping_set_digest: kit8.u8SyntheticDigest("s"),
                                verification_timestamp_utc: new Date(0),
                              },
                            ).target_evidence_ref,
                          }
                        : `${String(v ?? "")}X`;
        const digest = u8.u8RequestDigest(type, {
          ...unsigned,
          [name]: changed,
        });
        expect({
          label,
          name,
          sensitive: !digest.equals(request_digest),
        }).toEqual({ label, name, sensitive: true });
      }
    }
  });

  it("the nested evidence locator is part of the checkpoint digest; a TENANT locator with NULL location is accepted", () => {
    const position = kit8.checkpointPosition(
      "d8000000-0000-4000-8000-000000000001",
      1,
      kit8.u8SyntheticDigest("set"),
    );
    const ref: u8.U8TargetRehearsalEvidenceRefV1 = {
      target_contract_name: u8.U8_TARGET.contractName,
      target_contract_version: "1",
      target_response_id: "f8000000-0000-4000-8000-000000000010",
      target_response_digest: kit8.u8SyntheticDigest("resp"),
      source_sequence: 1,
      tenant_id: scope.tenantId,
      location_id: null,
      scope_kind: "TENANT",
      mapping_set_digest: kit8.u8SyntheticDigest("set"),
      verification_timestamp_utc: new Date("2026-10-05T00:00:00.000Z"),
    };
    const a = kit8.buildCheckpointApply(
      scope,
      "c",
      "d8000000-0000-4000-8000-000000000001",
      3,
      "e",
      1,
      position,
      ref,
    );
    const b = kit8.buildCheckpointApply(
      scope,
      "c",
      "d8000000-0000-4000-8000-000000000001",
      3,
      "e",
      1,
      position,
      {
        ...ref,
        source_sequence: 2,
      },
    );
    const { request_digest: da, ...ua } = a;
    const { request_digest: db, ...ub } = b;
    expect(
      u8.checkpointAdvanceRequestDigest({
        ...ua,
        request_id: ub.request_id,
        idempotency_key: ub.idempotency_key,
      }),
    ).not.toEqual(db);
    expect(da.length).toBe(32);
  });

  it("mapping-set and target-fact digests are order-stable and binding-sensitive", () => {
    const m1 = {
      id: "B8000000-0000-4000-8000-000000000002",
      mappingDigest: kit8.u8SyntheticDigest("2"),
    };
    const m2 = {
      id: "a8000000-0000-4000-8000-000000000001",
      mappingDigest: kit8.u8SyntheticDigest("1"),
    };
    expect(u8.mappingSetDigest([m1, m2])).toEqual(
      u8.mappingSetDigest([m2, m1]),
    );
    expect(u8.mappingSetDigest([m1, m2])).not.toEqual(
      u8.mappingSetDigest([m1]),
    );
    const fact: u8.U8TargetFact = {
      target_response_id: "f8000000-0000-4000-8000-000000000020",
      target_contract_name: u8.U8_TARGET.contractName,
      target_contract_version: "1",
      tenant_id: scope.tenantId,
      location_id: null,
      scope_kind: "TENANT",
      source_sequence: 1,
      mapping_set_digest: kit8.u8SyntheticDigest("set"),
      target_response_digest: kit8.u8SyntheticDigest("resp"),
      target_status: "CONFIRMED",
      verified_at_utc: new Date("2026-10-05T00:00:00.000Z"),
    };
    const base = u8.targetFactDigest(fact);
    for (const change of [
      { target_status: "REVOKED" as const },
      { source_sequence: 2 },
      { verified_at_utc: new Date("2026-10-05T00:00:00.001Z") },
      { location_id: "f8000000-0000-4000-8000-000000000021" },
      { mapping_set_digest: kit8.u8SyntheticDigest("other") },
    ])
      expect(u8.targetFactDigest({ ...fact, ...change })).not.toEqual(base);
  });
});

describe("U8 roster, owners, grantees and the sealed target reader (§3, §5.2, §5.3)", () => {
  it("exactly eight functions: seven public ports plus one sealed reader, each created by its final owner", async () => {
    const files = [M601, M602, M603];
    let total = 0;
    for (const file of files) {
      const sql = await read(file);
      for (const m of sql.matchAll(
        /CREATE FUNCTION freebyrd_migration_readiness\.([a-z0-9_]+)\(/g,
      )) {
        total++;
        const fn = m[1]! as u8.U8FunctionName;
        const spec = u8.U8_FUNCTIONS[fn];
        expect(spec).toBeDefined();
        expect({
          fn,
          file: file.includes(`0${spec.migration.slice(1)}_`),
        }).toEqual({ fn, file: true });
        const setRole = sql.lastIndexOf("SET ROLE ", m.index);
        expect({
          fn,
          role: sql.slice(setRole, sql.indexOf(";", setRole)),
        }).toEqual({ fn, role: `SET ROLE ${spec.owner}` });
        const header = sql.slice(m.index, sql.indexOf("AS $$", m.index));
        expect(header).toContain(
          `(\n  p_request freebyrd_migration_readiness.${spec.argType}\n)`,
        );
        expect(header).toContain(
          "LANGUAGE plpgsql SECURITY DEFINER\nSET search_path = pg_catalog, freebyrd_migration_readiness, freebyrd_control, freebyrd_evidence_audit, pg_temp\n",
        );
        expect(sql.slice(m.index, m.index + 4000)).toContain(
          "#variable_conflict use_column",
        );
        expect(sql).toContain(
          `REVOKE ALL ON FUNCTION freebyrd_migration_readiness.${fn}(`,
        );
        expect(sql).toContain(
          `COMMENT ON FUNCTION freebyrd_migration_readiness.${fn}(`,
        );
      }
    }
    expect(total).toBe(8);
    expect(u8.U8_PUBLIC_PORTS).toHaveLength(7);
    expect(await all()).not.toMatch(
      /OWNER TO|CREATE OR REPLACE|ALTER FUNCTION/,
    );
  });

  it("M603 issues exactly one EXECUTE grantee per function (none for the read port; the reader only to the readiness definer)", async () => {
    const sql = await all();
    const grants = [
      ...sql.matchAll(
        /GRANT EXECUTE ON FUNCTION freebyrd_migration_readiness\.([a-z0-9_]+)\([^;]*?\) TO ([a-z_]+);/gs,
      ),
    ]
      .map((m) => `${m[1]}=>${m[2]}`)
      .sort();
    const expected = Object.entries(u8.U8_FUNCTIONS)
      .flatMap(([fn, spec]) => spec.grantees.map((g) => `${fn}=>${g}`))
      .sort();
    expect(grants).toEqual(expected);
    expect(sql).not.toMatch(
      /GRANT EXECUTE[^;]*read_synthetic_rehearsal_target_status_v1[^;]*TO fb_migration_readiness_(runtime|recovery_authority)/s,
    );
    expect(sql).not.toMatch(/GRANT[^;]*fb_read_model_export_definer/);
  });

  it("the M603 assertion roster, predecessor list, privilege roster, policies and types equal the module constants", async () => {
    const m603 = await read(M603);
    for (const [fn, spec] of Object.entries(u8.U8_FUNCTIONS))
      expect(m603).toMatch(
        new RegExp(
          `\\('${fn}',\\s*'freebyrd_migration_readiness\\.${spec.argType}'`,
        ),
      );
    for (const entry of u8.U8_PREDECESSOR_COMPOSITION) {
      const [kind, object, privilege] = entry.split(":");
      expect(m603).toContain(
        `('${kind}:${object}:fb_migration_readiness_definer:${privilege}')`,
      );
    }
    for (const [table, columns] of Object.entries(u8.U8_UPDATE_COLUMNS))
      for (const column of columns)
        expect(m603).toContain(
          `('${table}.${column}:fb_migration_readiness_definer:UPDATE')`,
        );
    for (const [type, grantees] of Object.entries(u8.U8_TYPE_GRANTEES))
      expect(m603).toContain(`('${type}:${[...grantees].sort().join(",")}')`);
    expect(m603).toMatch(/<> 26\n/);
    expect(m603).toMatch(/<> 15\n/);
    expect(m603).toMatch(/WHERE c\.relnamespace = v_ns\) <> 17/);
    expect(m603).toContain(
      "(SELECT count(*) FROM pg_proc p WHERE p.pronamespace = v_ns) <> 8",
    );
    const tables = [
      ...(await all()).matchAll(
        /CREATE TABLE freebyrd_migration_readiness\.([a-z0-9_]+) \(/g,
      ),
    ].map((m) => m[1]);
    expect(tables.sort()).toEqual([...u8.U8_RELATIONS].sort());
  });

  it("the sealed reader is static and read-only, and reads context directly (no predecessor grant to its owner)", async () => {
    const body = functionBody(await read(M602), u8.U8_TARGET.functionName);
    expect(body).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|MERGE)\b/);
    expect(body).not.toMatch(
      /\bEXECUTE\b|freebyrd_control\.|freebyrd_evidence_audit\./,
    );
    expect(body).toContain("current_setting('app.tenant_id', true)");
    const grants = [
      ...(await all()).matchAll(/GRANT [^;]+ TO ([^;]+);/g),
    ].filter((m) => m[1]!.includes(u8.U8_ROLES.targetDefiner));
    for (const g of grants)
      expect(g[0]).not.toMatch(/freebyrd_control|freebyrd_evidence_audit/);
  });
});

describe("U8 closed target reasons, literal registry, no target write and the U7 boundary (§5.3, §5.4)", () => {
  it("only the six closed target reasons are assigned to target outcomes, and the gap/checkpoint CHECKs admit no other", async () => {
    const m602 = await read(M602);
    const body = functionBody(m602, "advance_rehearsal_checkpoint_v1");
    const assigned = [
      ...new Set(
        [...body.matchAll(/v_reason := '([A-Z0-9_]+)'/g)].map((m) => m[1]),
      ),
    ].sort();
    expect(assigned).toEqual([...u8.U8_TARGET_REASON_CODES].sort());
    const gapCheck = m602.match(
      /gap_kind = 'TARGET' AND reason_code IN \(([^)]*)\)/,
    )![1]!;
    expect(
      gapCheck
        .replace(/\s+/g, "")
        .split(",")
        .map((s) => s.replace(/'/g, ""))
        .sort(),
    ).toEqual([...u8.U8_TARGET_REASON_CODES].sort());
    const readerReasons = [
      ...new Set(
        [
          ...functionBody(m602, u8.U8_TARGET.functionName).matchAll(
            /'(U8_TARGET_[A-Z_]+|UNKNOWN_TARGET_CONTRACT)'/g,
          ),
        ].map((m) => m[1]!),
      ),
    ];
    for (const r of readerReasons)
      expect(u8.U8_TARGET_REASON_CODES as readonly string[]).toContain(r);
    // Every restrictive outcome appends a gap and BLOCKs in the same statement path as the event.
    expect(body).toMatch(
      /SET checkpoint_state = 'BLOCKED'[\s\S]*INSERT INTO freebyrd_migration_readiness\.migration_gap/,
    );
    expect(body).toMatch(
      /EXCEPTION WHEN OTHERS THEN\n\s*-- [^\n]*\n\s*v_reason := 'UNKNOWN_TARGET_CONTRACT';/,
    );
  });

  it("the server decision order matches the module rule for every restrictive observation", () => {
    const ok: u8.U8TargetReadObservation = {
      registryExact: true,
      refContractExact: true,
      refBindingExact: true,
      readerRaised: false,
      readerRowCount: 1,
      returnedBindingExact: true,
      status: "CONFIRMED",
      fresh: true,
      readerReason: null,
    };
    expect(u8.u8SelectTargetReason(ok)).toBeNull();
    const cases: [
      Partial<u8.U8TargetReadObservation>,
      u8.U8TargetReasonCode,
    ][] = [
      [{ registryExact: false }, "UNKNOWN_TARGET_CONTRACT"],
      [{ refContractExact: false }, "UNKNOWN_TARGET_CONTRACT"],
      [{ readerRaised: true }, "UNKNOWN_TARGET_CONTRACT"],
      [{ readerRowCount: 0 }, "UNKNOWN_TARGET_CONTRACT"],
      [{ readerRowCount: 2 }, "UNKNOWN_TARGET_CONTRACT"],
      [{ status: "PARTIAL" }, "UNKNOWN_TARGET_CONTRACT"],
      [{ readerReason: "SOMETHING_ELSE" }, "UNKNOWN_TARGET_CONTRACT"],
      [{ refBindingExact: false }, "U8_TARGET_BINDING_MISMATCH"],
      [{ returnedBindingExact: false }, "U8_TARGET_BINDING_MISMATCH"],
      [
        { readerReason: "U8_TARGET_BINDING_MISMATCH" },
        "U8_TARGET_BINDING_MISMATCH",
      ],
      [{ status: "UNKNOWN" }, "U8_TARGET_STATUS_UNKNOWN"],
      [{ status: "REJECTED" }, "U8_TARGET_STATUS_REJECTED"],
      [{ status: "REVOKED", fresh: false }, "U8_TARGET_STATUS_REVOKED"],
      [{ fresh: false }, "U8_TARGET_STATUS_STALE"],
      [{ readerReason: "U8_TARGET_STATUS_STALE" }, "U8_TARGET_STATUS_STALE"],
    ];
    for (const [change, reason] of cases)
      expect({
        change,
        reason: u8.u8SelectTargetReason({ ...ok, ...change }),
      }).toEqual({ change, reason });
  });

  it("the registry is literal and one-row: CHECK-pinned in M602, created empty, inserted once by fb_migration in M603", async () => {
    const m602 = await read(M602);
    const m603 = await read(M603);
    expect(m602).toContain(
      `CHECK (registry_code = '${u8.U8_TARGET.registryCode}')`,
    );
    expect(m602).toContain(`'${u8.U8_TARGET.functionIdentity}'`);
    expect(m602).not.toMatch(
      /INSERT INTO freebyrd_migration_readiness\.rehearsal_target_registry/,
    );
    expect(
      m603.match(
        /INSERT INTO freebyrd_migration_readiness\.rehearsal_target_registry/g,
      ),
    ).toHaveLength(1);
    const insertAt = m603.indexOf(
      "INSERT INTO freebyrd_migration_readiness.rehearsal_target_registry",
    );
    expect(
      m603.slice(m603.lastIndexOf("SET ROLE ", insertAt), insertAt),
    ).toMatch(/^SET ROLE fb_migration;/);
    const rr = u8.targetRequestReturnContract();
    expect(m603).toContain(`'${rr}'`);
    expect(m602).toContain(`'${rr}'`);
    expect(u8.targetRegistryDigests().functionIdentity).toEqual(
      createHash("sha256").update(u8.U8_TARGET.functionIdentity).digest(),
    );
  });

  it("no Unit 8 migration writes, alters or references a target, predecessor or Unit 7 relation", async () => {
    for (const file of [M601, M602, M603]) {
      const sql = await read(file);
      for (const m of sql.matchAll(
        /(INSERT INTO|UPDATE|DELETE FROM|TRUNCATE|ALTER TABLE)\s+([a-z_]+)\.([a-z0-9_]+)/g,
      ))
        expect({ file, stmt: `${m[1]} ${m[2]}` }).toEqual({
          file,
          stmt: `${m[1]} freebyrd_migration_readiness`,
        });
      expect(sql).not.toMatch(
        /freebyrd_(configuration_authority|policy_action|action_ledger_delivery|provider_adapters|provider_capability_health|read_model_export|event_ingress_normalization)\./,
      );
      expect(sql).not.toMatch(
        /REFERENCES freebyrd_(?!tenant_location\.(tenant|location)\(|identity_scope\.principal\(|migration_readiness\.)/,
      );
    }
  });

  it("the U7 route registry is asserted as exactly the four literal UNAVAILABLE rows and is never written (F2 stays open)", async () => {
    const m603 = await read(M603);
    const literal = [...u7.U7_TARGET_ROUTES]
      .map((r) => `${r.routeCode}:${r.lane}:UNAVAILABLE`)
      .sort()
      .join(",");
    expect(m603).toContain(`IS DISTINCT FROM '${literal}'`);
    expect(await all()).not.toMatch(
      /(INSERT INTO|UPDATE|DELETE FROM)\s+freebyrd_agent_gateway_orchestration/,
    );
  });
});

describe("U8 state machines (§4.1)", () => {
  it("run edges: the forward chain with mandatory OBSERVING, FAILED from non-terminal, FAILED->RECOVERY_REQUIRED only", () => {
    const states = u8.U8_STATES.run;
    const allowed: string[] = [];
    for (const from of states)
      for (const to of states)
        if (u8.u8RunEdgeAllowed(from, to)) allowed.push(`${from}->${to}`);
    expect(allowed.sort()).toEqual(
      [
        "PLANNED->EXPANDED",
        "EXPANDED->BACKFILLING",
        "BACKFILLING->RECONCILING",
        "RECONCILING->ADOPTED",
        "ADOPTED->OBSERVING",
        "OBSERVING->CONTRACTING",
        "CONTRACTING->COMPLETED",
        ...[
          "PLANNED",
          "EXPANDED",
          "BACKFILLING",
          "RECONCILING",
          "ADOPTED",
          "OBSERVING",
          "CONTRACTING",
        ].map((s) => `${s}->FAILED`),
        "FAILED->RECOVERY_REQUIRED",
      ].sort(),
    );
    expect(u8.u8RunEdgeAllowed("ADOPTED", "CONTRACTING")).toBe(false);
  });

  it("readiness: every step is an allowed edge, TBD never reaches READY directly, READY needs the full bitmap", () => {
    const triggers: u8.U8ReadinessTrigger[] = [
      "RECONCILIATION_MATCH",
      "RECONCILIATION_RESTRICTIVE",
      "RECONCILIATION_NOT_APPLICABLE",
      "RUN_ADOPTED",
      "RUN_COMPLETED",
      "RUN_FAILED",
      "TARGET_RESTRICTIVE",
    ];
    for (const from of u8.U8_STATES.readiness)
      for (const trigger of triggers)
        for (const gaps of [0, 1])
          for (const bitmap of [0, 64, 127, 191, 255]) {
            const to = u8.u8ReadinessStep(
              from,
              u8.u8ReadinessGoal(trigger, gaps, bitmap),
            );
            if (to === null) continue;
            expect(
              (u8.U8_READINESS_EDGES[from] as readonly string[]).includes(to),
            ).toBe(true);
            if (to === "READY")
              expect({ from, bitmap, gaps }).toEqual({
                from: "EVIDENCED",
                bitmap: 255,
                gaps: 0,
              });
          }
    expect(u8.u8ReadinessStep("TBD", "READY")).toBe("PENDING");
    expect(u8.u8ReadinessStep("READY", "READY")).toBeNull();
    expect(
      u8.u8EvidenceBitmap({
        owner: true,
        sourceContract: true,
        profileSample: true,
        accessCertification: true,
        mappingCrosswalk: true,
        runCompleted: true,
        allCheckpointsReconciled: true,
        signoff: true,
      }),
    ).toBe(255);
  });

  it("the SQL readiness CHECK encodes exactly the module edge table and READY's complete bitmap", async () => {
    const m602 = await read(M602);
    for (const [from, tos] of Object.entries(u8.U8_READINESS_EDGES)) {
      if (tos.length === 0) {
        expect(m602).not.toContain(`(prior_readiness_state = '${from}'`);
        continue;
      }
      const list =
        tos.length === 1
          ? `readiness_state = '${tos[0]}'`
          : `readiness_state IN (${tos.map((t) => `'${t}'`).join(",")})`;
      expect(m602).toContain(`(prior_readiness_state = '${from}' AND ${list})`);
    }
    expect(m602).toContain(
      "CHECK (readiness_state <> 'READY' OR required_evidence_bitmap = 255)",
    );
  });
});

describe("U8 independent static-review regressions", () => {
  it("terminal run states cannot fall through the edge check (NULL next state rejects)", async () => {
    const body = functionBody(
      await read(M602),
      "advance_rehearsal_checkpoint_v1",
    );
    expect(body).toContain(
      "IF NOT ((v_next IS NOT NULL AND p_request.requested_state = v_next)",
    );
  });

  it("role posture reads the real password column (pg_authid), never the masked pg_roles constant", async () => {
    const m603 = await read(M603);
    expect(m603).toContain("JOIN pg_authid au ON au.oid = r.oid");
    expect(m603).not.toMatch(/\br\.rolpassword\b/);
    expect(await read(unit8VerificationRef)).not.toMatch(/rolpassword/);
  });

  it("a NOT_APPLICABLE reconciliation never moves readiness; recovery NULLs fail validation; claims match whole tokens", async () => {
    const m602 = await read(M602);
    expect(m602).toContain(
      "IF v_trigger <> 'RECONCILIATION_NOT_APPLICABLE' THEN",
    );
    expect(m602).not.toMatch(/v_goal := 'NOT_APPLICABLE'/);
    expect(
      u8.u8ReadinessGoal("RECONCILIATION_NOT_APPLICABLE", 0, 0),
    ).toBeNull();
    expect(m602).toContain(
      "p_request.plan_operation = 'PROPOSE' AND p_request.recovery_strategy IS NOT NULL",
    );
    expect(m602).toContain(
      "p_request.expected_plan_version IS NOT NULL AND p_request.expected_plan_version >= 1",
    );
    const pattern = new RegExp(
      (await read(M601)).match(/~ '(\(\^\|\[\^a-z\]\)\(prod[^']*)'/)![1]!,
    );
    for (const ok of [
      "delivery",
      "product_id",
      "action-ledger-delivery",
      "olive",
    ])
      expect({ ok, hit: pattern.test(ok) }).toEqual({ ok, hit: false });
    for (const bad of [
      "prod_account",
      "provider-adapters",
      "cutover_flag",
      "go|live",
      "activation",
    ])
      expect({ bad, hit: pattern.test(bad) }).toEqual({ bad, hit: true });
  });
});

describe("U8 role fixture (§3.1)", () => {
  it("creates exactly the four NOLOGIN/NOINHERIT roles and only the two SET-only definer memberships", async () => {
    const sql = await read("tests/fixtures/unit8/u8_role_bootstrap.sql");
    const roles = sql.match(/ARRAY\['([^\]]*)'\]/s)![1]!.split(/',\s*'/);
    expect(roles.sort()).toEqual(Object.values(u8.U8_ROLES).sort());
    expect(sql).toContain(
      "NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS",
    );
    const memberships = [
      ...sql.matchAll(
        /^GRANT ([a-z_]+) TO ([a-z_]+) WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;$/gm,
      ),
    ].map((m) => `${m[1]}>${m[2]}`);
    expect(memberships.sort()).toEqual(
      u8.U8_SET_ONLY_DEFINERS.map((d) => `${d}>fb_migration`).sort(),
    );
    expect(sql.match(/^GRANT /gm)).toHaveLength(2);
    expect(sql).not.toMatch(
      /PASSWORD|LOGIN [^N]|fb_read_model_export_definer\b(?! is)/,
    );
  });
});
