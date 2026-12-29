# Unit 4 G1–G3 Gate Record (pre-engine)

**Status:** G1 PASS · G2 PASS · G3 PASS (limited, Founder decision 2026-10-03 option b). **G4 not started.** The single-use finite G4 validation has **not** been invoked or consumed.
**Gate commit:** `f8f460a2f91edfb4b70ae740fd3ab745bb4197da` (tree `f04b2360999a65406115758df7bec3284eb84dc9`) on `claude/trusting-franklin-unl2o7`.
**Baseline:** `f7121626a469a2e3df2b594949dea9ba07b13475` (merged Units 1–3; see `docs/source-control/unit4-g0-readiness-record.md`).
**Governing inputs:** work order V2.0 APPROVED `ac855212…1dded`; Rev-5 package `ae655b7b…259f6`; Rev-5 controls on conflict.
**Claim ceiling:** implemented local/synthetic action-support framework only; `SIMULATOR_TEST_ONLY`.

## 1. Bound artifacts

| Artifact                                                                       | SHA-256                                                            |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `db/migrations/unit3-additive/202610010107_unit3_u4_current_fact_read.sql`     | `149954c6a07e0749aff5af1ec874985b9bab6f048d8d1ce1afbd99ef0de33eaa` |
| `db/migrations/unit4/202610010201_unit4_action_intent_and_action_root.sql`     | `4ea823a4490dc4b232060b2821d191104cabbc5fa589cd3858dd3efc8ee72958` |
| `db/migrations/unit4/202610010202_unit4_lifecycle_and_recheck.sql`             | `87cc67e02b73820556a2226aec66804a4ccb35c1f38d5b9316bb061ddbc38f16` |
| `db/migrations/unit4/202610010203_unit4_delivery_recovery.sql`                 | `902b59a0ba0a41f6872eeee911a8c5c9aa935c7486373c2e49864c8c86ec2e6f` |
| `db/migrations/unit4/202610010204_unit4_receipt_result_and_reconciliation.sql` | `9ca4fd63b9e401ae7465d5a1ade69fef9daf0399f2ff38f96cc541febac1dd54` |
| `db/migrations/unit4/202610010205_unit4_acl_ports_and_catalog_assertions.sql`  | `f43408e56dc00a46b7fdc93f2e5ce6a89993ac2b61dcf3525c4997bb8de37115` |
| `db/schema/unit4-migration-checksums.json`                                     | `d1ef8c1fdfb2e8efd87ee76c27f9a769e74b6b62a2313da5b6ca8ea1f50786aa` |
| `tests/fixtures/unit4/u4-role-bootstrap.sql`                                   | `204c5cda74a5598354875d416b9710090a195bf321074ed4682a42e3e25744ec` |
| `pnpm-lock.yaml` (frozen)                                                      | `2a8c3dd8fd2c96156d41ad0a35248c44365f6c3d5ff6b293a9e0e0bfbabe15c5` |

## 2. G1 — containment

| Check                                                                                                                          | Result                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Changed-path manifest vs baseline (`git diff --name-status f7121626 f8f460a2`, SHA-256 `41420950…e115`)                        | 35 paths: 30 added, 5 modified, 0 deleted                                                                                                                                                                                                                   |
| Every path inside work-order §4 envelope + Founder-approved M107 path + `docs/source-control/unit4-*`                          | PASS (0 disallowed)                                                                                                                                                                                                                                         |
| Modified files                                                                                                                 | exactly the five permitted entrypoints: `apps/provider-action/src/main.ts`, `apps/worker/src/main.ts`, `packages/modules/action-ledger-delivery/src/index.ts`, `packages/modules/verification-reconciliation/src/index.ts`, `packages/testkit/src/index.ts` |
| Frozen Unit 1–3 bytes (29 files incl. runners, manifests, dictionaries, verifiers, fixtures, tests, root config, CI, lockfile) | unchanged; enforced by `tests/security/unit4-no-effect-boundary.spec.ts`                                                                                                                                                                                    |
| Generated-file determinism                                                                                                     | U4 checksum manifest regenerates byte-identically; two clean `tsc -b` builds produce identical output (digest `144ff033442b4585…`)                                                                                                                          |
| Deep cross-package imports / external queue / simulator export escape                                                          | none (dependency-cruiser, source scan, security suite)                                                                                                                                                                                                      |
| Source-to-requirement traceability                                                                                             | `docs/source-control/unit4-traceability.md`                                                                                                                                                                                                                 |

