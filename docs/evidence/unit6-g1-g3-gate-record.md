# Unit 6 M403 — G1–G3 Gate Record

**Status:** **G1 complete, G2 complete (non-evidence development runs), G3 GREEN.** Stopped before G4. G4 has not run and is not authorized.
**Date:** 2026-10-04
**Claim ceiling:** `LOCAL_SYNTHETIC` only. No provider, credential, webhook, network, real data, external effect or activation.

## 1. Authority and bound inputs

| Item                             | Identity                                                                                                                                                                                                                                                                          |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Effective work order (unchanged) | `FreeByrd_Backend_Unit_6_M403_Provider_Read_Ingress_Work_Order_V1.0_REVIEW_ONLY.md`, 56,627 bytes, SHA-256 `86ecfa21fcbd702e38e20eb7da87100a2f040ac8e1e6746470f33181196d6263`                                                                                                     |
| Bound ruling (unchanged)         | Composition and Atomicity Ruling, 10,153 bytes, SHA-256 `d81a472c41fc1175a792d6c323e0da7512b30144c3613f23831f379b905c6390`                                                                                                                                                        |
| Accepted erratum (supplement)    | Assurance confirmation `cdc33b43d216316422a51d1fe7e00821a706b0ad6192c563573effe122f373e6` (4,127 bytes), binding erratum `bffe62df…5dc9` and Founder acknowledgment `8922b738…da21`. Only effect: `apps/migration/src/unit6.ts` predecessor fingerprint read as `f3eb191e…3bfb…`. |
| Founder decisions                | U6-D1 (source effectivity), U6-D2 (save-only branch `claude/unit6-m403`), U6-D3 (disposable local/synthetic non-evidence dev databases through G3), and "ERRATUM CLEARED / RERUN G0" (G0 rerun, then G1 → G2 → G3).                                                               |
| G0                               | `docs/evidence/unit6-g0-source-readiness-record.md`, rerun 32/32 PASS (commit `31e4591`).                                                                                                                                                                                         |
| Baseline                         | `main` `efcb5d784185d42e29bc34e91e8b0f8862be86fe`, tree `5aa4c0354c395149449e48594d20a2173ebfbc6f`.                                                                                                                                                                               |
| Code commit under G3             | `e6de8171fca7f3496e1189f3be43074c958a8f64`, tree `639a1e175eac024b783e8751d1836c1eb2fa0a3e`. This record is added in a later documentation-only commit.                                                                                                                           |

## 2. Candidate source (all inside the work order §3.1 allowlist)

