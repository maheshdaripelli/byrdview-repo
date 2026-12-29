import { describe, expect, it } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/** Static no-effect, least-privilege and source-boundary scans of every Unit 7 source path (work order §7.3). */
const U7 = "freebyrd_agent_gateway_orchestration";
const MIGRATIONS = [
  "db/migrations/unit7/202610010501_unit7_agent_principal_grants.sql",
  "db/migrations/unit7/202610010502_unit7_gateway_sdr_subscription.sql",
  "db/migrations/unit7/202610010503_unit7_acl_catalog_assertions.sql",
];
async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(resolve(dir), { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === "dist" ||
      entry.name.startsWith(".")
    )
      continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(path)));
    else out.push(path);
  }
  return out;
}
const read = (p: string) => readFile(resolve(p), "utf8");
async function u7Sources(): Promise<{ path: string; text: string }[]> {
  const paths = [
    ...MIGRATIONS,
    ...(await walk("tests/fixtures/unit7")),
    ...(await walk("packages/modules/agent-gateway-orchestration/src")),
    "apps/migration/src/unit7.ts",
    "db/verification/unit7-verification.sql",
    "db/schema/unit7-migration-checksums.json",
    // This scanner is excluded from its own scan: it necessarily contains the forbidden patterns as literals.
    ...(await walk("tests")).filter(
      (p) =>
        /unit7-[a-z0-9-]+\.spec\.ts$/.test(p) &&
        !p.endsWith("unit7-no-effect.spec.ts"),
    ),
  ];
  return Promise.all(
    paths.map(async (path) => ({ path, text: await read(path) })),
  );
}

