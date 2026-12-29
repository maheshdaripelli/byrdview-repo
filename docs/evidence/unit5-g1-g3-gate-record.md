# Unit 5 / U6 Foundation G1–G3 Gate Record (pre-engine)

**Status:** G1 PASS · G2 PASS · G3 PASS (limited offline scan; Unit 4 option (b) limitations carried forward). **G4 not started.** The single-use finite G4 validation has **not** been invoked or consumed.
**Gate commit:** `fab9b9b4b1b0de9aaf17e5e16f4d54a8a44c91a9` (tree `d0d51a1b95cc7e91975fb32e6329272eae3fc2ad`) on `claude/unit5-u6-foundation` (save-only branch, U5-D2).
**Baseline:** `cb07288e026011facedb34db6e6cd56f0cd13249` (accepted Unit 4 merge; see `docs/evidence/unit5-g0-source-readiness-record.md`).
**Governing inputs:** Work Order V1.0 (`788f0283…cbab`, 35,218 bytes); D1–D6 Binding Annex; N2 Provider-Connection Lifecycle-Fact Binding Annex; N2 B1/B2 Assurance confirmation; D1–D6 bounded architecture ruling and Assurance dispositions (dependency bundle). The superseded v1 work order was not used.
**Claim ceiling:** `LOCAL_SYNTHETIC` only. `FUTURE_ADAPTER` / `FUTURE_REAL` are modeled, non-executable states.

## 1. Bound artifacts

| Artifact                                                                      | SHA-256                                                            |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `db/migrations/unit5/202610010301_unit5_ingress_evidence_foundation.sql`      | `bb5146adc3b869faac91bab80d7dddb053a39edd8ad56607de9af5bcbcde2182` |
| `db/migrations/unit6/202610010401_unit6_connection_capability_credential.sql` | `a7fa9139246f4d44e26d021bc77cc3fa2adbd7b5158122dfd53c1e1183246b9e` |
| `db/migrations/unit6/202610010402_unit6_crosswalk_ingress_cursor.sql`         | `6d96b064c799a91ca888928726fa52a01fe54b815ba22036d039d18f3f4b1232` |
| `db/migrations/unit5/202610010302_unit5_scope_dedup_and_quarantine.sql`       | `8f986533a61b6ff749e81a2b6c0ba7cec787e30c6ae77258c31cd469203f7670` |
| `db/migrations/unit5/202610010303_unit5_canonical_event_ports.sql`            | `fb9f89e229b3de38bb362b163fc2610fb25437977d94fb86fa544bd6577ea567` |
| `db/migrations/unit5/202610010304_unit5_acl_rls_catalog_assertions.sql`       | `c7fe6873a758ccf7f1c2974f2e8534a5e1b3f648a98e1c21eb63224b4c6cc25f` |
| `tests/fixtures/unit5/u5_u6_role_bootstrap.sql` (role fixture)                | `6511708542e6801e821cd709fc7c7bc555747997054fdd1ab70ac540025a7f03` |
| `db/schema/unit5-migration-checksums.json`                                    | `7b396cda502e7f7df4f6739405114b8a28406bc4cd5f13637e68b424953a0881` |
| `db/schema/unit6-foundation-migration-checksums.json`                         | `bee48d33d3f99833634158dd5a0f0f7110e953545e091f7ce90551dd3922040e` |
| `db/verification/unit5-u6-foundation-verification.sql`                        | `cbf9bd912cf9943ae99f282a8b6102e63b6fa91b026db2a92df6ec45c48ea0fb` |
| `scripts/validate-unit5-u6-foundation-boundaries.mjs`                         | `94db44280d9c941da8a0ac6291bd3d0e974c857600347acb4c186e939fb142db` |
| `pnpm-lock.yaml` (frozen, unchanged)                                          | `2a8c3dd8fd2c96156d41ad0a35248c44365f6c3d5ff6b293a9e0e0bfbabe15c5` |