| SHA-256                                                            |   Bytes | Path                                                                                      |
| ------------------------------------------------------------------ | ------: | ----------------------------------------------------------------------------------------- |
| `58c31f73e742950175914f5f1d6c17e2565a71fe79c7f282dcf119bac1729eb2` | 120,595 | `db/migrations/unit6-m403/202610010403_unit6_ports_acl_catalog_assertions.sql`            |
| `29ebaf6c66cb8f7939da2190920f0d6f82c84b8d21abadc503d813055887bd6c` |     273 | `db/schema/unit6-m403-migration-checksums.json`                                           |
| `acda886e8f66f3167ffb5475cce1bcc15363561bfb4d25c2a373dbb5a7bbad71` |   4,705 | `apps/migration/src/unit6-m403.ts`                                                        |
| `51dd52d29bb8eaf0414f2fd0701e06341ba5772c5cd8351fa4ddd3ef6348e344` |   6,427 | `db/verification/unit6-m403-verification.sql`                                             |
| `46b9ecf208ad4ce5abb79c5d04d105e4a3e1aed21266c13a115fe21d1343c84a` |     279 | `packages/modules/provider-adapters/src/unit6/index.ts` (two export lines added)          |
| `c4001937c89f37a1174317a1d643dc9dec41ef4c38deef375180a62d2fc3d4e9` |   6,375 | `packages/modules/provider-adapters/src/unit6/m403-contracts.ts`                          |
| `0a858f132556ed7730655d186d66a57fc677919fc311e77dca3457c0d7cdae25` |   8,320 | `packages/modules/provider-adapters/src/unit6/m403-digest.ts`                             |
| `8c1a7c36a1506d1335fa0debd7cd592f63605b2effa79d677d5609da57ea958d` |     288 | `packages/modules/provider-capability-health/src/unit6/index.ts` (two export lines added) |
| `01ceb2f83f66a3ddeef4de354fa22c263744c069b17111cbe8ff0e60a9513a34` |   4,594 | `packages/modules/provider-capability-health/src/unit6/m403-contracts.ts`                 |
| `0f276842829d08060549e0ef15d6ae5bb5c2a1e95882d00d5549c6865bf22d99` |   5,578 | `packages/modules/provider-capability-health/src/unit6/m403-digest.ts`                    |
| `da25b07ce145089d836e931123fa56f72c73d859826ded92582f6698ad28f480` |   1,522 | `packages/testkit/src/unit6/index.ts` (Unit-6 constants appended)                         |
| `ab46a54446842b12f8bbb694068ed5e962e31e20a95407789622deed0d6ed242` |  30,303 | `tests/fixtures/unit6/m403-harness.ts`                                                    |
| `1045f93c38cf731054bfd826aa844cd4e4ca0547ea6051a76e549c56d2f12ca9` |  46,065 | `tests/integration/unit6-m403-verification-submit.spec.ts`                                |
| `b0f5162fd2dafbf1ec5db021143dadaa542aed1090c6d8b70dd77c5325275849` |  29,914 | `tests/integration/unit6-m403-readback-capability-fact.spec.ts`                           |
| `5a2f6c6bbec662e8614501d1acfa22bce867b4d18e84f1dcc8b3ca526d4c1f3c` |  25,389 | `tests/integration/unit6-m403-catalog-acl.spec.ts`                                        |
| `c35115cf205ab01eaf33da225a075ee0292d589314eb736a98942755499d62fb` |  10,917 | `tests/contract/unit6-m403-port-contracts.spec.ts`                                        |
| `4af1ce3aee799a5211075f712f69fc6e43bff51f85cbd627570a69579a5983c1` |   8,983 | `tests/security/unit6-m403-no-effect.spec.ts`                                             |

Predecessors are byte-identical to the baseline (G3 containment gate): M401 `a7fa9139…`, M402 `6d96b064…`, `unit6.ts` `f3eb191e…3bfb…`, lockfile `2a8c3dd8…`, and all of `db/migrations/unit5`, `db/migrations/unit6`, the foundation manifest, the Unit 4/5/6 runners, `tests/fixtures/unit4|unit5`, `scripts/` and `package.json`. Existing `packages/modules/*/src/unit6/{contracts,digest,canonical}.ts` are unchanged; M403 code is in new `m403-*.ts` files.

## 3. G1 — what M403 creates

- **Five functions**, each one composite IN argument, `SECURITY DEFINER`, PL/pgSQL, `#variable_conflict use_column`, literal `search_path`, no defaults/overloads/dynamic SQL, `REVOKE ALL … FROM PUBLIC` then one literal grant without grant option:

| Function                                                                     | Owner                                   | Sole non-owner grantee                  |
| ---------------------------------------------------------------------------- | --------------------------------------- | --------------------------------------- |
| `freebyrd_provider_adapters.record_adapter_inbound_verification_v1`          | `fb_provider_adapters_definer`          | `fb_provider_adapter_runtime`           |
| `freebyrd_provider_adapters.submit_adapter_read_result_v1`                   | `fb_provider_adapters_definer`          | `fb_provider_adapter_runtime`           |
| `freebyrd_provider_adapters.read_adapter_registry_fact_v1` (internal)        | `fb_provider_adapters_definer`          | `fb_provider_capability_health_definer` |
| `freebyrd_provider_capability_health.record_reconciliation_readback_v1`      | `fb_provider_capability_health_definer` | `fb_verification`                       |
| `freebyrd_provider_capability_health.read_u4_restrictive_capability_fact_v1` | `fb_provider_capability_health_definer` | `fb_action_ledger_delivery_definer`     |

