import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
const root = process.cwd();
const ignore = new Set(["node_modules", ".git", "dist"]);
const files = [];
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (ignore.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path);
    else files.push(path);
  }
}
await walk(root);
const textFiles = files.filter((path) =>
  /\.(?:ts|mts|cts|mjs|cjs|json|md|ya?ml|env)$/i.test(path),
);
const source = Object.fromEntries(
  await Promise.all(
    textFiles.map(async (path) => [
      relative(root, path),
      await readFile(path, "utf8"),
    ]),
  ),
);
const fail = [];
for (const dir of [
  "apps/api",
  "apps/worker",
  "apps/provider-action",
  "apps/migration",
  "packages/contracts",
  "packages/kernel",
  "packages/runtime-config",
  "packages/providers",
  "packages/observability",
  "packages/security",
  "packages/testkit",
  "db/migrations",
  "infrastructure",
  "tests",
]) {
  try {
    await readdir(join(root, dir));
  } catch {
    fail.push(`missing required scaffold root: ${dir}`);
  }
}
for (const path of Object.keys(source))
  if (/^\.env(?:$|\.)/.test(path) && path !== ".env.example")
    fail.push(`non-example environment file: ${path}`);
const providerSdkImport =
  /(?:from\s+["']|require\s*\(\s*["'])(?:@supabase\/|auth0|firebase-admin|@aws-sdk\/|rhombus|hubspot)/i;
for (const [path, content] of Object.entries(source))
  if (/\.(?:ts|mts|cts)$/i.test(path) && providerSdkImport.test(content))
    fail.push(
      `provider-specific SDK import prohibited in Baseline 1 source: ${path}`,
    );
for (const [path, content] of Object.entries(source))
  if (
    !path.startsWith("apps/provider-action/") &&
    /providerMutationUnavailable\(|ProviderMutationPort/.test(content) &&
    path.startsWith("apps/")
  )
    fail.push(`provider mutation surface outside provider-action: ${path}`);
if (
  !source["apps/provider-action/src/main.ts"]?.includes(
    "providerMutationUnavailable()",
  ) ||
  !source["packages/providers/src/index.ts"]?.includes(
    "BASELINE_1_PROVIDER_MUTATION_UNAVAILABLE",
  )
)
  fail.push("provider-action does not fail closed");
if (!source["packages/contracts/src/index.ts"]?.includes("IdentityProvider"))
  fail.push("provider-neutral identity port missing");
if (
  !source["tests/contract/identity-scope.contract.spec.ts"]?.includes(
    "does not consume provider roles",
  )
)
  fail.push("identity claim negative test missing");
if (!source["docker/compose.synthetic.yml"]?.includes("@sha256:"))
  fail.push("digest-pinned synthetic images missing");
if (fail.length) {
  console.error(fail.join("\n"));
  process.exit(1);
}
console.log(
  `BASELINE_SOURCE_BOUNDARY_SCAN_PASS files=${Object.keys(source).length}`,
);
