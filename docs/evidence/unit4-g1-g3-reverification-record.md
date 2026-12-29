# Unit 4 G1–G3 Re-verification Record (after §6 corrections, pre-engine)

**Status:** G1 PASS · G2 PASS · G3 PASS (limited, Founder decision option b, unchanged). **G4 not started.** The single-use finite G4 validation has **not** been invoked or consumed.
**Gate commit:** `d1c03d7b0e22952095d6f583fe1419ccab567b1c` (tree `faf0b39886baf709df0c0e32c98b3bd05e18ebff`) on `claude/trusting-franklin-unl2o7`. Supersedes the gate commit `f8f460a2…` in `docs/evidence/unit4-g1-g3-gate-record.md` for G4 purposes; that record is kept unchanged as history.
**Baseline:** `f7121626a469a2e3df2b594949dea9ba07b13475` (merged Units 1–3).
**Trigger:** Architecture §6 disposition (SHA-256 `7b9e3224dde3193a06392a246e5a7c91cc70e125ae79df019787e00229097bc5`): items 5, 6, 7 corrected; evidence added for items 1, 2, 3, 4, 8, 9, 10. See `docs/source-control/unit4-section6-correction-record.md`.
**Claim ceiling:** implemented local/synthetic action-support framework only; `SIMULATOR_TEST_ONLY`.

## 1. Bound artifacts

| Artifact                                                                       | SHA-256                                                            | Changed since `f8f460a2` |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------ | ------------------------ |
| `db/migrations/unit3-additive/202610010107_unit3_u4_current_fact_read.sql`     | `149954c6a07e0749aff5af1ec874985b9bab6f048d8d1ce1afbd99ef0de33eaa` | no                       |
| `db/migrations/unit4/202610010201_unit4_action_intent_and_action_root.sql`     | `f64ce781d098a8344c03bd6706ff221472f009ec65122721a5a280b1ac96338e` | yes (item 7)             |
| `db/migrations/unit4/202610010202_unit4_lifecycle_and_recheck.sql`             | `7bc88fc2c7cbb9296aff2cf755b6ab6855d0050a9384fc54d0fa41fe329ee4c7` | yes (items 6, 7)         |
| `db/migrations/unit4/202610010203_unit4_delivery_recovery.sql`                 | `902b59a0ba0a41f6872eeee911a8c5c9aa935c7486373c2e49864c8c86ec2e6f` | no                       |
| `db/migrations/unit4/202610010204_unit4_receipt_result_and_reconciliation.sql` | `7db9e63385b6a79c387549e1c3f9e3265543323fe8076c11f053087eaa9b3165` | yes (item 6)             |
| `db/migrations/unit4/202610010205_unit4_acl_ports_and_catalog_assertions.sql`  | `374c5ff30ba316348c2c1d71f87567e10492117749d7c384d397665314db4641` | yes (items 5, 6, 7)      |
| `db/schema/unit4-migration-checksums.json`                                     | `4801090bb1165a464ab366bab58b6c0cc8e7e7ef660f3c21aeab13afb216274c` | yes (regenerated)        |
| `tests/fixtures/unit4/u4-role-bootstrap.sql`                                   | `204c5cda74a5598354875d416b9710090a195bf321074ed4682a42e3e25744ec` | no                       |
| `pnpm-lock.yaml` (frozen)                                                      | `2a8c3dd8fd2c96156d41ad0a35248c44365f6c3d5ff6b293a9e0e0bfbabe15c5` | no                       |

## 2. G1 — containment

| Check                                                                                                    | Result                                                                                                                 |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Changed-path manifest vs baseline (`git diff --name-status f7121626 d1c03d7b`, SHA-256 `fc7455dc…19500`) | 40 paths: 35 added, 5 modified, 0 deleted                                                                              |
| Every path inside work-order §4 envelope + Founder-approved M107 path + `docs/source-control/unit4-*`    | PASS (0 disallowed). New since `f8f460a2`: `tests/integration/unit4-section6-evidence.spec.ts` and `unit4-*` docs only |
| Modified baseline files                                                                                  | unchanged set: the five permitted entrypoints                                                                          |
| Frozen Unit 1–3 bytes (M107 placement per Founder decision 1; Unit 3 checksum list untouched)            | unchanged; enforced by `tests/security/unit4-no-effect-boundary.spec.ts`                                               |
| Generated-file determinism                                                                               | U4 checksum manifest regenerates byte-identically; two clean `tsc -b` builds identical (digest `741716632517ee89…`)    |
| Deep cross-package imports / external queue / simulator export escape                                    | none                                                                                                                   |
| Traceability                                                                                             | `docs/source-control/unit4-traceability.md` (§6 section) and `docs/source-control/unit4-section6-correction-record.md` |

## 3. G2 — static quality (no engine present)

Toolchain: Node `v24.21.0`, pnpm `10.34.6`. Engine absence verified before the run.