## 3. G2 — static quality (no engine present)

Toolchain: Node `v24.21.0`, pnpm `10.34.6`. Engine absence verified before the run (`dockerd`/`containerd`/`postgres` not running).

| Step                                       | Exit | Log SHA-256                                                        |
| ------------------------------------------ | ---: | ------------------------------------------------------------------ |
| `pnpm install --frozen-lockfile --offline` |    0 | `8e80c780808b67009791f86ac7601bcf06d848b4e1064fe9e939169b7b6b61e7` |
| `pnpm format-check`                        |    0 | `afa2ff2df7888ea7bfce6f62d36d0f4786a70ead7aea504e292d0fb98bcb5375` |
| `pnpm lint`                                |    0 | `e2faa2cd08e7774a96981acb95664da7f27d163e9e7611aa4e74477901a5e936` |
| `pnpm typecheck`                           |    0 | `a31da14169b739ca9e2b27842246829ef6121c4b017ce3868715c02f524b83a3` |
| `pnpm check:boundaries`                    |    0 | `08770c565dc623e5acff6e885144ec83390e9bbb462e58f63e1d6af553530dba` |
| `pnpm test:source-boundaries`              |    0 | `05eadf9f73ec4fa6828a26929372e89f6cf0490372b397517e528bd27aa6ceda` |
| `pnpm test:unit` (16/16)                   |    0 | `cc095fe2d0d25185c69ddae655029628a67e6c36fbb49c5699f8268503174351` |
| `pnpm test:contract` (10/10)               |    0 | `4ffac9f1446f9054ca49b79ebe779a4cf483f8f3c1df1c0b2e9d215acbb561e9` |
| `pnpm test:security` (11/11)               |    0 | `2881012afa3e8de7e8dc617a9f753051e44f4a0a4cffcd6ded606ead6fe6f1b7` |
| U4 test discovery (`vitest list`)          |    0 | `a1a6140648f99bb12d648b5ba64fe78516b3d3e2a58a107b0f5018ade667db99` |

U4 test counts: unit 11, contract 5, security 9, integration 42 (controlled-execution 27, acl-rls-scope 8, migration-catalog 7) = **67**. The 42 integration tests are reserved for G4. Full logs are held in the controlled session evidence store; only hashes are recorded here.

## 4. G3 — limited offline assurance (Founder decision option b)

Scan script SHA-256 `85f3db654eac206c91de5bce312c3a098f83ccb7e058da6b4cf63a3aeef1c87c`; result SHA-256 `1320077fa9136ed98889e688d3bd8860649085b899970ba1a61fdd29c2d7832b`. Local data only; no download, refresh or network access.

### 4.1 What was tested