Executable order (recorded in `db/schema/unit5-migration-checksums.json` `executableOrder` and enforced by `apps/migration/src/unit5.ts`): M301 → M401 → M402 → M302 → M303 → M304.

## 2. G1 — containment and determinism

| Check                                                                                                                                                                                                                                          | Result                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Changed-path set vs baseline (`git diff --name-status --no-renames cb07288e`, log SHA-256 `8014347d91134969782acab8151f09c44aec07dde4e545c11cece3850f221c3c`)                                                                                  | 50 paths: 45 added, 5 modified, 0 deleted                                                                                                                                                                                                                     |
| Every path inside work order §6 envelope                                                                                                                                                                                                       | PASS (`node scripts/validate-unit5-u6-foundation-boundaries.mjs` → `UNIT5_U6_FOUNDATION_BOUNDARY_PASS`, log `d047996a8a8bfdecc920ff95d209bfb9d8b78c92f0434d94ca94bc0519fab70b`)                                                                               |
| §6.1 entrypoints                                                                                                                                                                                                                               | 5 of the 6 permitted files modified, all additive-only (no removed line): the four module `index.ts` files and `packages/testkit/src/index.ts`. `apps/migration/src/main.ts` is **not** modified (registration is optional; the U5 runner is self-contained). |
| Unit 1–4 frozen bytes (U2 migrations, `unit3/`, `unit3-additive/`, `unit4/`, U2–U4 schema artifacts, runners `main.ts`/`unit3.ts`/`unit4.ts`, U3/U4 fixtures, root `package.json`, lockfile, dependency-cruiser, tsconfigs, vitest config, CI) | 0 diff lines                                                                                                                                                                                                                                                  |
| Generated-output determinism                                                                                                                                                                                                                   | Both checksum manifests regenerated twice: byte-identical to each other and to the committed files (`6f9c8ce08d6285770e1e09dbdaa79eb3ad5f2b5ee46c40c286d056bca5ca45ff` both runs)                                                                             |
| Deep import / provider / network / credential / env-secret / raw-evidence return / U4 write / U3 table read / cross-module table access                                                                                                        | none (boundary validator §4–5, `tests/security/unit5-u6-foundation-no-effect.spec.ts`, M304 and runner catalog assertions)                                                                                                                                    |
| Traceability                                                                                                                                                                                                                                   | `docs/source-control/unit5-traceability.md`                                                                                                                                                                                                                   |

## 3. G2 — static quality and local test discovery (no engine present)

Toolchain: Node `v24.21.0`, pnpm `10.34.6`, Vitest `4.1.11`. Engine absence verified before and after the run (`dockerd`/`containerd`/`postgres` not running; no DB listener).

| Step                                                       | Exit | Log SHA-256                                                        |
| ---------------------------------------------------------- | ---: | ------------------------------------------------------------------ |
| `pnpm format-check`                                        |    0 | `afa2ff2df7888ea7bfce6f62d36d0f4786a70ead7aea504e292d0fb98bcb5375` |
| `pnpm lint` (`--max-warnings=0`)                           |    0 | `e2faa2cd08e7774a96981acb95664da7f27d163e9e7611aa4e74477901a5e936` |
| `pnpm typecheck`                                           |    0 | `a31da14169b739ca9e2b27842246829ef6121c4b017ce3868715c02f524b83a3` |
| `pnpm check:boundaries`                                    |    0 | `a37379ec8ee11711d370ba7c3f37af1fe0e00e9f191528d38487e8ee89c17009` |
| `pnpm test:source-boundaries`                              |    0 | `e8847be13daf3cd5bbacd2c6045348ca00ca4628814ffef0fd57bf45b86bfb76` |
| `pnpm test:unit` — 5 files, 25 tests                       |    0 | `43da3e0773209339d9a225d16f3dcd9e1dd14e2b21c3a44ba0d5319f80c0c552` |
| `pnpm test:contract` — 4 files, 21 tests                   |    0 | `d3705195d15301721c987c8be34e8c8562c9e501bba22c9a52408671af928391` |
| `pnpm test:security` — 4 files, 23 tests                   |    0 | `b8ce901406157ba977b397df44357badfffadfa72a290f3bcd9668c5cd1612e6` |
| `node scripts/validate-unit5-u6-foundation-boundaries.mjs` |    0 | `d047996a8a8bfdecc920ff95d209bfb9d8b78c92f0434d94ca94bc0519fab70b` |