| Step                                       | Exit | Log SHA-256                                                        |
| ------------------------------------------ | ---: | ------------------------------------------------------------------ |
| `pnpm install --frozen-lockfile --offline` |    0 | `92b6d6083b613374e400038d866a33c7af624a586650bb9cd2cf32d9555babfc` |
| `pnpm format-check`                        |    0 | `afa2ff2df7888ea7bfce6f62d36d0f4786a70ead7aea504e292d0fb98bcb5375` |
| `pnpm lint`                                |    0 | `e2faa2cd08e7774a96981acb95664da7f27d163e9e7611aa4e74477901a5e936` |
| `pnpm typecheck`                           |    0 | `a31da14169b739ca9e2b27842246829ef6121c4b017ce3868715c02f524b83a3` |
| `pnpm check:boundaries`                    |    0 | `08770c565dc623e5acff6e885144ec83390e9bbb462e58f63e1d6af553530dba` |
| `pnpm test:source-boundaries`              |    0 | `a3a0779265d403b932f17e6083b0ae5b50a5e44a039f1c48be2075f4b01307ac` |
| `pnpm test:unit` (16/16)                   |    0 | `b134ab39cd40bf3993e461772823b5446479f76aca0df2b637d771ba0b962e5d` |
| `pnpm test:contract` (10/10)               |    0 | `b30c4d3404fa6fdb65ee4e5fb5efdfb744b6c97c5260c5979943ea5ebf0a5978` |
| `pnpm test:security` (13/13)               |    0 | `de7b1cb3f8c502e50bc2705848a706b38f8467195a80731b060173de3055cd5c` |
| U4 test discovery (`vitest list`)          |    0 | `87c825755222352c82d8d4ffd9e53f36eafab9992808b46987a9e1b2283e27c7` |

U4 test counts: unit 11, contract 5, security 11, integration 53 (controlled-execution 27, acl-rls-scope 8, migration-catalog 9, section6-evidence 9) = **80**. The 53 integration tests are reserved for G4. Full logs are held in the controlled session evidence store; only hashes are recorded here.

## 4. G3 — limited offline assurance (Founder decision option b)

Same scan script as the original record (§4.3 there; SHA-256 `85f3db654eac206c91de5bce312c3a098f83ccb7e058da6b4cf63a3aeef1c87c`), run at `d1c03d7b`; result SHA-256 `1b568fb605eac49ff1586246c6e0d0254fc8bb9f4574fc109a913fd7c254aa11`. Local data only; no download, refresh or network access.

### 4.1 What was tested

| Check                                             | Result                                                                              |
| ------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Frozen lockfile                                   | MATCH                                                                               |
| Package manifests                                 | 0 changed                                                                           |
| Parsed lock / install (offline, frozen)           | exit 0                                                                              |
| Import inventory (40 changed files)               | 13 import specifiers; 0 non-inventoried packages; no package added since `f8f460a2` |
| Secret scan (regex)                               | 0 hits                                                                              |
| Real-data scan (regex)                            | 5 hits, all dispositioned below                                                     |
| No-network/provider/credential (production paths) | 0 hits                                                                              |
| No-network runtime proof / SQL static boundary    | PASS (security suite 13/13)                                                         |

Real-data hit dispositions:

1. `db/migrations/unit3-additive/202610010107_unit3_u4_current_fact_read.sql:150` and `tests/fixtures/unit4/harness.ts:809`: `00000000-0000-0000-0000-000000000000` matched the card-number pattern. It is the frozen Unit 3 scope-key sentinel, not data.
2. `tests/integration/unit4-controlled-execution.spec.ts:169`: `refund customer@example.com` is a deliberate synthetic negative input on the IANA-reserved `example.com` domain proving `FB_U4_INTENT_KEY_INVALID`.
3. `docs/evidence/unit4-g1-g3-gate-record.md:73` (two rules): the earlier gate record quotes the dispositions above.

### 4.2 What was NOT tested (unchanged limitation for Assurance)

- **Vulnerability advisories:** NOT TESTED (no local advisory database; none downloaded).
- **SAST:** no dedicated engine; lint, strict TypeScript and dependency-cruiser are substitutes only.
- **Dedicated secret scanner:** none installed; regex only, no entropy or git-history scan.
- **SBOM regeneration:** not performed; Baseline-1 inventory reused.
- **Pre-existing inventory gap (not introduced by Unit 4):** Baseline-1 records `testcontainers` / `@testcontainers/postgresql` as `10.28.0`; the frozen lockfile resolves `12.2.0`. Recorded, unchanged.
- This limitation does not weaken any Unit 4 security requirement.

## 5. Non-evidence development runs

Throwaway local database runs (Founder dev-run decision option a; synthetic data only) validated the corrections before this gate: 53/53 Unit 4 integration tests and full `verify:baseline` (unit 16, contract 10, integration 87, security 13; exit 0). These are **not** G4 evidence. Development infrastructure was destroyed afterwards; no engine process was present for G1–G3.

## 6. Next gate

G4 (single official evidentiary run on a fresh database, with pre/post catalog export via `FREEBYRD_U4_CATALOG_EXPORT_DIR`) awaits explicit authorization. Unchanged command: `timeout --preserve-status 30m pnpm run test:integration --reporter=verbose --no-file-parallelism --maxWorkers=1`.
