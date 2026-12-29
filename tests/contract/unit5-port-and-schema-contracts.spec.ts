import { describe, expect, it } from "vitest";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  expectedTrancheOrder,
  signatureOf,
  unit5U6FunctionRoster,
  unit5U6TypeUsage,
  verifyUnit5MigrationManifest,
} from "../../apps/migration/src/unit5.js";
import { verifyUnit6FoundationMigrationManifest } from "../../apps/migration/src/unit6.js";
import * as evidence from "../../packages/modules/evidence-audit/src/unit5/index.js";
import * as ingress from "../../packages/modules/event-ingress-normalization/src/unit5/index.js";
import * as health from "../../packages/modules/provider-capability-health/src/unit6/index.js";
import * as adapters from "../../packages/modules/provider-adapters/src/unit6/index.js";
import {
  buildCaptureEnvelope,
  buildCrosswalkRegistration,
  buildNormalization,
  buildRegistration,
} from "../fixtures/unit5/harness.js";

const files = [
  "db/migrations/unit5/202610010301_unit5_ingress_evidence_foundation.sql",
  "db/migrations/unit6/202610010401_unit6_connection_capability_credential.sql",
  "db/migrations/unit6/202610010402_unit6_crosswalk_ingress_cursor.sql",
  "db/migrations/unit5/202610010302_unit5_scope_dedup_and_quarantine.sql",
  "db/migrations/unit5/202610010303_unit5_canonical_event_ports.sql",
  "db/migrations/unit5/202610010304_unit5_acl_rls_catalog_assertions.sql",
];
const sqlAll = async () =>
  (await Promise.all(files.map((f) => readFile(resolve(f), "utf8")))).join(
    "\n",
  );
const norm = (s: string) => s.replace(/\s+/g, " ").trim();

/** Parses CREATE TYPE schema.name AS (field type, ...) into ordered field names. */
function compositeFields(sql: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const m of sql.matchAll(
    /CREATE TYPE ([a-z_]+\.[a-z0-9_]+) AS \(([\s\S]*?)\n\);/g,
  ))
    out.set(
      m[1]!,
      m[2]!
        .split(",")
        .map((part) => part.trim().split(/\s+/)[0]!)
        .filter(Boolean),
    );
  return out;
}