- **Five request types** with the exact §4 field order (registry type per ruling §2.2).
- **§3.3 additive columns/constraints** on the three M402 relations, including `adapter_source_observation_m403_u5_ack_ck` exactly as written. M402's `adapter_source_observation_observation_state_check` is untouched.
- **Six owner policies** (tenant + null-safe location): adapters definer on cursor, verification and observation; health definer on readback (all commands) and on certification and reconciliation capability (SELECT).
- **Minimum relation grants:** adapters definer `SELECT, INSERT` on verification and observation, `SELECT` plus seven-column `UPDATE` on the cursor; health definer `SELECT` on certification and reconciliation capability, `SELECT, INSERT` on readback. No runtime/caller relation grant. No cross-module relation grant in either direction.
- **Namespace/type USAGE (§5):** adapter runtime and health definer on the adapters schema; `fb_verification` and the U4 definer on the health schema; exact type USAGE per port. Temporary `CREATE` revoked in-migration.
- **No U5 grant.** M304's capture grantees (`fb_ingress_runtime`, `fb_provider_adapters_definer`) are asserted unchanged; the adapter runtime has no U5 schema/type/function path.
- **Fail-closed catalog assertion block** (eleven-callable roster, owners, paths, grantees, grant option, PUBLIC, comments, exact relation/column privilege roster, cross-module negatives, six M403 policies of fourteen total, unchanged M402 state check, schema `CREATE`/USAGE, type ACLs, role attributes).
- **Isolated runner** `apps/migration/src/unit6-m403.ts`: one literal file, one-entry manifest (`U6_M403_PORTS_ACL_V1`), table `freebyrd_unit6_m403_migrations`, advisory-lock fail mode, requires both M401/M402 rows first. Metadata row `202610010403` (local/synthetic, additive, discard-and-reapply, validation ref).

## 4. Interpretations for Assurance review

These are my readings where the work order leaves a choice. Each is implemented and tested as stated.