No skipped, `todo`, or undiscovered test; no warning.

## 4. G3 — limited offline assurance scan

**Limitation (carried forward from Unit 4 option (b), not superseded):** this scan is local/offline only. It does **not** include an advisory-database refresh, a dedicated SAST or secret-scanning engine, SBOM regeneration, or resolution of the recorded Baseline-1 `testcontainers` inventory discrepancy.

| Check                                 | Result (log `g3-scan.txt`, SHA-256 `0f7e329e1639c315d6c3aaf876693af4f62f55beae2139f8575e0d35dc38a1dd`)                                                                                                                                                                                               |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frozen lockfile                       | `2a8c3dd8…15c5` unchanged                                                                                                                                                                                                                                                                            |
| Direct dependency inventory           | `package.json` / workspace `package.json` diff vs baseline: 0 lines; 46 direct devDependencies unchanged                                                                                                                                                                                             |
| Import inventory (tranche TS/MJS)     | `node:crypto`, `node:fs`, `node:fs/promises`, `node:path`, `node:url`, `pg`, `node-pg-migrate`, `@testcontainers/postgresql` (test harness only), relative project modules; `node:child_process` only in the boundary validator (invokes `git`)                                                      |
| Network / provider SDK / webhook scan | none in product or fixture paths                                                                                                                                                                                                                                                                     |
| URL / endpoint scan                   | none                                                                                                                                                                                                                                                                                                 |
| Credential / secret scan              | none (one match is the literal leak-detection sentinel `"Bearer "` in `packages/testkit/src/unit5/index.ts`, used by tests to assert it never appears in outputs)                                                                                                                                    |
| Environment reads                     | only `FREEBYRD_U5_CATALOG_EXPORT_DIR` (optional metadata-only catalog export directory for G4)                                                                                                                                                                                                       |
| Real-data scan (email/phone)          | none                                                                                                                                                                                                                                                                                                 |
| Claim ceiling                         | all four modules declare `CLAIM_CEILING = "LOCAL_SYNTHETIC"`; `FUTURE_ADAPTER` capture and raw-evidence write return `RESTRICTED/SOURCE_KIND_NOT_EXECUTABLE`; `FUTURE_REAL` registration returns `RESTRICTED/U6_FUTURE_REAL_REGISTRATION_UNAVAILABLE`; any credential reference returns `RESTRICTED` |

## 5. Non-evidence development runs and defects found

Throwaway local PostgreSQL 17.11 runs (pinned cached image `postgres@sha256:639ab7ce…`, synthetic data only, no pull, no provider/credential/external effect) were used to validate migration syntax and compilation, the catalog assertions and the test mechanics. **Authority basis: the Unit 4 Founder decision of 2026-10-03, option (a), applied as a carry-forward interpretation. No Unit 5-specific dev-run decision was issued; Founder confirmation of this carry-forward is requested (§7 item 1).** These runs do not satisfy or consume G4. The last full dev run of the exact G4 command passed 142/142 tests in 12 files (Units 2–6; log SHA-256 `d498032c2135438597065242b754056046eed83c9dc6da523d33165c81c0148e`). All dev containers, volumes, networks and the Docker daemon were then destroyed; G1–G3 ran on an engine-free machine.

