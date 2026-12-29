import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { createU4LocalSimulator } from "../../apps/provider-action/src/unit4/local-simulator.js";
import { U4_NULL_ADAPTER } from "../../apps/provider-action/src/unit4/index.js";
import { unit4 as testkit } from "../../packages/testkit/src/index.js";

const root = resolve(process.cwd());
const sha256 = async (path: string) =>
  createHash("sha256")
    .update(await readFile(resolve(root, path)))
    .digest("hex");

/** Frozen Units 1-3 bytes at the accepted baseline f7121626 (work order §3, §4 "everything else is prohibited"). */
const FROZEN_BASELINE: ReadonlyArray<readonly [string, string]> = [
  [
    "apps/migration/src/main.ts",
    "f8bf0c50827e5169610b5cc342da1ac248f4076e4e267c5493c895f663037ac9",
  ],
  [
    "apps/migration/src/unit3.ts",
    "63209aa38219d32c0ecc262c2d92f323bd8742d180c2a480f33f1c38bb3eef9d",
  ],
  [
    "db/schema/unit2-migration-checksums.json",
    "ad8c2d150304449f8f75feba480cf952a204ccb0cf9cedadf711c0f17216885d",
  ],
  [
    "db/schema/unit3-migration-checksums.json",
    "70b78bec03c904776428bf41e8400adc0a8e19dc6b986e476e2e6304ea01ed80",
  ],
  [
    "db/schema/unit2-data-dictionary.md",
    "968a63b2b59ebc2c267b92ca97dfd49a3a0bb74f5bfc8c8900691e65abf78732",
  ],
  [
    "db/schema/unit3-data-dictionary.md",
    "bccfaa72e551d7b53b7dae7832545079e6c2aa43b28e1cf58da3886b71932b34",
  ],
  [
    "db/verification/unit2-verification.sql",
    "bf0802111ceab2764a5c3afcbfc68953b12f69c65c5b5771850088f8b63bc0e7",
  ],
  [
    "db/verification/unit3-verification.sql",
    "3874f14d567ccada05aaef6d7be26bdffff4b537ec12ac9e4b1044f89a12f82b",
  ],
  [
    "tests/fixtures/unit3/s2-role-bootstrap.sql",
    "4da0bbe796c1c4650c3bf6411f6088a290a98ed67d1944651bdc16430a7cbcfb",
  ],
  [
    "tests/integration/unit2-postgres-control-plane.spec.ts",
    "3bf159d84f8f42faf042c8fa4a0b2c90ea8eabb27cc1e4abf62d0960384aa930",
  ],
  [
    "tests/integration/unit3-migration-foundations.spec.ts",
    "f64215f2aa9381e894bc1a5b6c6e248e41d117b6827a44cd035500029c478511",
  ],
  [
    "tests/integration/unit3-runner-isolation.spec.ts",
    "a0310d9dff389ee07b8b1499e421423b488b1782d27126f3248b6552db6fb6ee",
  ],
  [
    "tests/integration/container-images.spec.ts",
    "6b2bbf97d8efb52cfa86e8f5ea66d8950d0e7740acd1f6806321641f5db09b29",
  ],
  [
    "tests/security/unit2-source-boundary.spec.ts",
    "10b2b8882eb533f5a1d1d4dc655e27340564477029f3ffbd114c18b5af1afab6",
  ],
  [
    "tests/contract/unit2-module-ownership.contract.spec.ts",
    "f499bf731d57e48ffde1594f9640c709a018540762249393b621ab377245429a",
  ],
  [
    "packages/modules/policy-action/src/index.ts",
    "fc4f1369f38ffc750d8cc298a265ed0e899ac252c7db60261491b7437df5b952",
  ],
  [
    "packages/modules/configuration-authority/src/index.ts",
    "3e24a9bade5b1a6db2d512ae594f3762833f3e57b0f6dffc9a5bbc68672b1467",
  ],
  [
    "scripts/validate-baseline-boundaries.mjs",
    "9e1060544a2c829709dae33d746fba912a575cd8cfe29ef712709db35d9f9f4e",
  ],
  [
    "package.json",
    "8497010dac84065bcc483aad2f17d2f8f515644e91b781c8aa0623af4ef17b35",
  ],
  [
    "pnpm-workspace.yaml",
    "9c5d60331f78fbcd1238de7469b970667e6cf73e10bfe979b04b42b75827787b",
  ],
  [
    "pnpm-lock.yaml",
    "2a8c3dd8fd2c96156d41ad0a35248c44365f6c3d5ff6b293a9e0e0bfbabe15c5",
  ],
  [
    "tsconfig.json",
    "5e3f83ffd8fe7b7f9903d74d3cab8255b982323f10012e29d377654efa2a4674",
  ],
  [
    "tsconfig.base.json",
    "99092e2bdad807b6bcc938d46320646c5be2eaf18ab033a68ec7257417ec6427",
  ],
  [
    "tsconfig.tests.json",
    "29e64dd9ea362ee75d6d71626951d840be7374d10967017dcc9016787242ba84",
  ],
  [
    "vitest.config.ts",
    "d3fb3c0e7ca03bb19bec550640faa761d20086106b81fe8c11dc500b8df6c60e",
  ],
  [
    "eslint.config.mjs",
    "20fa37cf0d0fdbfff369fb4d590840725c0ea3e797d49e1a36c8f825f02ae52d",
  ],
  [
    ".dependency-cruiser.cjs",
    "e66a0abe19c82659d2ed68d1fe606b11a0e72516bf7905f1c87769b6264663b4",
  ],
  [
    ".github/workflows/ci.yml",
    "b3ce1404dc50fb63938e196bf89396331c3c6edc0a6cb47d1a28395c3519837a",
  ],
  [
    "docker/compose.synthetic.yml",
    "220a27c957f61a2a5031c792d55d3894baefebed74e5de3ae1a42b0bb400590a",
  ],
];

