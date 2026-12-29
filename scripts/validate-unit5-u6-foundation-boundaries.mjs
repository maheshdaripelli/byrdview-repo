// Unit 5 / U6-foundation source-boundary validator (work order §6, §6.1, §9, §10.2). Local, read-only, no network.
// Usage: node scripts/validate-unit5-u6-foundation-boundaries.mjs [baseCommit]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const base = process.argv[2] ?? "cb07288e026011facedb34db6e6cd56f0cd13249";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const sha256 = (path) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
const fail = [];

// 1. Changed-path set (committed since base, staged/unstaged, untracked) is wholly inside §6.
const changed = new Map();
for (const line of git("diff", "--name-status", "--no-renames", base)
  .split("\n")
  .filter(Boolean)) {
  const [status, path] = line.split("\t");
  changed.set(path, status);
}
for (const path of git("ls-files", "--others", "--exclude-standard")
  .split("\n")
  .filter(Boolean))
  changed.set(path, "A");

const allowed = [
  /^db\/migrations\/unit5\/20261001030[1-4]_unit5_[a-z_]+\.sql$/,
  /^db\/migrations\/unit6\/20261001040[12]_unit6_[a-z_]+\.sql$/,
  /^tests\/fixtures\/unit5\/u5_u6_role_bootstrap\.sql$/,
  /^docs\/source-control\/unit5-u6-role-bootstrap\.REVIEW_ONLY\.sql$/,
  /^db\/schema\/(unit5-migration-checksums\.json|unit5-data-dictionary\.md|unit6-foundation-migration-checksums\.json|unit6-foundation-data-dictionary\.md)$/,
  /^db\/verification\/unit5-u6-foundation-verification\.sql$/,
  /^apps\/migration\/src\/(unit5|unit6|main)\.ts$/,
  /^packages\/modules\/evidence-audit\/src\/(unit5\/.+|index\.ts)$/,
  /^packages\/modules\/event-ingress-normalization\/src\/(unit5\/.+|index\.ts)$/,
  /^packages\/modules\/provider-capability-health\/src\/(unit6\/.+|index\.ts)$/,
  /^packages\/modules\/provider-adapters\/src\/(unit6\/.+|index\.ts)$/,
  /^packages\/testkit\/src\/(unit5\/.+|unit6\/.+|index\.ts)$/,
  /^scripts\/validate-unit5-u6-foundation-boundaries\.mjs$/,
  /^tests\/(unit|contract|integration|security)\/unit5-[a-z0-9-]+\.spec\.ts$/,
  /^tests\/(unit|contract|integration|security)\/unit6-foundation-[a-z0-9-]+\.spec\.ts$/,
  /^tests\/fixtures\/(unit5|unit6)\/.+$/,
  /^docs\/(source-control|evidence)\/(unit5-|unit6-foundation-).+$/,
];
for (const [path, status] of changed) {
  if (!allowed.some((rule) => rule.test(path)))
    fail.push(`path outside §6 envelope: ${status} ${path}`);
  if (status === "D") fail.push(`deletion prohibited: ${path}`);
}

// 2. §6.1: at most the six listed existing entrypoints are modified, and only additively.
const entrypoints = new Set([
  "apps/migration/src/main.ts",
  "packages/modules/evidence-audit/src/index.ts",
  "packages/modules/event-ingress-normalization/src/index.ts",
  "packages/modules/provider-capability-health/src/index.ts",
  "packages/modules/provider-adapters/src/index.ts",
  "packages/testkit/src/index.ts",
]);
const modified = [...changed].filter(([, s]) => s === "M").map(([p]) => p);
for (const path of modified) {
  if (!entrypoints.has(path)) {
    fail.push(`existing file modified outside §6.1: ${path}`);
    continue;
  }
  const removed = git("diff", base, "--unified=0", "--", path)
    .split("\n")
    .filter((l) => l.startsWith("-") && !l.startsWith("---"));
  if (removed.length) fail.push(`entrypoint change is not additive: ${path}`);
}

// 3. Exact migration set and manifest hashes; frozen lockfile.
const list = (dir) =>
  readdirSync(dir)
    .filter((n) => n.endsWith(".sql"))
    .sort();