| #   | Defect found during development                                                                                                                                              | Fix (before any evidentiary run)                                      |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1   | M301 `COMMENT ON FUNCTION` and the raw-reference `GRANT EXECUTE` were issued by `fb_migration` (non-owner)                                                                   | moved into the owning definer's `SET ROLE` section                    |
| 2   | M402 binding read assigned NULL to an unassigned record on restrictive paths                                                                                                 | scalar output variables; all binding fields stay NULL unless `ACTIVE` |
| 3   | M304 aggregate `ORDER BY 1` (constant) made grantee strings order-unstable; a transient temp table's composite type tripped the type assertion                               | ordered by grantee name; type assertion scoped to tranche schemas     |
| 4   | Idempotent-replay paths returned `varchar` columns where `text` was declared (`resolve_and_normalize_ingress_v1` duplicate path, `record_evidence_access_v1` duplicate path) | explicit `::text` casts                                               |

All migrations were edited only before any evidentiary run; manifests are regenerated from final bytes.

## 6. Design interpretations requiring Architecture/Assurance confirmation

1. **Type and schema USAGE accompanying literal EXECUTE grants.** To make the literal grants callable, M304 adds `USAGE` on `freebyrd_evidence_audit.fb_u5_evidence_access_request_v1` to `fb_event_ingress_normalization_definer` (needed for the annex §2.2 internal call), `USAGE` on schema `freebyrd_evidence_audit` to `fb_evidence_access_audit_runtime`, and schema/type `USAGE` on the ingress schema/types to the ingress runtime, query runtime and `fb_provider_adapters_definer`. No table, sequence, column or additional EXECUTE privilege is granted.
2. **Lifecycle promotion.** M401 has no port that moves a connection `DRAFT → OBSERVING/CERTIFIED/SUSPENDED`. The N2 tests set those lifecycles through the D2 administrator fixture (`tests/fixtures/unit6/fixture.ts`, `setConnectionLifecycleFixture`) solely to prove N2 derivation.
3. **Fixture placement.** U6 facts (manifests, adapter mapping revisions, lifecycle fixture, crosswalk owner session) are confined to `tests/fixtures/unit6/**` (scan-enforced). The U5 ingress mapping revision and the D3 fault arm are U5 facts and live in `tests/fixtures/unit5/harness.ts`; all administrator seeding runs in one transaction with a complete `SET LOCAL` tenant/location/principal/correlation scope.
4. **Disposition read of an unscoped lineage.** A lineage without a verified scope-binding snapshot (raw-only or quarantined) is read as `DENIED/SCOPE_NOT_VERIFIED`; the access-audit row is still appended.
5. **Owner-only delivery status/replay** validate envelope, contract and scope context but do not recompute a request digest (subscribe does). They are owner-only in this tranche.
6. **Canonical object identity.** The binding read requires the caller's expected canonical object type/id/digest to equal the crosswalk; any mismatch is `UNKNOWN/U6_CROSSWALK_CANONICAL_COLLISION` and U5 quarantines with zero canonical event.

## 7. Founder dispositions (2026-10-04)

1. **Dev-run carry-forward: YES.** The bounded throwaway local/synthetic development-database practice approved for Unit 4 (option (a)) carries forward to Unit 5. It is development iteration, not gate evidence; the §5 runs are within that authority.
2. **G4: NOT YET.** The completed G1–G3 package goes first to Assurance2 for independent review, including the disclosed implementation choices in §6. The single G4 evidence run is not to be spent until Assurance clears G1–G3.
3. The §6 choices are for Assurance review, not new Founder product decisions.

## 8. G4 readiness (not started)

The exact command `timeout --preserve-status 30m pnpm run test:integration --reporter=verbose --no-file-parallelism --maxWorkers=1` was confirmed on a dev (non-evidence) run only. G4 still requires: a fresh disposable engine with the cached pinned images (`postgres@sha256:639ab7ce…`, `testcontainers/ryuk:0.14.0`) and no pull; `FREEBYRD_U5_CATALOG_EXPORT_DIR` set for metadata-only pre/post catalog exports; toolchain banner; pre-run container/image/network/volume inventory; direct exit capture; and post-destroy engine/process/socket/volume/network proof.