async function listFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(resolve(root, dir), {
    withFileTypes: true,
  })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(path)));
    else out.push(path);
  }
  return out;
}

/** Unit 4 production/composition source (testkit no-network guard is excluded by design). */
async function unit4SourceFiles(): Promise<string[]> {
  return [
    ...(await listFiles("packages/modules/action-ledger-delivery/src/unit4")),
    ...(await listFiles(
      "packages/modules/verification-reconciliation/src/unit4",
    )),
    ...(await listFiles("apps/worker/src/unit4")),
    ...(await listFiles("apps/provider-action/src/unit4")),
    "apps/migration/src/unit4.ts",
    "apps/worker/src/main.ts",
    "apps/provider-action/src/main.ts",
  ];
}

async function unit4SqlFiles(): Promise<string[]> {
  return [
    ...(await listFiles("db/migrations/unit4")),
    ...(await listFiles("db/migrations/unit3-additive")),
  ];
}

describe("Unit 4 frozen predecessor bytes", () => {
  it("keeps every frozen Units 1-3 runner, manifest, dictionary, verifier, fixture, test, config and lockfile byte-identical", async () => {
    const drift: string[] = [];
    for (const [path, expected] of FROZEN_BASELINE)
      if ((await sha256(path)) !== expected) drift.push(path);
    expect(drift).toEqual([]);
  });
});