const u5 = list("db/migrations/unit5");
const u6 = list("db/migrations/unit6");
if (u5.length !== 4 || u6.length !== 2)
  fail.push(`migration count u5=${u5.length} u6=${u6.length}`);
const m5 = JSON.parse(
  readFileSync("db/schema/unit5-migration-checksums.json", "utf8"),
);
const m6 = JSON.parse(
  readFileSync("db/schema/unit6-foundation-migration-checksums.json", "utf8"),
);
for (const e of m5.migrations)
  if (sha256(join("db/migrations/unit5", e.name)) !== e.sha256)
    fail.push(`hash ${e.name}`);
for (const e of m6.migrations)
  if (sha256(join("db/migrations/unit6", e.name)) !== e.sha256)
    fail.push(`hash ${e.name}`);
if (sha256(m5.roleFixture.name) !== m5.roleFixture.sha256)
  fail.push("role fixture hash");
if (JSON.stringify(m5.migrations.map((e) => e.name)) !== JSON.stringify(u5))
  fail.push("unit5 manifest order");
if (JSON.stringify(m6.migrations.map((e) => e.name)) !== JSON.stringify(u6))
  fail.push("unit6 manifest order");
if (
  sha256("pnpm-lock.yaml") !==
  "2a8c3dd8fd2c96156d41ad0a35248c44365f6c3d5ff6b293a9e0e0bfbabe15c5"
)
  fail.push("lockfile changed");

// 4. No network/provider/secret/process surface and no deep cross-module import in tranche source.
const walk = (dir) =>
  readdirSync(dir).flatMap((n) =>
    statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)],
  );
const tranche = [
  ...walk("packages/modules/evidence-audit/src/unit5"),
  ...walk("packages/modules/event-ingress-normalization/src/unit5"),
  ...walk("packages/modules/provider-capability-health/src/unit6"),
  ...walk("packages/modules/provider-adapters/src/unit6"),
  ...walk("packages/testkit/src/unit5"),
  ...walk("packages/testkit/src/unit6"),
  "apps/migration/src/unit5.ts",
  "apps/migration/src/unit6.ts",
];
const banned =
  /from\s+["'](node:)?(http|https|http2|net|tls|dns|dgram|child_process|worker_threads)["']|from\s+["'](@aws-sdk|@supabase|firebase-admin|auth0|axios|node-fetch|undici|@hubspot)[^"']*["']|\bfetch\s*\(|process\.env|https?:\/\//;
for (const path of tranche) {
  const text = readFileSync(path, "utf8");
  if (banned.test(text))
    fail.push(`prohibited network/provider/env surface: ${path}`);
  if (path.startsWith("packages/modules/"))
    for (const m of text.matchAll(/from\s+["']([^"']+)["']/g))
      if (!/^(\.\/[a-z0-9-]+\.js|node:crypto)$/.test(m[1]))
        fail.push(`module import outside own unit: ${path} -> ${m[1]}`);
}

// 5. D2: U6 fact seeding/mutation only under tests/fixtures/unit6/**.
for (const path of [
  ...walk("tests"),
  ...walk("packages"),
  ...walk("apps"),
].filter(
  (p) =>
    p.endsWith(".ts") &&
    !p.includes("node_modules") &&
    !p.startsWith("tests/fixtures/unit6/"),
))
  if (
    /(INSERT INTO|UPDATE|DELETE FROM)\s+(\$\{(HE|AD)\}|freebyrd_provider_(capability_health|adapters))\./.test(
      readFileSync(path, "utf8"),
    )
  )
    fail.push(`U6 fixture seeding outside tests/fixtures/unit6: ${path}`);

if (fail.length) {
  console.error(
    `UNIT5_U6_FOUNDATION_BOUNDARY_FAIL\n${fail.map((f) => `- ${f}`).join("\n")}`,
  );
  process.exit(1);
}
console.log(
  `UNIT5_U6_FOUNDATION_BOUNDARY_PASS base=${base.slice(0, 12)} changed=${changed.size} entrypoints_modified=${modified.length}`,
);
