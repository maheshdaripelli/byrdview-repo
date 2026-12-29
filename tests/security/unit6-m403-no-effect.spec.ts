import { describe, expect, it } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/** Static no-effect, least-privilege and boundary scans of every Unit 6 M403 source path (§1.3, §5, §8.6). */
const M403 =
  "db/migrations/unit6-m403/202610010403_unit6_ports_acl_catalog_assertions.sql";
async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(resolve(dir), { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(path)));
    else out.push(path);
  }
  return out;
}
const load = async () => {
  const paths = [
    ...(await walk("db/migrations/unit6-m403")),
    ...(await walk("tests/fixtures/unit6")),
    "packages/modules/provider-adapters/src/unit6/m403-contracts.ts",
    "packages/modules/provider-adapters/src/unit6/m403-digest.ts",
    "packages/modules/provider-capability-health/src/unit6/m403-contracts.ts",
    "packages/modules/provider-capability-health/src/unit6/m403-digest.ts",
    "packages/testkit/src/unit6/index.ts",
    "apps/migration/src/unit6-m403.ts",
    "db/verification/unit6-m403-verification.sql",
    "db/schema/unit6-m403-migration-checksums.json",
  ];
  return Promise.all(
    paths.map(async (p) => ({
      path: p,
      text: await readFile(resolve(p), "utf8"),
    })),
  );
};