| Check                                             | Method                                                                                                                                                                               | Result                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frozen lockfile                                   | SHA-256 vs work order §3                                                                                                                                                             | MATCH                                                                                                                                                                                                                                                                                             |
| Package manifests                                 | every `package.json` vs baseline bytes                                                                                                                                               | 0 changed; no dependency added or removed                                                                                                                                                                                                                                                         |
| Parsed lock / install                             | `pnpm install --frozen-lockfile --offline`                                                                                                                                           | exit 0                                                                                                                                                                                                                                                                                            |
| Import inventory                                  | every import in the 35 changed files mapped to node builtin / workspace / `docs/evidence/baseline-1/local-sbom-license-inventory.json`                                               | 0 non-inventoried packages. Packages used: `pg` 8.23.0 MIT, `node-pg-migrate` 9.0.0 MIT, `vitest` 4.1.11 MIT, `@testcontainers/postgresql` MIT (tests only); builtins `node:crypto`, `node:fs/promises`, `node:path`, `node:url`, `node:module`, `node:os`, `node:net` (security test guard only) |
| Secret scan                                       | regex: AWS key, private key, JWT, GitHub/Slack token, credential assignment, credentialed connection string — all changed files                                                      | 0 hits                                                                                                                                                                                                                                                                                            |
| Real-data scan                                    | regex: email, URL, IPv4, phone, SSN, card number — all changed files                                                                                                                 | 3 hits, all dispositioned below                                                                                                                                                                                                                                                                   |
| No-network/provider/credential (production paths) | regex: node network/process modules, `fetch(`, `process.env`, queue/provider SDKs, SQL network extensions — all non-test changed files                                               | 0 hits                                                                                                                                                                                                                                                                                            |
| No-network runtime proof                          | `installNoNetworkGuard()` around every simulator class and the NULL adapter                                                                                                          | 0 attempts (security suite)                                                                                                                                                                                                                                                                       |
| SQL static boundary                               | function bodies: no table-backed scope helper, no direct predecessor/Unit 2 ledger/audit table access; no destructive DDL/DML, grant option, bypass, extension, publication function | PASS (security suite)                                                                                                                                                                                                                                                                             |
| Static analysis substitute                        | `typescript-eslint` recommended + `no-explicit-any`, TypeScript `strict`, dependency-cruiser                                                                                         | PASS                                                                                                                                                                                                                                                                                              |

Real-data hit dispositions: (1–2) `00000000-0000-0000-0000-000000000000` matched the card-number pattern; it is the frozen Unit 3 scope-key sentinel, not data. (3) `refund customer@example.com` in `tests/integration/unit4-controlled-execution.spec.ts` is a deliberate synthetic negative input using the IANA-reserved `example.com` domain to prove `FB_U4_INTENT_KEY_INVALID`.

### 4.2 What was NOT tested (explicit limitation for Assurance)

- **Vulnerability advisories:** NOT TESTED. No local advisory database exists and none was downloaded.
- **SAST:** no dedicated SAST engine (semgrep or equivalent) is installed; only the substitutes in §4.1 ran.
- **Dedicated secret scanner:** gitleaks/trufflehog not installed; regex scan only (no entropy analysis, no git-history scan).
- **SBOM regeneration:** not performed; the existing Baseline-1 inventory was reused.
- **Pre-existing inventory gap (not introduced by Unit 4):** the Baseline-1 inventory records `@testcontainers/postgresql` and `testcontainers` as `10.28.0`, while the frozen lockfile resolves `12.2.0`. Unit 4 adds no package; the gap predates this unit and is reported, not corrected (Baseline-1 evidence is outside the Unit 4 envelope).
- This decision does not weaken any Unit 4 security requirement; it limits only the supply-chain evidence.

### 4.3 G3 scan script (verbatim; run from the repository root at the gate commit)

