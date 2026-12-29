import { describe, expect, it } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/** Static no-effect / claim-ceiling scan of every Unit 5 / U6-foundation source path (§9, §10.4, §11 items 13-15). */
async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(resolve(dir), { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(path)));
    else out.push(path);
  }
  return out;
}
const sourceRoots = [
  "packages/modules/evidence-audit/src/unit5",
  "packages/modules/event-ingress-normalization/src/unit5",
  "packages/modules/provider-capability-health/src/unit6",
  "packages/modules/provider-adapters/src/unit6",
  "packages/testkit/src/unit5",
  "packages/testkit/src/unit6",
  "tests/fixtures/unit5",
  "db/migrations/unit5",
  "db/migrations/unit6",
];
const singleFiles = [
  "apps/migration/src/unit5.ts",
  "apps/migration/src/unit6.ts",
];
const load = async () => {
  const paths = [
    ...(await Promise.all(sourceRoots.map(walk))).flat(),
    ...singleFiles,
  ];
  return Promise.all(
    paths.map(async (p) => ({
      path: p,
      text: await readFile(resolve(p), "utf8"),
    })),
  );
};

describe("no provider, network, credential or real-data surface (§11 item 15)", () => {
  it("imports no network/process/provider-SDK module and performs no fetch", async () => {
    for (const { path, text } of await load()) {
      if (!/\.ts$/.test(path)) continue;
      expect({
        path,
        hit:
          text.match(
            /from\s+["'](node:)?(http|https|http2|net|tls|dns|dgram|child_process|worker_threads)["']/,
          )?.[0] ?? null,
      }).toEqual({ path, hit: null });
      expect({
        path,
        hit:
          text.match(
            /from\s+["'](@aws-sdk|@supabase|firebase-admin|auth0|axios|node-fetch|undici|@hubspot|stripe|twilio|@sendgrid)[^"']*["']/,
          )?.[0] ?? null,
      }).toEqual({ path, hit: null });
      expect({ path, fetch: /\bfetch\s*\(/.test(text) }).toEqual({
        path,
        fetch: false,
      });
    }
  });

  it("reads no environment secret; the only env read is the optional catalog-export directory", async () => {
    for (const { path, text } of await load()) {
      const reads = [...text.matchAll(/process\.env\.([A-Z0-9_]+)/g)].map(
        (m) => m[1],
      );
      for (const name of reads)
        expect({ path, name }).toEqual({
          path,
          name: "FREEBYRD_U5_CATALOG_EXPORT_DIR",
        });
      expect({ path, bracket: /process\.env\[/.test(text) }).toEqual({
        path,
        bracket: false,
      });
    }
  });

  it("contains no URL, endpoint, credential material or real-looking identity", async () => {
    for (const { path, text } of await load()) {
      expect({
        path,
        url:
          text.match(
            /\b(https?|wss?|ftp|amqp|redis|postgres(ql)?):\/\/[^\s'"`]+/,
          )?.[0] ?? null,
      }).toEqual({ path, url: null });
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
          text.match(
            /[A-Za-z0-9._%+-]+@(?!sha256)[A-Za-z0-9.-]+\.[a-z]{2,}/,
          )?.[0] ?? null,
      }).toEqual({ path, email: null });
    }
  });
});

describe("claim ceiling LOCAL_SYNTHETIC; FUTURE_* are non-executable modeled states", () => {
  it("every module contract declares the LOCAL_SYNTHETIC claim ceiling", async () => {
    for (const p of [
      "packages/modules/evidence-audit/src/unit5/contracts.ts",
      "packages/modules/event-ingress-normalization/src/unit5/contracts.ts",
      "packages/modules/provider-capability-health/src/unit6/contracts.ts",
      "packages/modules/provider-adapters/src/unit6/contracts.ts",
    ])
      expect(await readFile(resolve(p), "utf8")).toMatch(
        /CLAIM_CEILING = "LOCAL_SYNTHETIC" as const/,
      );
  });

  it("FUTURE_ADAPTER and FUTURE_REAL only ever return RESTRICTED in SQL", async () => {
    const m301 = await readFile(
      resolve(
        "db/migrations/unit5/202610010301_unit5_ingress_evidence_foundation.sql",
      ),
      "utf8",
    );
    const m401 = await readFile(
      resolve(
        "db/migrations/unit6/202610010401_unit6_connection_capability_credential.sql",
      ),
      "utf8",
    );
    expect(
      m301.match(
        /source_kind <> 'LOCAL_SYNTHETIC' THEN\s+RETURN QUERY SELECT[^;]*'RESTRICTED'/g,
      ),
    ).toHaveLength(2);
    expect(m401).toMatch(
      /connection_kind = 'FUTURE_REAL' THEN\s+RETURN QUERY SELECT[^;]*'RESTRICTED'/,
    );
    expect(m401).toMatch(
      /credential_reference_id IS NOT NULL THEN\s+RETURN QUERY SELECT[^;]*'RESTRICTED'/,
    );
  });
});

describe("module ownership boundaries (§11 items 13-14)", () => {
  it("U5/U6 migrations never write U4 or U3 objects and never DROP/ALTER predecessor objects", async () => {
    for (const { path, text } of (await load()).filter((f) =>
      f.path.startsWith("db/migrations/"),
    )) {
      // Only a read-only predecessor existence assertion (to_regclass) may name a U4 relation.
      const u4 = text.replace(
        /to_regclass\('freebyrd_action_ledger_delivery\.[a-z_]+'\)/g,
        "",
      );
      expect({ path, u4: /freebyrd_action_ledger_delivery/.test(u4) }).toEqual({
        path,
        u4: false,
      });
      expect({
        path,
        u3: /freebyrd_(configuration_authority|policy_action|platform_control|canonical_lifecycle)\./.test(
          text,
        ),
      }).toEqual({ path, u3: false });
      expect({
        path,
        drop: /\bDROP\s+(TABLE|FUNCTION|SCHEMA|TYPE|ROLE|POLICY|INDEX)\b/i.test(
          text,
        ),
      }).toEqual({ path, drop: false });
      for (const m of text.matchAll(/ALTER TABLE ([a-z_]+\.[a-z0-9_]+)/g))
        expect({ path, altered: m[1] }).toEqual({
          path,
          altered: expect.not.stringMatching(
            /^freebyrd_(tenant_location|identity_scope|control)\.|^freebyrd_evidence_audit\.audit_/,
          ),
        });
      expect({
        path,
        dynamic: /\bEXECUTE\s+(format\s*\(|'|\$\$)/i.test(text),
      }).toEqual({ path, dynamic: false });
    }
  });

  it("U5 DML targets only U5/evidence relations; U6 DML only U6 relations", async () => {
    const dml = /(INSERT INTO|UPDATE|DELETE FROM)\s+(freebyrd_[a-z_]+)\./g;
    for (const { path, text } of (await load()).filter((f) =>
      f.path.startsWith("db/migrations/"),
    )) {
      const allowed = path.includes("/unit5/")
        ? ["freebyrd_event_ingress_normalization", "freebyrd_evidence_audit"]
        : ["freebyrd_provider_capability_health", "freebyrd_provider_adapters"];
      for (const m of text.matchAll(dml))
        expect({ path, schema: m[2] }).toEqual({
          path,
          schema: expect.toBeOneOf(allowed),
        });
    }
  });

  it("modules import no other module and no U4 surface", async () => {
    for (const { path, text } of (await load()).filter((f) =>
      f.path.startsWith("packages/modules/"),
    )) {
      for (const m of text.matchAll(/from\s+["']([^"']+)["']/g))
        expect({ path, spec: m[1] }).toEqual({
          path,
          spec: expect.stringMatching(/^(\.\/[a-z0-9-]+\.js|node:crypto)$/),
        });
    }
  });
});

describe("D2/D3 fixture confinement", () => {
  it("U6 fact seeding/mutation appears only in tests/fixtures/unit6/** (never in modules, apps or specs)", async () => {
    const roots = ["packages", "apps", "tests"];
    const all = (await Promise.all(roots.map(walk)))
      .flat()
      .filter((p) => p.endsWith(".ts") && !p.includes("node_modules"));
    const dml =
      /(INSERT INTO|UPDATE|DELETE FROM)\s+(\$\{(HE|AD)\}|freebyrd_provider_(capability_health|adapters))\./;
    for (const path of all) {
      if (path.startsWith("tests/fixtures/unit6/")) continue;
      const text = await readFile(resolve(path), "utf8");
      expect({ path, dml: dml.test(text) }).toEqual({ path, dml: false });
    }
  });

  it("the D3 fault fixture is armed only by the U5 fixture and has no request/GUC/env toggle", async () => {
    for (const { path, text } of await load()) {
      if (path.endsWith(".sql")) {
        expect({
          path,
          guc: /current_setting\('app\.(?!tenant_id|principal_id|correlation_id|location_id)/.test(
            text,
          ),
        }).toEqual({ path, guc: false });
        continue;
      }
      if (/INSERT INTO \$\{IN\}\.publication_fault_fixture/.test(text))
        expect(path).toBe("tests/fixtures/unit5/harness.ts");
      expect({ path, toggle: /process\.env\.[A-Z_]*FAULT/.test(text) }).toEqual(
        { path, toggle: false },
      );
    }
  });
});