describe("no provider, network, credential or real-data surface", () => {
  it("imports no network/process/provider-SDK module and performs no fetch", async () => {
    for (const { path, text } of await load()) {
      if (!path.endsWith(".ts")) continue;
      expect({
        path,
        hit:
          text.match(
            /from\s+["'](node:)?(http|https|http2|net|tls|dns|dgram|child_process|worker_threads)["']/,
          )?.[0] ??
          text.match(
            /from\s+["'](@aws-sdk|axios|node-fetch|undici|stripe|twilio|@sendgrid|firebase-admin)[^"']*["']/,
          )?.[0] ??
          null,
      }).toEqual({ path, hit: null });
      expect({ path, fetch: /\bfetch\s*\(/.test(text) }).toEqual({
        path,
        fetch: false,
      });
    }
  });

  it("reads no environment secret; the only env read is the optional M403 catalog-export directory", async () => {
    for (const { path, text } of await load()) {
      for (const m of text.matchAll(/process\.env\.([A-Z0-9_]+)/g))
        expect({ path, name: m[1] }).toEqual({
          path,
          name: "FREEBYRD_U6_CATALOG_EXPORT_DIR",
        });
      expect({ path, bracket: /process\.env\[/.test(text) }).toEqual({
        path,
        bracket: false,
      });
    }
  });

  it("contains no URL, endpoint, credential material or email-like identity", async () => {
    for (const { path, text } of await load()) {
      expect({
        path,
        url:
          text.match(
            /\b(https?|wss?|ftp|amqp|redis|postgres(ql)?):\/\/[^\s'"`]+/,
          )?.[0] ?? null,
      }).toEqual({
        path,
        url: null,
      });
      expect({
        path,
        secret:
          /BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16}|xox[baprs]-|ghp_[A-Za-z0-9]{20,}|sk_live_|api[_-]?key\s*[:=]/i.test(
            text,
          ),
      }).toEqual({ path, secret: false });
      expect({
        path,
        email:
          text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/)?.[0] ??
          null,
      }).toEqual({ path, email: null });
    }
  });
});

describe("M403 SQL least privilege and immutability (static)", () => {
  it("no DROP, dynamic SQL, PUBLIC grant, grant option, role DDL, BYPASSRLS or security-invoker port", async () => {
    const text = await readFile(resolve(M403), "utf8");
    expect(text).not.toMatch(
      /\bDROP\s+(TABLE|FUNCTION|SCHEMA|TYPE|ROLE|POLICY|INDEX|CONSTRAINT|COLUMN)\b/i,
    );
    expect(text).not.toMatch(/\bEXECUTE\s+(format\s*\(|'|\$\$|[a-z_]+\s*;)/i);
    expect(text).not.toMatch(/\bTO\s+PUBLIC\b/i);
    expect(text).not.toMatch(/WITH GRANT OPTION/i);
    expect(text).not.toMatch(/\b(CREATE|ALTER|DROP)\s+ROLE\b/i);
    expect(text).not.toMatch(
      /\bBYPASSRLS\b|NO FORCE ROW LEVEL SECURITY|DISABLE ROW LEVEL SECURITY/i,
    );
    expect(text).not.toMatch(/CREATE OR REPLACE/i);
    expect(text).not.toMatch(/^\s*GRANT ALL\b/m);
    const functions = [
      ...text.matchAll(/CREATE FUNCTION ([a-z_]+\.[a-z0-9_]+)\(/g),
    ].map((m) => m[1]!);
    expect(functions.sort()).toEqual(
      [
        "freebyrd_provider_adapters.read_adapter_registry_fact_v1",
        "freebyrd_provider_adapters.record_adapter_inbound_verification_v1",
        "freebyrd_provider_adapters.submit_adapter_read_result_v1",
        "freebyrd_provider_capability_health.read_u4_restrictive_capability_fact_v1",
        "freebyrd_provider_capability_health.record_reconciliation_readback_v1",
      ].sort(),
    );
    for (const fn of functions) {
      const body = text.slice(text.indexOf(`CREATE FUNCTION ${fn}(`));
      const header = body.slice(0, body.indexOf("AS $$"));
      expect({
        fn,
        definer:
          /LANGUAGE plpgsql SECURITY DEFINER\nSET search_path = pg_catalog,/.test(
            header,
          ),
      }).toEqual({
        fn,
        definer: true,
      });
      expect({
        fn,
        variable: body
          .slice(body.indexOf("AS $$"), body.indexOf("AS $$") + 40)
          .includes("#variable_conflict use_column"),
      }).toEqual({
        fn,
        variable: true,
      });
      const revoke = text.indexOf(`REVOKE ALL ON FUNCTION ${fn}(`);
      const grant = text.indexOf(`GRANT EXECUTE ON FUNCTION ${fn}(`);
      expect({ fn, order: revoke > 0 && grant > revoke }).toEqual({
        fn,
        order: true,
      });
    }
  });

  it("alters only the three M402 relations, additively; never a M401/M402 predecessor definition", async () => {
    const text = await readFile(resolve(M403), "utf8");
    const altered = [
      ...text.matchAll(/ALTER TABLE ([a-z_]+\.[a-z0-9_]+)\n([\s\S]*?);\n/g),
    ];
    expect(altered.map((m) => m[1]).sort()).toEqual(
      [
        "freebyrd_provider_adapters.adapter_inbound_verification",
        "freebyrd_provider_adapters.adapter_source_observation",
        "freebyrd_provider_capability_health.reconciliation_readback",
      ].sort(),
    );
    for (const m of altered)
      for (const clause of m[2]!.split(/,\n\s+(?=ADD )/))
        expect({ table: m[1], clause: clause.trim().slice(0, 4) }).toEqual({
          table: m[1],
          clause: "ADD ",
        });
    expect(text).not.toMatch(/ALTER (FUNCTION|TYPE|POLICY|INDEX|SCHEMA)\b/);
    // The accepted M402 state check is named only inside the read-only definition assertion.
    expect(
      text.replace(
        /conname = 'adapter_source_observation_observation_state_check'/g,
        "",
      ),
    ).not.toMatch(/adapter_source_observation_observation_state_check/);
  });

  it("issues no U5 or U4 grant, no credential-reference grant, and writes only U6 relations", async () => {
    const text = await readFile(resolve(M403), "utf8");
    for (const g of text.matchAll(/GRANT [^;]+;/g)) {
      expect({
        g: g[0],
        u5: /freebyrd_event_ingress_normalization|freebyrd_evidence_audit/.test(
          g[0],
        ),
      }).toEqual({ g: g[0], u5: false });
      expect({
        g: g[0],
        u4: /freebyrd_action_ledger_delivery\./.test(g[0]),
      }).toEqual({ g: g[0], u4: false });
      expect({
        g: g[0],
        cred: /provider_credential_reference/.test(g[0]),
      }).toEqual({ g: g[0], cred: false });
      expect({
        g: g[0],
        runtimeTable:
          /ON TABLE[^;]*TO[^;]*(runtime|fb_verification|fb_action_ledger_delivery_definer)/.test(
            g[0],
          ),
      }).toEqual({
        g: g[0],
        runtimeTable: false,
      });
    }
    for (const m of text.matchAll(
      /(INSERT INTO|UPDATE|DELETE FROM)\s+(freebyrd_[a-z_]+)\.([a-z_]+)/g,
    ))
      expect({ target: `${m[2]}.${m[3]}` }).toEqual({
        target: expect.stringMatching(
          /^freebyrd_provider_(adapters|capability_health)\./,
        ),
      });
    expect(text).not.toMatch(/DELETE FROM/);
    expect(text).not.toMatch(
      /freebyrd_(configuration_authority|policy_action|platform_control|canonical_lifecycle)\./,
    );
    // No relation read of U5 tables: U5 is reached only through capture_raw_ingress_v1.
    expect(text).not.toMatch(
      /FROM freebyrd_event_ingress_normalization\.(?!capture_raw_ingress_v1)/,
    );
  });

  it("only the local synthetic adapter can verify or submit; FUTURE/NULL adapters restrict", async () => {
    const text = await readFile(resolve(M403), "utf8");
    expect(
      text.match(/'b6000000-0000-4000-8000-000000000002'::uuid/g)!.length,
    ).toBeGreaterThanOrEqual(2);
    expect(text).toMatch(/adapter_class <> 'LOCAL_SYNTHETIC_READ_ADAPTER'/);
    expect(text).not.toMatch(/'FUTURE_REAL_READ_ADAPTER'/);
  });
});