1. **Request digest scope.** Every field of the composite in order except `request_digest` (§4.1), so `request_id` is included: a lost-reply replay must resend the identical request. The nested U5 envelope is represented in the outer digest by its recomputed `request_digest` (hex).
2. **Result digests.** `verification_record_digest`, `readback_record_digest`, `registry_fact_digest` and the U4 `result_digest` use the M403 prefix over the return fields except the digest itself. Submit: `u5_capture_result_digest` (prefix `freebyrd.u6.u5-capture-result`) over the eight U5 fields; `source_observation_digest` (prefix `freebyrd.u6.adapter-source-observation`) over all return fields except itself and `server_result_digest`; `server_result_digest` over all fields except itself.
3. **Sealed literals** (digest = SHA-256 of the UTF-8 literal): adapter fixture `freebyrd.u6.m403.local-synthetic-adapter-fixture/1`, transport claim `freebyrd.u6.m403.local-synthetic-transport-claim/1`, rate window (given by §6.4), readback fixture `freebyrd.u6.m403.local-synthetic-readback-fixture/1`, profile code `U6_LOCAL_SYNTHETIC_CAPABILITY_PROFILE_V1` with digest of `freebyrd.u6.m403.local-synthetic-capability-profile/1`.
4. **Verification outcomes.** `REJECTED` = mismatched caller evidence: N2 `REVOKED`, N2 digest/version mismatch, not-local, not-found/out-of-scope connection; registry/implementation mismatch; mapping not found, mismatched, revoked or not `LOCAL_SYNTHETIC_ONLY`; fixture or transport mismatch. `UNKNOWN` = indeterminate truth: N2 `SUSPENDED`/`STATE_UNEXPECTED`, registry row absent, mapping not yet effective. `VERIFIED` → `SUCCESS`, otherwise `RESTRICTED`.
5. **No durable row without in-scope references.** A verification whose connection is not found in scope, or whose mapping is not visible in scope, returns the restrictive result with no row and no audit (the row could not reference in-scope facts). Everything else is persisted with one audit.
6. **Submit message binding.** Submit requires the verification's `message_digest` to equal the nested `content_sha256`, and a verification may be consumed by one observation only.
7. **Submit restriction codes** are M403 reason codes with classification `RESTRICTED` and null U5/cursor fields; no U5 call, observation, cursor step or audit.
8. **U5 result.** Returned verbatim, including typed `REJECTED` (ruling §3.2 item 4). The local path never produces `RETRYABLE_FAILURE`: a pre-commit failure raises and rolls back, and the identical request is retried (§6.4 permits either).
9. **Closed U5 outcome set.** Submit fails closed (rollback) on any U5 classification/reason pair outside the seven M301 pairs, zero/multiple rows, or a success without lineage/evidence. That keeps every stored observation reconstructable: replay rebuilds the exact reply by matching the stored `u5_capture_result_digest` and `source_observation_digest` against the closed pair set and the two pre-states (`UNINITIALIZED`/`ACTIVE`). No U5 table is read.
10. **`raw_ingress_hash`** = the nested U5 `request_digest`.
11. **Readback.** Fact failures (N2 not current, capability/manifest mismatch or not effective, `expected_capability_version` ≠ 1, fixture mismatch, timing outside `observed_at ≤ now < freshness_deadline` or older than `max_age_seconds`) return `RESTRICTED` with no row. A valid request records any of the six outcomes; only `FOUND` is `SUCCESS`; reason is `U6_READBACK_<outcome>`. `expected_capability_version` must be `1` because reconciliation capability rows are immutable and carry no version column. A `(capability, query_key, result_digest)` duplicate under a new key returns `RESTRICTED`/`U6_READBACK_RESULT_ALREADY_RECORDED`.
12. **U4 fact.** `u6_capability_reference_id`/`_digest` must equal the capability manifest ID and descriptor digest. Reason vocabulary is Rev-5's `U6_CAPABILITY_FACT_UNAVAILABLE|STALE|REVOKED|UNSUPPORTED` plus `U6_LOCAL_CAPABILITY_ELIGIBLE`; `UNKNOWN` class for suspended/indeterminate connection, unknown registry state, `UNKNOWN` certification, `UNKNOWN` health and `UNKNOWN` readback. Health uses the latest observation for (connection, manifest), which must be `HEALTHY` with a deadline after now and not before the required deadline. Any effective connection- or manifest-scoped `capability_revocation` blocks. Restrictive results null every optional reference (manifest, certification, health, deadline, readback).
13. **Registry request** uses the ruling §2.2 thirteen-field list (adds `contract_version` and `request_digest` to the work order §4.6 summary).
14. **Policies on tables without `scope_kind`** enforce tenant and null-safe location; scope kind is implied by location nullness (the same as the M401/M402 owner policies).
15. **Fixture-administrator seeding.** There is no product port that creates a cursor or certification/reconciliation-capability/health facts in this tranche, so `tests/fixtures/unit6/m403-harness.ts` seeds them as the disposable bootstrap administrator in one fully scoped transaction (work order §7 G2). All U6 relation DML is confined to `tests/fixtures/unit6/**` (enforced by the frozen Unit 5 security scan).
16. **Not implemented (no M403 caller needs them):** the `UNINITIALIZED|ACTIVE|PAUSED→REVOKED` cursor transition after a fresh `REVOKED` N2 fact (submit instead restricts on any non-current N2 fact, so a revoked connection's cursor cannot advance); persisted registry `REVOKED` is unreachable because M401's static-identity check forbids it (the branch exists and the constraint is proven).

## 5. Known effects and limitations (disclosed)

- **Frozen point-in-time verifiers.** Pointed at a post-M403 database, the Unit 4 verifier reports `DEFINER_USAGE:freebyrd_provider_capability_health` (§5 requires that U4-definer USAGE) and the Unit 5 TS/SQL verifiers report the metadata order (M403 adds the seventh row). Their own suites build M403-free databases and pass unchanged. The exact two deltas, and nothing else, are pinned in `unit6-m403-catalog-acl.spec.ts`. The verifiers are read-only predecessors and were not edited.
- **A restricted observation holds its `source_sequence`** because of M402's `UNIQUE (provider_connection_id, source_sequence)`. A later submit of the same sequence restricts with `U6_SOURCE_OBSERVATION_COLLISION`. Tested and disclosed; M402 is unchanged.
- **Nested envelope** requires every field that U5 requires plus `actor_ref` and `causation_id`; the three `claimed_source_*` fields stay optional as in U5.

## 6. G2 — tests and non-evidence development runs

New suites: integration 41 tests (`verification-submit` 16, `readback-capability-fact` 11, `catalog-acl` 14), contract 7, security 7. §8 traceability:

| §8 proof                                                               | Test(s)                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 8.1 one VERIFIED row/one audit; replay; conflict                       | verification-submit › "valid local-synthetic verification…"                                                                                                                                                                                              |
| 8.1 REJECTED cases; UNKNOWN cases; no U5/cursor effect                 | "malformed/mismatched…", "revoked connection and cross-scope…", "missing/indeterminate…"                                                                                                                                                                 |
| 8.1 invalid envelope/context/digest, pre-commit fault, retry           | "invalid envelope, context, digest or a pre-commit fault…"                                                                                                                                                                                               |
| 8.1/8.2 role reach                                                     | catalog-acl › EXECUTE matrix; verification-submit › "the adapter runtime reaches only its two ports…"                                                                                                                                                    |
| 8.2 positive submit (verbatim U5 fields, digests, one step, one audit) | "positive submit…"                                                                                                                                                                                                                                       |
| 8.2 replay, lost reply, changed digest                                 | "same-key replay and a lost committed reply…"                                                                                                                                                                                                            |
| 8.2 concurrency                                                        | "concurrent same-sequence submissions…"                                                                                                                                                                                                                  |
| 8.2 negatives                                                          | "every precondition failure restricts…", "expired lease, revoked/suspended connection…", "incomplete, unequal or invalid nested U5 envelopes…", "a duplicate raw delivery… canonical collision"                                                          |
| 8.2 U5 DUPLICATE_SUCCESS / RESTRICTED / REJECTED                       | "typed U5 DUPLICATE_SUCCESS advances once…"                                                                                                                                                                                                              |
| 8.2 pre-commit fault, cancellation, rollback, retry                    | "pre-commit fault and lock-timeout cancellation…"                                                                                                                                                                                                        |
| 8.2 state checks                                                       | "the M403 acknowledgement check rejects…"; catalog-acl roster/constraints                                                                                                                                                                                |
| 8.3                                                                    | readback-capability-fact › five §8.3 tests                                                                                                                                                                                                               |
| 8.4                                                                    | three §8.4 tests (eligible + exact result digest; full BLOCKED/UNKNOWN matrix; only U4 definer; no U4 function references the port)                                                                                                                      |
| 8.5                                                                    | three §8.5 tests                                                                                                                                                                                                                                         |
| 8.6                                                                    | catalog-acl (runner, manifest tamper, verification SQL, roster/signatures/paths, EXECUTE/USAGE matrices, policies, predecessor rows unchanged, enumerated additions only, Unit 1–4 rows, assertion block drift injections); contract and security suites |

**Non-evidence development run** (U6-D3; disposable engine, `--ip-forward=false --ip-masq=false`, daemon proxy unreachable, pinned images): full `pnpm run test:integration --no-file-parallelism --maxWorkers=1` on `e6de817`: exit 0, 15 files, **183/183** (Units 1–5 142 + M403 41). Log SHA-256 `23d163b1f8ee05fd1f3e9eb30a7cba15f8c277f3a3dbe0e3265e38789293b0d6`. This is not G4 evidence.

**Dev engine teardown:** after reaping, 0 containers, 0 volumes, networks `bridge host none` only, images unchanged (`postgres@639ab7ce`, `postgres:17`, `redis@976ab0f0`, `testcontainers/ryuk:0.14.0`); engine stopped; 0 engine processes; Docker socket absent; no listener on 5432/6379/55433.

## 7. G3 — engine-free gates (complete run on `e6de817`, clean tree)

Engine processes 0 before and after. Node `v24.21.0`, pnpm `10.34.6`, Vitest `4.1.11`.

| Gate                                                             | Result | Log SHA-256                                                        |
| ---------------------------------------------------------------- | ------ | ------------------------------------------------------------------ |
| `pnpm install --frozen-lockfile --offline`                       | EXIT 0 | `bae35d7e84ad0a8a02e59889cb7364cf4f7200bfd6f7cb702ad127fabfc3fd91` |
| `pnpm format-check`                                              | EXIT 0 | `afa2ff2df7888ea7bfce6f62d36d0f4786a70ead7aea504e292d0fb98bcb5375` |
| `pnpm lint`                                                      | EXIT 0 | `e2faa2cd08e7774a96981acb95664da7f27d163e9e7611aa4e74477901a5e936` |
| `pnpm typecheck`                                                 | EXIT 0 | `a31da14169b739ca9e2b27842246829ef6121c4b017ce3868715c02f524b83a3` |
| `pnpm check:boundaries`                                          | EXIT 0 | `35c7b769c16dc00f547c843e1e256c829711860106a7570a8818391a78aac8b4` |
| `pnpm test:source-boundaries`                                    | EXIT 0 | `ee8ae917b27a81f36a4278620e8ffaee86e256b1c73250beb892c589f935dee1` |
| `pnpm test:unit` (25/25)                                         | EXIT 0 | `2bfe200c293e995930bff8beb21a0a9b48c1211a420970b0834b9fa2af7550f8` |
| `pnpm test:contract` (28/28)                                     | EXIT 0 | `41370d6e8d01b969cb3e524195fd3cdb2cbf406ae3dc0b7a71490ffaab447d3f` |
| `pnpm test:security` (30/30)                                     | EXIT 0 | `0eb4b0b8aff49b4ac751e706c8d48ba7ea9672f7836f3968e9c92cc3970996ad` |
| Manifest reproducibility                                         | EXIT 0 | `00c23ffddebb0cc79fbc1787820cbb8ee5b1b8780aa512413e7fd44557b4bd45` |
| Containment vs `efcb5d78` (allowlist + predecessor bytes)        | EXIT 0 | `441da086556f30896fd4398273253e5371b21a70558838ad4505361d9fccb5e9` |
| No-network/no-secret/dynamic-SQL scan (12 non-spec source files) | EXIT 0 | `227933210dfea27c6462bfc86918335dc5585e2c7d921a9a8d2e433821446d95` |

Summary `results.txt` `265921a10f9fd3d56b7e876391ed65bcd23f291adcd79f8d49cc5a6643acb713`; gate script `0f11b42b…bb7` and scan script `5693f268…f427ef91` (scratch workspace, retained with the logs).

**Disclosure — earlier incomplete G3 attempts.** (a) The first attempt stopped at the scan gate on a shell-quoting error in my gate script before the scan ran. (b) The second complete attempt reported scan `EXIT=1`: its ad hoc grep included the test specs, and the only hits were the security spec's own detection regex and the catalog test's deliberate `TO PUBLIC` drift injection (results `a269792d…51d2`, scan log `61000a72…9511`). I scoped the ad hoc scan to non-spec source (specs are covered by the security suite) and reran **all** gates; the table above is that complete third run. No source changed between the second and third runs.

## 8. Limitations carried forward (verbatim in substance)

This evidence remains limited to local/offline checks. It does **not** include an advisory-database refresh, a dedicated SAST or secret-scanning engine, or SBOM regeneration. The existing Baseline-1 `testcontainers` inventory limitation remains disclosed and unresolved.

## 9. Stop

G1–G3 are complete. **Stopped before G4.** No PR, merge, tag, release, deployment, activation, provider/network/credential use, real data or real-world effect. Git use was limited to save-only pushes to `claude/unit6-m403`. Next: independent Assurance review of the implementation and this evidence package.
