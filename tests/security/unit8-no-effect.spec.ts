import { describe, expect, it } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { unit8 as u8 } from "../../packages/modules/migration-readiness/src/index.js";

/** Static no-effect, least-privilege and source-boundary scans of every Unit 8 source path (work order §7.3). */
const U8 = "freebyrd_migration_readiness";
const MIGRATIONS = [
  "db/migrations/unit8/202610010601_unit8_source_inventory_mapping.sql",
  "db/migrations/unit8/202610010602_unit8_rehearsal_checkpoint_reconciliation.sql",
  "db/migrations/unit8/202610010603_unit8_ports_acl_catalog_assertions.sql",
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
async function u8Sources(): Promise<{ path: string; text: string }[]> {
  const paths = [
    ...MIGRATIONS,
    ...(await walk("tests/fixtures/unit8")),
    ...(await walk("packages/modules/migration-readiness")),
    "apps/migration/src/unit8.ts",
    "db/verification/unit8-verification.sql",
    "db/schema/unit8-migration-checksums.json",
    "db/schema/unit8-data-dictionary.md",
    // This scanner is excluded from its own scan: it necessarily contains the forbidden patterns as literals.
    ...(await walk("tests")).filter(
      (p) =>
        /unit8-[a-z0-9-]+\.spec\.ts$/.test(p) &&
        !p.endsWith("unit8-no-effect.spec.ts"),
    ),
  ];
  return Promise.all(
    paths.map(async (path) => ({ path, text: await read(path) })),
  );
}

describe("no provider, network, credential, real-data or effect surface", () => {
  it("imports no network/process/provider/LLM SDK module and performs no fetch", async () => {
    for (const { path, text } of await u8Sources()) {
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

  it("reads no environment secret; only the optional U8 catalog-export directory and run label", async () => {
    for (const { path, text } of await u8Sources()) {
      for (const m of text.matchAll(/process\.env\.([A-Z0-9_]+)/g))
        expect({ path, name: m[1] }).toEqual({
          path,
          name: expect.stringMatching(
            /^FREEBYRD_U8_(CATALOG_EXPORT_DIR|RUN_LABEL)$/,
          ),
        });
      expect({ path, bracket: /process\.env\[/.test(text) }).toEqual({
        path,
        bracket: false,
      });
    }
  });

  it("contains no URL, endpoint, credential material or email-like identity", async () => {
    for (const { path, text } of await u8Sources()) {
      const url =
        text.match(
          /\b(https?|wss?|ftp|amqp|redis|postgres(ql)?|s3|sftp|file):\/\/[^\s'"`]+/,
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

  it("no source locator, connection string, file path or real-source import field exists in any U8 composite or relation", async () => {
    const sql = (await Promise.all(MIGRATIONS.map(read))).join("\n");
    expect(sql).not.toMatch(
      /\b(source_locator|connection_string|endpoint|host_name|file_path|bucket|credential_ref|api_token|sample_value|raw_payload)\b/i,
    );
    for (const fields of Object.values(u8.U8_REQUEST_FIELDS))
      for (const [name] of fields)
        expect(name).not.toMatch(
          /locator|endpoint|credential|password|token|payload|sample_value/,
        );
  });
});

describe("M601-M603 least privilege (static)", () => {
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
        /CREATE OR REPLACE|OWNER TO|ALL TABLES IN SCHEMA|ALL FUNCTIONS IN SCHEMA|ALTER DEFAULT PRIVILEGES/i,
      );
      expect(text).not.toMatch(/^\s*GRANT ALL\b/m);
      expect(text).not.toMatch(/GRANT[^;]*fb_read_model_export_definer/);
      expect(text).not.toMatch(
        /CREATE (TRIGGER|RULE|VIEW|SEQUENCE|EXTENSION|SERVER|FOREIGN|PUBLICATION|SUBSCRIPTION)\b/i,
      );
      // M603's own fail-closed assertion names these mechanisms in its denial pattern; scan everything before it.
      const cut = text.indexOf(
        "-- §3.1/§3.3/§3.4/§5.3/§6.3 fail-closed Unit 8 catalog assertions.",
      );
      expect(cut < 0 ? text : text.slice(0, cut)).not.toMatch(
        /\b(dblink|postgres_fdw|pg_read_file|pg_read_binary_file|lo_import|lo_export|COPY\s+[a-z_.]+\s+(FROM|TO)|pg_notify|NOTIFY)\b/i,
      );
    }
  });

  it("every relation is ENABLE+FORCE RLS, PUBLIC-revoked, and every schema CREATE grant is revoked in the same migration", async () => {
    for (const file of MIGRATIONS) {
      const text = await read(file);
      for (const m of text.matchAll(
        /CREATE TABLE freebyrd_migration_readiness\.([a-z0-9_]+) \(/g,
      )) {
        expect(text).toContain(
          `ALTER TABLE freebyrd_migration_readiness.${m[1]} ENABLE ROW LEVEL SECURITY;`,
        );
        expect(text).toContain(
          `ALTER TABLE freebyrd_migration_readiness.${m[1]} FORCE ROW LEVEL SECURITY;`,
        );
        expect(text).toMatch(
          new RegExp(
            `REVOKE ALL ON TABLE[^;]*freebyrd_migration_readiness\\.${m[1]}[,\\s][^;]*FROM PUBLIC;`,
            "s",
          ),
        );
      }
      const granted = [
        ...text.matchAll(
          /GRANT CREATE ON SCHEMA freebyrd_migration_readiness TO ([^;]+);/g,
        ),
      ].flatMap((m) => m[1]!.split(",").map((r) => r.trim()));
      const revoked = [
        ...text.matchAll(
          /REVOKE CREATE ON SCHEMA freebyrd_migration_readiness FROM ([^;]+);/g,
        ),
      ].flatMap((m) => m[1]!.split(",").map((r) => r.trim()));
      expect({ file, granted: granted.sort() }).toEqual({
        file,
        granted: revoked.sort(),
      });
      expect(text).not.toMatch(
        /GRANT CREATE ON SCHEMA (?!freebyrd_migration_readiness)/,
      );
    }
  });

  it("predecessor grants are exactly the six readiness-definer entries, issued in M603 only", async () => {
    for (const file of MIGRATIONS) {
      const text = await read(file);
      for (const g of text.matchAll(/GRANT [^;]+;/g)) {
        const predecessor =
          /ON (SCHEMA|TYPE|FUNCTION|TABLE) (?!freebyrd_migration_readiness)freebyrd_[a-z_]+/.test(
            g[0],
          );
        if (predecessor)
          expect({ file, g: g[0] }).toEqual({
            file: MIGRATIONS[2],
            g: expect.stringMatching(
              /^GRANT (USAGE ON SCHEMA freebyrd_(control|evidence_audit)|EXECUTE ON FUNCTION freebyrd_(control|evidence_audit)\.)[^;]*TO fb_migration_readiness_definer;$/s,
            ),
          });
      }
    }
    const m603 = await read(MIGRATIONS[2]!);
    expect(m603).not.toMatch(/verify_audit_chain\(uuid\)[^;]*TO/);
  });

  it("Unit 8 relation DML appears only in the U8 migrations (own rows) and the fixture-only target-status seeding", async () => {
    const dml = new RegExp(
      `(INSERT INTO|UPDATE|DELETE FROM|TRUNCATE)\\s+${U8}\\.([a-z0-9_]+)`,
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
            ["unit8_migration_metadata", "rehearsal_target_registry"].includes(
              m[2]!,
            )) ||
          (path === join("tests", "fixtures", "unit8", "target.ts") &&
            m[1] === "INSERT INTO" &&
            m[2] === "synthetic_rehearsal_target_status") ||
          // The engine-free contract spec names these statements only as static search literals.
          path === join("tests", "contract", "unit8-port-contracts.spec.ts") ||
          (path.startsWith(join("tests", "integration", "unit8-")) &&
            m[1] !== "TRUNCATE");
        expect({ path, dml: `${m[1]} ${m[2]}`, allowed }).toEqual({
          path,
          dml: `${m[1]} ${m[2]}`,
          allowed: true,
        });
      }
    }
  });

  it("no U8 port writes the target status; the only writer of it is the disposable fixture", async () => {
    for (const file of MIGRATIONS)
      expect(await read(file)).not.toMatch(
        /(INSERT INTO|UPDATE|DELETE FROM)\s+freebyrd_migration_readiness\.synthetic_rehearsal_target_status/,
      );
  });
});

describe("no predecessor, Unit 7 or Unit 9 effect path", () => {
  it("no Unit 8 function calls a provider, U4 action, U5 delivery, U6 fact, U7 port or U9 export", async () => {
    const sql = (await Promise.all(MIGRATIONS.map(read))).join("\n");
    const bodies = [...sql.matchAll(/CREATE FUNCTION[\s\S]*?\n\$\$;/g)].map(
      (m) => m[0],
    );
    expect(bodies).toHaveLength(8);
    for (const body of bodies) {
      expect(body).not.toMatch(
        /freebyrd_(agent_gateway_orchestration|event_ingress_normalization|provider_capability_health|provider_adapters|action_ledger_delivery|policy_action|configuration_authority|read_model_export|verification_reconciliation|case_task_lifecycle|communication_notification|airoe_observability)\./,
      );
      expect(body).not.toMatch(
        /(subscribe|read|replay)_canonical_delivery_v1|submit_agent_intent_v1|request_agent_read_v1|record_action_intent|issue_action|dispatch_/,
      );
      const calls = [
        ...body.matchAll(/(freebyrd_[a-z_]+)\.([a-z0-9_]+)\(/g),
      ].map((m) => `${m[1]}.${m[2]}`);
      for (const c of calls)
        expect(c).toMatch(
          /^freebyrd_(migration_readiness\.[a-z0-9_]+|control\.(require_uuid_setting|optional_location_id|assert_scope_context)|evidence_audit\.append_audit_event)$/,
        );
    }
  });

  it("only the checkpoint port references the sealed reader, and no runtime/recovery role is granted it", async () => {
    const sql = (await Promise.all(MIGRATIONS.map(read))).join("\n");
    const bodies = [
      ...sql.matchAll(
        /CREATE FUNCTION freebyrd_migration_readiness\.([a-z0-9_]+)\([\s\S]*?\n\$\$;/g,
      ),
    ];
    for (const m of bodies) {
      const callsReader =
        /FROM freebyrd_migration_readiness\.read_synthetic_rehearsal_target_status_v1\(/.test(
          m[0],
        );
      expect({ fn: m[1], callsReader }).toEqual({
        fn: m[1],
        callsReader: m[1] === "advance_rehearsal_checkpoint_v1",
      });
    }
    expect(sql).not.toMatch(
      /read_synthetic_rehearsal_target_status_v1\([^;]*\) TO fb_migration_readiness_(runtime|recovery_authority)/s,
    );
  });

  it("no Unit 8 source changes or calls a Unit 7 route; the four routes stay UNAVAILABLE (F2 open)", async () => {
    for (const { path, text } of await u8Sources()) {
      expect({
        path,
        w: /(INSERT INTO|UPDATE|DELETE FROM)\s+freebyrd_agent_gateway_orchestration/.test(
          text,
        ),
      }).toEqual({ path, w: false });
      expect({
        path,
        a: /availability_state\s*=\s*'AVAILABLE'|SET availability_state/.test(
          text,
        ),
      }).toEqual({ path, a: false });
    }
  });

  it("READY is evidence only: no activation, cutover, deployment, deletion or retention-enforcement path or claim", async () => {
    const sql = (await Promise.all(MIGRATIONS.map(read))).join("\n");
    expect(sql).not.toMatch(
      /\b(ACTIVATED|ACTIVATION_PERMIT|CUTOVER_(STARTED|DONE|COMPLETE)|DEPLOYED|GO_LIVE|PURGE|RETENTION_DELETE)\b/,
    );
    expect(sql).not.toMatch(/'(ACTIVE|LIVE|PRODUCTION|PROD)'/);
    for (const states of Object.values(u8.U8_STATES))
      for (const s of states)
        expect(s).not.toMatch(/ACTIV|LIVE|PROD|DEPLOY|CUTOVER|DELETE/);
    const read8 = sql.slice(
      sql.indexOf(
        "CREATE FUNCTION freebyrd_migration_readiness.read_migration_readiness_v1(",
      ),
    );
    expect(read8.slice(0, read8.indexOf("\n$$;"))).toContain(
      "'U8_READINESS_EVIDENCE_ONLY'",
    );
  });
});