describe("no provider, model, network, credential or real-data surface", () => {
  it("imports no network/process/provider/LLM SDK module and performs no fetch", async () => {
    for (const { path, text } of await u7Sources()) {
      if (!path.endsWith(".ts")) continue;
      const hit =
        text.match(
          /from\s+["'](node:)?(http|https|http2|net|tls|dns|dgram|child_process|worker_threads)["']/,
        )?.[0] ??
        text.match(
          /from\s+["'](@aws-sdk|axios|node-fetch|undici|stripe|twilio|@sendgrid|firebase-admin|@hubspot|openai|@anthropic-ai|@google\/generative-ai|langchain|cohere|ollama)[^"']*["']/,
        )?.[0] ??
        null;
      expect({ path, hit }).toEqual({ path, hit: null });
      expect({ path, fetch: /\bfetch\s*\(/.test(text) }).toEqual({
        path,
        fetch: false,
      });
    }
  });

  it("reads no environment secret; only the optional U7 catalog-export directory and run label", async () => {
    for (const { path, text } of await u7Sources()) {
      for (const m of text.matchAll(/process\.env\.([A-Z0-9_]+)/g))
        expect({ path, name: m[1] }).toEqual({
          path,
          name: expect.stringMatching(
            /^FREEBYRD_U7_(CATALOG_EXPORT_DIR|RUN_LABEL)$/,
          ),
        });
      expect({ path, bracket: /process\.env\[/.test(text) }).toEqual({
        path,
        bracket: false,
      });
    }
  });

  it("contains no URL, endpoint, credential material or email-like identity", async () => {
    for (const { path, text } of await u7Sources()) {
      const url =
        text.match(
          /\b(https?|wss?|ftp|amqp|redis|postgres(ql)?):\/\/[^\s'"`]+/,
        )?.[0] ?? null;
      expect({ path, url }).toEqual({ path, url: null });
      const secret =
        /BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16}|xox[baprs]-|ghp_[A-Za-z0-9]{20,}|sk_live_|sk-ant-|api[_-]?key\s*[:=]/i.test(
          text,
        );
      expect({ path, secret }).toEqual({ path, secret: false });
      const email =
        text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/)?.[0] ?? null;
      expect({ path, email }).toEqual({ path, email: null });
    }
  });
});

describe("M501-M503 least privilege (static)", () => {
  it("no DROP, dynamic SQL, PUBLIC grant, grant option, role DDL, BYPASSRLS, wildcard grant or ownership transfer", async () => {
    for (const file of MIGRATIONS) {
      const text = await read(file);
      expect(text).not.toMatch(
        /\bDROP\s+(TABLE|FUNCTION|SCHEMA|TYPE|ROLE|POLICY|INDEX|CONSTRAINT|COLUMN)\b/i,
      );
      expect(text).not.toMatch(/\bEXECUTE\s+(format\s*\(|'|\$\$|[a-z_]+\s*;)/i);
      expect(text).not.toMatch(/\bTO\s+PUBLIC\b/i);
      expect(text).not.toMatch(/WITH GRANT OPTION|WITH ADMIN/i);
      expect(text).not.toMatch(/\b(CREATE|ALTER|DROP)\s+ROLE\b/i);
      expect(text).not.toMatch(
        /\bBYPASSRLS\b|NO FORCE ROW LEVEL SECURITY|DISABLE ROW LEVEL SECURITY/i,
      );
      expect(text).not.toMatch(
        /CREATE OR REPLACE|OWNER TO|ALL TABLES IN SCHEMA|ALL FUNCTIONS IN SCHEMA/i,
      );
      expect(text).not.toMatch(/^\s*GRANT ALL\b/m);
      expect(text).not.toMatch(/GRANT[^;]*fb_read_model_export_definer/);
    }
  });

  it("every function is SECURITY DEFINER, #variable_conflict use_column, PUBLIC-revoked and created by the definer", async () => {
    let total = 0;
    for (const file of MIGRATIONS.slice(0, 2)) {
      const text = await read(file);
      const fns = [
        ...text.matchAll(/CREATE FUNCTION ([a-z_]+\.[a-z0-9_]+)\(/g),
      ].map((m) => m[1]!);
      total += fns.length;
      for (const fn of fns) {
        const body = text.slice(text.indexOf(`CREATE FUNCTION ${fn}(`));
        const header = body.slice(0, body.indexOf("AS $$"));
        expect({
          fn,
          definer:
            /LANGUAGE plpgsql SECURITY DEFINER\nSET search_path = pg_catalog, freebyrd_agent_gateway_orchestration, freebyrd_control, freebyrd_evidence_audit, (freebyrd_event_ingress_normalization, )?pg_temp\n/.test(
              header,
            ),
        }).toEqual({ fn, definer: true });
        expect({
          fn,
          v: body
            .slice(body.indexOf("AS $$"), body.indexOf("AS $$") + 40)
            .includes("#variable_conflict use_column"),
        }).toEqual({ fn, v: true });
        expect({
          fn,
          revoked: text.includes(`REVOKE ALL ON FUNCTION ${fn}(`),
        }).toEqual({ fn, revoked: true });
        const setRole = text.lastIndexOf(
          "SET ROLE ",
          text.indexOf(`CREATE FUNCTION ${fn}(`),
        );
        expect({ fn, role: text.slice(setRole, setRole + 34) }).toEqual({
          fn,
          role: "SET ROLE fb_agent_gateway_definer;",
        });
      }
    }
    expect(total).toBe(7);
  });

  it("no U3/U4/U6/U9 reference, no U5 relation access, and every predecessor grant is in M503 to the U7 definer", async () => {
    for (const file of MIGRATIONS) {
      const text = await read(file);
      expect(text).not.toMatch(
        /freebyrd_(configuration_authority|policy_action|platform_control|action_ledger_delivery|provider_adapters|read_model_export)\./,
      );
      expect(text).not.toMatch(
        /(FROM|JOIN|INTO|UPDATE)\s+freebyrd_event_ingress_normalization\.(?!(subscribe_canonical_delivery_v1|read_canonical_delivery_status_v1|replay_canonical_delivery_v1)\()/,
      );
      for (const g of text.matchAll(/GRANT [^;]+;/g)) {
        const predecessor =
          /ON (SCHEMA|TYPE|FUNCTION) (freebyrd_control|freebyrd_evidence_audit|freebyrd_event_ingress_normalization)\b/.test(
            g[0],
          );
        if (predecessor)
          expect({ file, g: g[0] }).toEqual({
            file: MIGRATIONS[2],
            g: expect.stringMatching(/TO fb_agent_gateway_definer;$/),
          });
      }
    }
    const m503 = await read(MIGRATIONS[2]!);
    expect(m503).not.toMatch(/freebyrd_provider_capability_health\./);
  });

  it("Unit 7 relation DML appears only in M501/M502, M503's own register row, or tests/fixtures/unit7", async () => {
    const dml = new RegExp(
      `(INSERT INTO|UPDATE|DELETE FROM)\\s+${U7}\\.([a-z0-9_]+)`,
      "g",
    );
    const files = [
      ...(await walk("apps")),
      ...(await walk("packages")),
      ...(await walk("db")),
      ...(await walk("tests")),
      ...(await walk("scripts")),
    ].filter((p) => /\.(ts|sql|mjs|js)$/.test(p));
    for (const path of files) {
      const text = await read(path);
      for (const m of text.matchAll(dml)) {
        const allowed =
          path === MIGRATIONS[0] ||
          path === MIGRATIONS[1] ||
          (path === MIGRATIONS[2] &&
            m[1] === "INSERT INTO" &&
            m[2] === "unit7_migration_metadata") ||
          path.startsWith(join("tests", "fixtures", "unit7"));
        expect({ path, dml: `${m[1]} ${m[2]}`, allowed }).toEqual({
          path,
          dml: `${m[1]} ${m[2]}`,
          allowed: true,
        });
      }
    }
  });

  it("the four lanes are closed: no fifth lane, UEA, Operations or wildcard code in any U7 source", async () => {
    for (const { path, text } of await u7Sources()) {
      if (path.includes("unit7-gateway-grants.spec.ts")) continue; // negative cases name rejected lanes deliberately
      expect({
        path,
        lane:
          text.match(
            /\b(UEA|OPERATIONS_LANE|SUBORDINATE_LANE|ANY_LANE)\b/,
          )?.[0] ?? null,
      }).toEqual({ path, lane: null });
    }
    for (const file of MIGRATIONS.slice(0, 2)) {
      const text = await read(file);
      for (const m of text.matchAll(/lane_code IN \(([^)]*)\)/g))
        expect(m[1]).toBe("'ONBOARDING','CSA','VGM','INBOUND_SHIFTFREE_SALES'");
      expect(text).not.toMatch(/'\*'|LIKE '%'/);
    }
  });
});