describe("function roster parity (work order §8, D1-D6 annex §2.1, N2)", () => {
  it("runner roster equals the module contract rosters (owner and literal grantees)", () => {
    const fromModules = new Map<string, readonly string[]>([
      ...Object.entries(evidence.U5_EVIDENCE_FUNCTIONS).map(
        ([k, v]) => [k, v.grantees] as const,
      ),
      ...Object.entries(ingress.U5_INGRESS_FUNCTIONS).map(
        ([k, v]) => [k, v.grantees] as const,
      ),
      ...Object.entries(health.U6_HEALTH_FUNCTIONS).map(
        ([k, v]) => [k, v.grantees] as const,
      ),
      ...Object.entries(adapters.U6_ADAPTERS_FUNCTIONS).map(
        ([k, v]) => [k, v.grantees] as const,
      ),
    ]);
    expect(fromModules.size).toBe(16);
    expect(unit5U6FunctionRoster).toHaveLength(16);
    for (const spec of unit5U6FunctionRoster)
      expect([...spec.grantees].sort()).toEqual(
        [...(fromModules.get(spec.name) ?? ["MISSING"])].sort(),
      );
    expect(
      unit5U6FunctionRoster.filter(
        (f) =>
          f.schema !== "freebyrd_provider_capability_health" &&
          f.schema !== "freebyrd_provider_adapters",
      ),
    ).toHaveLength(10);
  });

  it("each function is created exactly once with its exact fixed search_path, SECURITY DEFINER and one composite argument", async () => {
    const sql = await sqlAll();
    for (const spec of unit5U6FunctionRoster) {
      const creates = [
        ...sql.matchAll(
          new RegExp(
            `CREATE FUNCTION ${spec.schema}\\.${spec.name}\\(\\s*p_[a-z]+ ${spec.schema}\\.${spec.argType}\\s*\\)`,
            "g",
          ),
        ),
      ];
      expect({ fn: spec.name, creates: creates.length }).toEqual({
        fn: spec.name,
        creates: 1,
      });
      const body = sql.slice(
        creates[0]!.index!,
        sql.indexOf("$$;", creates[0]!.index!),
      );
      expect(body).toContain("LANGUAGE plpgsql SECURITY DEFINER");
      expect(norm(body)).toContain(
        `SET ${spec.searchPath.replace("search_path=", "search_path = ")}`,
      );
      expect(body).not.toMatch(/\bEXECUTE\s+(format|'|\$)/i); // no dynamic SQL
      expect(body).not.toMatch(/\bDEFAULT\b/);
    }
  });

  it("every EXECUTE grant in the tranche targets only a literal roster grantee, without grant option", async () => {
    const sql = await sqlAll();
    const roster = new Map(
      unit5U6FunctionRoster.map((f) => [`${f.schema}.${f.name}`, f]),
    );
    for (const m of sql.matchAll(
      /GRANT EXECUTE ON FUNCTION ([a-z_]+\.[a-z0-9_]+)\(([\s\S]*?)\)\s*TO ([^;]+);/g,
    )) {
      const fn = m[1]!;
      expect(m[3]).not.toMatch(/GRANT OPTION|PUBLIC/i);
      const grantees = m[3]!.split(",").map((g) => g.trim());
      const spec = roster.get(fn);
      if (!spec) {
        // Predecessor D1 surface only (setting helpers and the frozen audit append).
        expect(fn).toMatch(
          /^freebyrd_(control\.(require_uuid_setting|optional_location_id|assert_scope_context)|evidence_audit\.append_audit_event)$/,
        );
        continue;
      }
      for (const g of grantees)
        expect({ fn, g, ok: spec.grantees.includes(g) }).toEqual({
          fn,
          g,
          ok: true,
        });
    }
    expect(sql).not.toMatch(/WITH GRANT OPTION/i);
    expect(sql).not.toMatch(/\bTO PUBLIC\b/i);
  });

  it("annex §2.2: exactly one internal access-audit grant to the ingress definer, issued in M304", async () => {
    const m304 = await readFile(resolve(files[5]!), "utf8");
    expect(norm(m304)).toContain(
      "GRANT EXECUTE ON FUNCTION freebyrd_evidence_audit.record_evidence_access_v1( freebyrd_evidence_audit.fb_u5_evidence_access_request_v1 ) TO fb_event_ingress_normalization_definer;",
    );
    const earlier = (
      await Promise.all(
        files.slice(0, 5).map((f) => readFile(resolve(f), "utf8")),
      )
    ).join("\n");
    expect(earlier).not.toMatch(
      /record_evidence_access_v1\([^)]*\)\s*TO fb_event_ingress_normalization_definer/,
    );
  });
});

describe("composite type contracts", () => {
  it("SQL composite fields match the TS contracts and builders field-for-field", async () => {
    const types = compositeFields(await sqlAll());
    expect(
      types.get(
        "freebyrd_evidence_audit.fb_u5_raw_evidence_reference_write_request_v1",
      ),
    ).toEqual([
      ...evidence.U5_EVIDENCE_TYPE_FIELDS
        .fb_u5_raw_evidence_reference_write_request_v1,
    ]);
    expect(
      types.get("freebyrd_evidence_audit.fb_u5_evidence_access_request_v1"),
    ).toEqual([
      ...evidence.U5_EVIDENCE_TYPE_FIELDS.fb_u5_evidence_access_request_v1,
    ]);
    expect(
      types.get(
        "freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_v1",
      ),
    ).toEqual([...ingress.U5_CANONICAL_DELIVERY_V1_FIELDS]);
    const scope = {
      tenantId: "0f000000-0000-4000-8000-000000000001",
      principalId: "0f000000-0000-4000-8000-000000000002",
      locationId: null,
      scopeKind: "TENANT" as const,
    };
    const connection = {
      providerConnectionId: "0f000000-0000-4000-8000-000000000003",
      connectionDigest: Buffer.alloc(32),
      connectionVersion: 1,
    };
    const mapping = {
      ingressMappingId: "0f000000-0000-4000-8000-000000000004",
      ingressMappingDigest: Buffer.alloc(32),
      adapterMappingId: "0f000000-0000-4000-8000-000000000005",
      adapterMappingDigest: Buffer.alloc(32),
    };
    const crosswalk = {
      externalKeyHash: Buffer.alloc(32),
      canonicalObjectId: "0f000000-0000-4000-8000-000000000006",
      canonicalObjectDigest: Buffer.alloc(32),
    };
    const lineage = {
      lineageId: "0f000000-0000-4000-8000-000000000007",
      stateVersion: 1,
      contentSha256: Buffer.alloc(32),
    };
    const built: Array<[string, object]> = [
      [
        "freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1",
        buildCaptureEnvelope(scope, scope.principalId, "c"),
      ],
      [
        "freebyrd_event_ingress_normalization.fb_u5_ingress_normalization_request_v1",
        buildNormalization(
          { scope, connection, mapping, crosswalk },
          scope.principalId,
          lineage,
          "n",
        ),
      ],
      [
        "freebyrd_provider_capability_health.fb_u6_provider_connection_registration_request_v1",
        buildRegistration(scope, scope.principalId),
      ],
      [
        "freebyrd_provider_adapters.fb_u6_provider_crosswalk_registration_request_v1",
        buildCrosswalkRegistration(
          scope,
          scope.principalId,
          connection,
          mapping,
          crosswalk,
        ),
      ],
    ];
    for (const [type, object] of built)
      expect({ type, keys: Object.keys(object).sort() }).toEqual({
        type,
        keys: [...types.get(type)!].sort(),
      });
    for (const type of Object.keys(unit5U6TypeUsage))
      expect({ type, declared: types.has(type) }).toEqual({
        type,
        declared: true,
      });
  });

  it("N2 request type is exactly the twelve N2 §3.2 fields with no caller lifecycle/fact assertion", async () => {
    const types = compositeFields(await sqlAll());
    const fields = types.get(
      "freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1",
    )!;
    expect(fields).toEqual([
      "contract_name",
      "request_id",
      "idempotency_key",
      "tenant_id",
      "location_id",
      "scope_kind",
      "principal_id",
      "correlation_id",
      "causation_id",
      "provider_connection_id",
      "expected_connection_digest",
      "expected_connection_version",
    ]);
  });

  it("canonical envelope/fact relations carry no raw, locator, credential or external-ID column", async () => {
    const sql = await sqlAll();
    for (const table of [
      "canonical_event_envelope",
      "canonical_event_fact",
      "canonical_publication_log",
    ]) {
      const body = sql.slice(
        sql.indexOf(
          `CREATE TABLE freebyrd_event_ingress_normalization.${table} (`,
        ),
      );
      const definition = body.slice(0, body.indexOf("\n);"));
      for (const banned of ingress.U5_PROHIBITED_CANONICAL_FIELDS)
        expect({
          table,
          banned,
          present: new RegExp(`\\n\\s+${banned}\\s`).test(definition),
        }).toEqual({ table, banned, present: false });
      expect(definition).not.toMatch(/\bjsonb?\b/);
    }
  });

  it("contract literals in SQL equal the TS contract constants", async () => {
    const sql = await sqlAll();
    for (const c of [
      ...Object.values(evidence.U5_EVIDENCE_CONTRACTS),
      ...Object.values(ingress.U5_INGRESS_CONTRACTS),
      health.U6_HEALTH_CONTRACTS.connectionRegistration,
      health.U6_HEALTH_CONTRACTS.syntheticCapabilitySnapshot,
      health.U6_HEALTH_CONTRACTS.connectionRevocation,
      ...Object.values(adapters.U6_ADAPTERS_CONTRACTS),
    ])
      expect(sql).toContain(`'${c.name}'`);
    expect(sql).toContain(`'${health.U6_HEALTH_CONTRACTS.lifecycleFactRead}'`);
    for (const [code, id] of Object.entries(
      health.U6_STATIC_ADAPTER_IDENTITIES,
    ))
      expect(sql).toContain(`('${id}', '${code}', '1'`);
  });
});

describe("manifests, order and determinism", () => {
  it("verifies the exact M301-M304 and M401-M402 manifests and records the Rev-5 executable order", async () => {
    const u5 = await verifyUnit5MigrationManifest();
    const u6 = await verifyUnit6FoundationMigrationManifest();
    expect(u5.migrations.map((m) => m.name.slice(0, 12))).toEqual([
      "202610010301",
      "202610010302",
      "202610010303",
      "202610010304",
    ]);
    expect(u6.migrations.map((m) => m.name.slice(0, 12))).toEqual([
      "202610010401",
      "202610010402",
    ]);
    const manifest = JSON.parse(
      await readFile(
        resolve("db/schema/unit5-migration-checksums.json"),
        "utf8",
      ),
    ) as { executableOrder: string[] };
    expect(manifest.executableOrder).toEqual([...expectedTrancheOrder]);
  });

  it("rejects a single changed migration byte before any DDL", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fb-u5-manifest-"));
    try {
      for (const p of [
        "db/migrations/unit5",
        "db/schema",
        "tests/fixtures/unit5",
      ])
        await cp(resolve(p), join(dir, p), { recursive: true });
      await cp(resolve("pnpm-lock.yaml"), join(dir, "pnpm-lock.yaml"));
      await verifyUnit5MigrationManifest(dir);
      const target = join(dir, files[4]!);
      await writeFile(target, (await readFile(target, "utf8")) + "\n");
      await expect(verifyUnit5MigrationManifest(dir)).rejects.toThrow(
        /FB_UNIT5_MIGRATION_MANIFEST_MISMATCH:CHECKSUM_/,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("signatures are schema-qualified single composite arguments", () => {
    for (const spec of unit5U6FunctionRoster)
      expect(signatureOf(spec)).toMatch(
        /^freebyrd_[a-z_]+\.[a-z0-9_]+\(freebyrd_[a-z_]+\.fb_u[56]_[a-z0-9_]+\)$/,
      );
  });
});