```js
// Unit 4 G3 limited offline assurance scan (Founder decision 2026-10-03, option b). Local data only; no network.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { builtinModules } from "node:module";
const BASE = "f7121626a469a2e3df2b594949dea9ba07b13475";
const git = (...a) => execFileSync("git", a, { encoding: "utf8" });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const changed = git("diff", "--name-only", BASE, "HEAD").trim().split("\n");
const out = {
  base: BASE,
  head: git("rev-parse", "HEAD").trim(),
  changedFiles: changed.length,
};
// 1. Frozen dependency state
out.lockfileSha256 = sha(readFileSync("pnpm-lock.yaml"));
out.lockfileFrozen =
  out.lockfileSha256 ===
  "2a8c3dd8fd2c96156d41ad0a35248c44365f6c3d5ff6b293a9e0e0bfbabe15c5";
const manifests = git("ls-files", "package.json", "**/package.json")
  .trim()
  .split("\n");
out.packageManifestsChanged = manifests.filter(
  (p) => sha(readFileSync(p)) !== sha(git("show", `${BASE}:${p}`)),
);
// 2. Import inventory against the existing local SBOM/license inventory
const inv = JSON.parse(
  readFileSync(
    "docs/evidence/baseline-1/local-sbom-license-inventory.json",
    "utf8",
  ),
);
const byName = new Map(inv.packages.map((p) => [p.name, p]));
const builtins = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));
const imports = new Map();
for (const f of changed.filter((p) => p.endsWith(".ts"))) {
  const text = readFileSync(f, "utf8");
  for (const m of text.matchAll(
    /(?:from\s+|import\s*\(\s*|require\(\s*)["']([^"']+)["']/g,
  )) {
    const spec = m[1];
    if (spec.startsWith(".")) continue;
    const pkg = builtins.has(spec)
      ? spec
      : spec.startsWith("@")
        ? spec.split("/").slice(0, 2).join("/")
        : spec.split("/")[0];
    if (!imports.has(pkg)) imports.set(pkg, new Set());
    imports.get(pkg).add(f);
  }
}
out.imports = [...imports].map(([pkg, files]) => ({
  pkg,
  kind: builtins.has(pkg)
    ? "node-builtin"
    : byName.has(pkg)
      ? "inventoried"
      : pkg.startsWith("@freebyrd/")
        ? "workspace"
        : "NOT_INVENTORIED",
  version: byName.get(pkg)?.version ?? null,
  license: byName.get(pkg)?.license ?? null,
  files: [...files].sort(),
}));
out.notInventoried = out.imports
  .filter((i) => i.kind === "NOT_INVENTORIED")
  .map((i) => i.pkg);
// 3-5. Pattern scans over every changed file
const scan = (patterns, files) => {
  const hits = [];
  for (const f of files)
    readFileSync(f, "utf8")
      .split("\n")
      .forEach((line, i) => {
        for (const [name, re] of patterns)
          if (re.test(line))
            hits.push({
              file: f,
              line: i + 1,
              rule: name,
              text: line.trim().slice(0, 120),
            });
      });
  return hits;
};
out.secretHits = scan(
  [
    ["aws-access-key", /AKIA[0-9A-Z]{16}/],
    ["private-key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
    ["jwt", /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./],
    ["github-token", /gh[pousr]_[A-Za-z0-9]{30,}/],
    ["slack-token", /xox[baprs]-[A-Za-z0-9-]{10,}/],
    [
      "generic-assignment",
      /(?:password|passwd|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*["'][^"']{6,}["']/i,
    ],
    ["connection-string-credential", /[a-z]+:\/\/[^\s:@/]+:[^\s@/]+@/i],
  ],
  changed,
);
out.realDataHits = scan(
  [
    ["email", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
    ["url", /https?:\/\//i],
    ["ipv4", /\b(?:\d{1,3}\.){3}\d{1,3}\b/],
    ["phone", /\+?\d{1,2}[\s.-]?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/],
    ["ssn", /\b\d{3}-\d{2}-\d{4}\b/],
    ["card-number", /\b(?:\d[ -]?){13,16}\b/],
  ],
  changed,
);
const prod = changed.filter(
  (p) =>
    !p.startsWith("tests/") &&
    !p.startsWith("docs/") &&
    !p.startsWith("packages/testkit/"),
);
out.networkProviderHitsProduction = scan(
  [
    [
      "node-network-module",
      /["'](?:node:)?(?:http|https|http2|net|tls|dns|dgram|child_process)["']/,
    ],
    ["fetch", /\bfetch\s*\(/],
    ["process-env", /process\.env/],
    [
      "queue-or-sdk",
      /["'](?:bullmq|ioredis|redis|axios|undici|node-fetch|@aws-sdk\/[^"']*|@supabase\/[^"']*|firebase-admin|stripe|twilio|hubspot[^"']*)["']/,
    ],
    [
      "sql-network-extension",
      /\b(?:dblink|postgres_fdw|pg_net|http_get|COPY\s+.*FROM\s+PROGRAM)\b/i,
    ],
  ],
  prod,
);
console.log(JSON.stringify(out, null, 2));
```