describe("Unit 4 no-network / no-provider / no-credential static boundary", () => {
  it("imports no network, socket, DNS, TLS, process, queue, provider SDK or secret reader in U4 source", async () => {
    const forbidden = [
      /from\s+["'](?:node:)?(?:http|https|http2|net|tls|dns|dgram|child_process|worker_threads|cluster)["']/,
      /require\(\s*["'](?:node:)?(?:http|https|http2|net|tls|dns|dgram|child_process)["']\s*\)/,
      /from\s+["'](?:undici|axios|node-fetch|got|bullmq|ioredis|redis|amqplib|kafkajs|@aws-sdk\/[^"']*|@supabase\/[^"']*|firebase-admin|auth0|hubspot[^"']*|rhombus[^"']*|stripe|twilio)["']/,
      /\bfetch\s*\(/,
      /\bprocess\.env\b/,
      /\bnew\s+WebSocket\b/,
      /\bXMLHttpRequest\b/,
    ];
    const violations: string[] = [];
    for (const file of await unit4SourceFiles()) {
      const text = await readFile(resolve(root, file), "utf8");
      for (const pattern of forbidden)
        if (pattern.test(text)) violations.push(`${file}: ${pattern}`);
    }
    expect(violations).toEqual([]);
  });

  it("contains no real-data, endpoint or credential material in U4 source or SQL", async () => {
    const patterns = [
      /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,
      /https?:\/\//i,
      /\b(?:\d{1,3}\.){3}\d{1,3}\b/,
      /\b(?:password|passwd|secret_key|api[_-]?key|bearer\s+[a-z0-9]|private[_-]?key|BEGIN [A-Z ]*PRIVATE KEY)\b/i,
      /\+?\d{1,2}[\s.-]?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/,
    ];
    const violations: string[] = [];
    for (const file of [
      ...(await unit4SourceFiles()),
      ...(await unit4SqlFiles()),
      "tests/fixtures/unit4/u4-role-bootstrap.sql",
    ]) {
      const text = await readFile(resolve(root, file), "utf8");
      for (const pattern of patterns)
        if (pattern.test(text)) violations.push(`${file}: ${pattern}`);
    }
    expect(violations).toEqual([]);
  });

  it("does not export the test-only simulator from any production entrypoint", async () => {
    for (const file of [
      "apps/provider-action/src/main.ts",
      "apps/provider-action/src/unit4/index.ts",
      "apps/worker/src/main.ts",
    ]) {
      const text = await readFile(resolve(root, file), "utf8");
      expect(text, file).not.toMatch(/local-simulator|createU4LocalSimulator/);
    }
    const providerMain = await readFile(
      resolve(root, "apps/provider-action/src/main.ts"),
      "utf8",
    );
    expect(providerMain).toContain("providerMutationUnavailable()");
  });
});

describe("Unit 4 SQL static boundary", () => {
  it("keeps all U4/M107 function bodies off table-backed scope helpers and direct predecessor reads", async () => {
    const violations: string[] = [];
    for (const file of await unit4SqlFiles()) {
      const text = await readFile(resolve(root, file), "utf8");
      const bodies = [...text.matchAll(/AS \$\$([\s\S]*?)\$\$;/g)].map(
        (match) => match[1],
      );
      for (const body of bodies) {
        if (
          /visible_location_for_context|assert_visible_location|assert_visible_principal/.test(
            body,
          )
        )
          violations.push(`${file}: table-backed scope helper`);
        if (
          file.includes("unit4/") &&
          /(?:FROM|JOIN|INTO|UPDATE)\s+freebyrd_(?:tenant_location|identity_scope|configuration_authority|platform_control|canonical_lifecycle)\./i.test(
            body,
          )
        )
          violations.push(`${file}: direct predecessor relation access`);
        if (
          file.includes("unit4/") &&
          /(?:FROM|JOIN|UPDATE|INTO)\s+freebyrd_action_ledger_delivery\.(?:normalized_consequence|action_reservation|canonical_event_outbox)\b/i.test(
            body,
          )
        )
          violations.push(`${file}: direct Unit 2 ledger relation access`);
        if (
          file.includes("unit4/") &&
          /(?:FROM|JOIN|UPDATE|INTO)\s+freebyrd_evidence_audit\.audit_/i.test(
            body,
          )
        )
          violations.push(`${file}: direct audit table access`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("contains no destructive DDL/DML, grant option, bypass, canonical publication or network extension", async () => {
    const violations: string[] = [];
    for (const file of await unit4SqlFiles()) {
      const text = (await readFile(resolve(root, file), "utf8")).toLowerCase();
      for (const pattern of [
        /\bdrop\s+(?:table|schema|function|type|role|database|policy)\b/,
        /\btruncate\b/,
        /\bdelete\s+from\b/,
        /on\s+delete\s+cascade/,
        /with\s+grant\s+option/,
        /\bbypassrls\b(?!.*nobypassrls)/,
        /\bsuperuser\b(?!.*nosuperuser)/,
        /\bcreate\s+extension\b/,
        /\b(?:dblink|postgres_fdw|http_get|pg_net|lo_import|copy\s+.*\s+from\s+program)\b/,
        /\bcreate\s+(?:or\s+replace\s+)?function\s+[a-z_.]*(?:publish|subscribe|subscription|replay_canonical|canonical_delivery)/,
        /\bdisable\s+row\s+level\s+security\b/,
        /\bno\s+force\s+row\s+level\s+security\b/,
      ])
        if (pattern.test(text)) violations.push(`${file}: ${pattern}`);
    }
    expect(violations).toEqual([]);
  });
});

describe("Unit 4 §6 static proofs", () => {
  it("never emits CANCELLED or EXPIRED from any U4 port body (item 10)", async () => {
    const text = await readFile(
      resolve(
        root,
        "db/migrations/unit4/202610010205_unit4_acl_ports_and_catalog_assertions.sql",
      ),
      "utf8",
    );
    const bodies = [...text.matchAll(/AS \$\$([\s\S]*?)\$\$;/g)].map(
      (match) => match[1],
    );
    expect(bodies.length).toBeGreaterThanOrEqual(7);
    for (const body of bodies)
      expect(body).not.toMatch(/'(?:CANCELLED|EXPIRED)'/);
  });

  it("carries no health/revocation fixture field in any runtime request type or composition (item 7)", async () => {
    const files = [
      "db/migrations/unit4/202610010201_unit4_action_intent_and_action_root.sql",
      "db/migrations/unit4/202610010205_unit4_acl_ports_and_catalog_assertions.sql",
      ...(await listFiles("apps/provider-action/src/unit4")),
      ...(await listFiles("apps/worker/src/unit4")),
      ...(await listFiles("packages/modules/action-ledger-delivery/src/unit4")),
    ];
    for (const file of files) {
      const text = await readFile(resolve(root, file), "utf8");
      expect(text, file).not.toMatch(
        /synthetic_health_digest|synthetic_revocation_hashes|syntheticHealthDigest|syntheticRevocationHashes/,
      );
    }
  });
});

describe("Unit 4 runtime no-effect proof", () => {
  it("runs every local simulator class and the NULL adapter with zero network/process attempts", () => {
    const guard = testkit.installNoNetworkGuard();
    try {
      for (const resultClass of [
        "SUBMISSION_SHAPE",
        "SIMULATED_ACCEPTANCE_SHAPE",
        "REJECTED",
        "TIMEOUT",
        "PARTIAL",
        "CONTRADICTORY",
      ] as const) {
        const fact = createU4LocalSimulator({
          resultClass,
          fixtureVersion: "fixture/1",
        }).invoke({
          actionDigest: testkit.syntheticReferenceHash("a"),
          claimDigest: testkit.syntheticReferenceHash("c"),
          referenceDigest: testkit.syntheticReferenceHash("r"),
        });
        expect(fact).toMatchObject({
          resultClass,
          origin: "LOCAL_SIMULATOR",
          claimCeiling: "SIMULATOR_TEST_ONLY",
          authoritativeness: "NON_AUTHORITATIVE",
        });
      }
      expect(
        U4_NULL_ADAPTER.invoke({
          actionDigest: "a".repeat(64),
          claimDigest: "b".repeat(64),
          referenceDigest: "c".repeat(64),
        }),
      ).toEqual({ status: "PROVIDER_BINDING_UNAVAILABLE" });
      expect(guard.attempts).toEqual([]);
    } finally {
      guard.restore();
    }
  });

  it("proves the guard itself blocks outbound primitives while installed", async () => {
    const guard = testkit.installNoNetworkGuard();
    try {
      const net = await import("node:net");
      expect(() => net.connect(1, "localhost")).toThrow(
        "FB_U4_NO_NETWORK_GUARD:node:net.connect",
      );
      await expect(fetch("about:blank")).rejects.toThrow(
        "FB_U4_NO_NETWORK_GUARD:fetch",
      );
      expect(guard.attempts).toEqual(["node:net.connect", "globalThis.fetch"]);
    } finally {
      guard.restore();
    }
  });
});

describe("Unit 4 changed-path containment", () => {
  it("keeps every U4 file inside the work-order paths plus the Founder-approved M107 path", async () => {
    const allowed = [
      /^db\/migrations\/unit4\/2026100102(?:01|02|03|04|05)_unit4_[a-z_]+\.sql$/,
      /^db\/migrations\/unit3-additive\/202610010107_unit3_u4_current_fact_read\.sql$/,
      /^db\/schema\/unit4-(?:migration-checksums\.json|data-dictionary\.md)$/,
      /^db\/verification\/unit4-verification\.sql$/,
      /^apps\/migration\/src\/unit4\.ts$/,
    ];
    const candidates = [
      ...(await listFiles("db/migrations/unit4")),
      ...(await listFiles("db/migrations/unit3-additive")),
      ...(await listFiles("db/schema")).filter((file) =>
        file.includes("unit4"),
      ),
      ...(await listFiles("db/verification")).filter((file) =>
        file.includes("unit4"),
      ),
    ].map((file) => relative(root, resolve(root, file)));
    expect(
      candidates.filter(
        (file) => !allowed.some((pattern) => pattern.test(file)),
      ),
    ).toEqual([]);
  });
});