## 5. Non-evidence development runs (Founder decision 2026-10-03, option a) and failure history

Throwaway local PostgreSQL 17.11 runs (pinned image already cached; synthetic data only; no provider, credential or external effect) were used to validate syntax, migrations, function compilation, schema references and test mechanics. They do not satisfy or consume G4. Defects found and fixed during development:

| #   | Defect                                                                                                                          | Fix                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | `action_state_transition_allowed` CHECK passed on NULL for non-`RESERVED` targets when `from_state` was NULL                    | wrapped the row-IN test in `COALESCE(…, false)`                                          |
| 2   | M205 catalog assertion counted the table owner's implicit grantable privileges as grant options                                 | excluded the owner `fb_migration`                                                        |
| 3   | Parameter validation used `NOT (…) IS NOT TRUE`, which PostgreSQL parses as `NOT ((…) IS NOT TRUE)`, rejecting valid parameters | removed the stray `NOT`                                                                  |
| 4   | `claim_local_dispatch_v1` used `FOR UPDATE OF` the inbox row, which requires UPDATE on the inbox                                | lock the action-state row instead (definer already holds UPDATE there); no grant widened |
| 5   | TS catalog verifier counted the definer's own implicit EXECUTE on functions it owns as grant options                            | excluded owner self-grants (`grantor <> definer`)                                        |
| 6   | Test-side expectation, argument-shape and ACL-probe errors (no product change)                                                  | tests corrected; final suite 113/113 in the last full dev run                            |

All Unit 4 migrations were edited only before any evidentiary run; the manifest is regenerated from final bytes.

## 6. Design interpretations requiring Architecture/Assurance confirmation

1. **Sealed profile digests (Rev-5 §4.5.2):** source of "required local capability/recheck profile digests" is unnamed; fixed as SHA-256 of literal profile strings (see data dictionary). Other profiles are `CAPABILITY_PROFILE_UNSUPPORTED`.
2. **M107 assignment:** eligibility requires a supplied, currently effective synthetic assignment checked with authority code `OWNER_EFFECTIVE_STATE` (the code M105 uses); absent assignment is `BLOCKED/ASSIGNMENT_REQUIRED`.
3. **Acceptance-time current fact:** besides the execution-time recheck, `accept_authorized_action_intent_v1` also requires a fresh M107 `LOCAL_SYNTHETIC_ELIGIBLE` fact (stricter; satisfies the work order's "stale … deny without write").
4. **Causal lane:** tenant + location + normalized-consequence key; two closed synthetic action codes share a lane so ordering is exercised. UNKNOWN/PENDING heads keep the lane closed.
5. **Replay provenance:** an identical replay writes one `action_replay_reference` row and **no** additional audit/reservation/outbox (the matrix requires one surviving audit).
6. **UNKNOWN_HOLD:** pre-attempt hold releases the claim (`HELD`) without state change; a later claim must recheck under a new generation.
7. **Restrictive harness inputs:** synthetic health digest and revocation hashes are harness-controlled fixture inputs that can only block.
8. **Privileges narrower than Rev-5 permits:** the inbox is insert-only for the definer (Rev-5 allows UPDATE); claim locking uses the state row.
9. **Scope-spine FKs:** declared from `controlled_action` (tenant, location, principal) and `action_consumer_checkpoint` (tenant) per Rev-5 §4.3, which controls over work order §5.1's broader "no physical FK" wording.
10. **Unreachable vocabulary:** `CANCELLED` and `EXPIRED` exist in the fixed catalog but no V1 port produces them.

## 7. G4 readiness (not started)

The exact work-order command has been confirmed syntactically on a dev (non-evidence) run. G4 still requires a fresh disposable database, bound run ID, egress-disabled container networking, the cached pinned images (`postgres@sha256:639ab7ce…`, `redis@sha256:976ab0f0…`, `testcontainers/ryuk:0.14.0`) with no pull, `FREEBYRD_U4_CATALOG_EXPORT_DIR` set for pre/post exports, direct exit capture, a 30-minute deadline and explicit post-destroy engine/process/socket/volume proof.
