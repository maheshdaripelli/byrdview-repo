# Unit 4 G0 — Static Executor-Readiness Record

**Status:** G0 PASS (static, source-parsing only). No database engine, container, catalog query, role creation, migration application, port invocation or source change was performed for this gate.
**Recorded:** 2026-10-03.
**Branch:** `claude/trusting-franklin-unl2o7` (local work plus Founder-authorized preservation push only; no PR, merge, `main` change, release, deployment or activation).

## 1. Governing inputs and precedence

| Input                                                                                          |   Bytes | SHA-256                                                            | Result |
| ---------------------------------------------------------------------------------------------- | ------: | ------------------------------------------------------------------ | ------ |
| `FreeByrd_Backend_Unit_4_Source_Effectivity_and_Execution_Work_Order_V2.0_APPROVED.md`         |  31,647 | `ac855212dcf4c6e2c0c23e36637a8e4187ea24895f6256d0380502ba2f51dded` | MATCH  |
| `FreeByrd_Backend_Units_4_to_9_Architecture_Review_Package_V1.4_20261003_rev5_REVIEW_ONLY.zip` | 668,466 | `ae655b7b096386ad2445441b638f730207522226e8aa6582feaac3ae3c6259f6` | MATCH  |
| Rev-5 internal manifest `SHA256SUMS.non-self-listed` (10 members)                              |       — | all 10 members verified                                            | MATCH  |

Precedence (Founder direction, 2026-10-03): Rev-5 is the current architecture; the V2.0 work order governs wherever Rev-5 retains or references it; Rev-5 controls on conflict.

## 2. Repository baseline and predecessor-commit difference (for Assurance)

| Item            | Work order §3 expectation                                            | Observed                                                                            | Treatment                                                    |
| --------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Baseline commit | `eca5766b8a7046a8ed10c3f56c4cd1576c874dac` + accepted Unit 3 overlay | `origin/main` = `f7121626a469a2e3df2b594949dea9ba07b13475` (Unit 3 merged as PR #3) | Accepted by Founder as the current merged Units 1–3 baseline |
| Baseline tree   | `3ccaaa26937068ce77c868a291c061971de5dde7` (of `eca5766`)            | `f712162` tree `87c257d0bc4b95e4c2d962ea0db9fad526dc4c6f`                           | Difference is the merged Unit 3 overlay                      |
| Ancestry        | —                                                                    | `965a87d` and `eca5766` are ancestors of `f712162`                                  | Verified                                                     |

## 3. Frozen bytes

| File                                                                          | SHA-256                                                            | Result |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------ |
| `pnpm-lock.yaml`                                                              | `2a8c3dd8fd2c96156d41ad0a35248c44365f6c3d5ff6b293a9e0e0bfbabe15c5` | MATCH  |
| M001 `202609300001_unit2_roles_and_schemas.sql`                               | `bd1f84526bc3b8a2f77cd5a94466198ad5bfa2d0326824133e80bedab2c5396c` | MATCH  |
| M002 `202609300002_unit2_scope_and_rls.sql`                                   | `fa4a56bf0ef74e4c028ea8ee6c166f5e90228291178a95a7c4d9c138d958ec7d` | MATCH  |
| M003 `202609300003_unit2_append_only_audit.sql`                               | `1a92d59176522aa9655770adfe403f4ba2492d43b8a4bc52942788303a5e7f66` | MATCH  |
| M004 `202609300004_unit2_reservation_outbox.sql`                              | `cf925fc47a1f0bbc2888aece33f66db07f820bfd060c45a59f45f0b5f068889e` | MATCH  |
| M101 `unit3/202609300101_unit3_roles_schemas_and_migration_metadata.sql`      | `ad9d9f255c5d76706a85651e9bcb827fb583a6bed7b8ca4fbc3a5bb087bccb41` | MATCH  |
| M102 `unit3/202609300102_unit3_configuration_authority_tables.sql`            | `68700f6c187ead3d513e6350c295f96e29f783a0fbd2b371c0f106c4b731671b` | MATCH  |
| M103 `unit3/202609300103_unit3_platform_control_and_pre_scope_diagnostic.sql` | `e9e4991af26d2ad6c2c55d3cc5b225dd955a2f3ae087a13cc9892be03754a714` | MATCH  |
| M104 `unit3/202609300104_unit3_configuration_authority_functions.sql`         | `4b40bf65206d721d2ae65e18750a368f3793974911122836985a9e6e4b27d67b` | MATCH  |
| M105 `unit3/202609300105_unit3_policy_action_decision.sql`                    | `5885c5d294246d59ef27f85b721bb3320e2b7481c12e74aad39cea63f1e1aa51` | MATCH  |
| M106 `unit3/202609300106_unit3_platform_restriction_mutators.sql`             | `d90d8802dcb3462f3e86c1cd85efe9efbb7386ae0d3dd7b2e5f95cbccb2350fe` | MATCH  |

Working tree at G0: clean at `f712162` (`git status --porcelain` empty). Generated `dist/` and `*.tsbuildinfo` outputs are git-ignored.

## 4. Allowed paths and collisions

All work-order §4 paths are absent (no collision): `db/migrations/unit4/`, `db/schema/unit4-*`, `db/verification/unit4-verification.sql`, `apps/migration/src/unit4.ts`, `packages/modules/action-ledger-delivery/src/unit4/`, `packages/modules/verification-reconciliation/src/unit4/`, `apps/worker/src/unit4/`, `apps/provider-action/src/unit4/`, `packages/testkit/src/unit4/`, `tests/fixtures/unit4/`, `tests/*/unit4-*`.

Founder decision 1 adds exactly one path: `db/migrations/unit3-additive/202610010107_unit3_u4_current_fact_read.sql` (absent; no collision). The frozen `db/migrations/unit3/` directory and `db/schema/unit3-migration-checksums.json` remain untouched.

Repository guardrail compatibility (static): `scripts/validate-baseline-boundaries.mjs` requires `apps/provider-action/src/main.ts` to keep `providerMutationUnavailable()`; `tests/contract/unit2-module-ownership.contract.spec.ts` requires `packages/modules/action-ledger-delivery/src/index.ts` to keep its Unit 2 exports unchanged and free of database-client/DML call text. Unit 4 additions are planned to respect both.

## 5. Static predecessor graph (Rev-5 §2.3 / stop record item 4)

| Fact                                                                                                                                                                                              | Source evidence                                                                             | Result                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------- |
| `fb_migration` owns frozen Unit 2 schemas                                                                                                                                                         | M001 lines 37–41 (`ALTER SCHEMA … OWNER TO fb_migration`)                                   | MATCH                            |
| `fb_migration` owns frozen Unit 3 schemas                                                                                                                                                         | M101 `SET ROLE fb_migration; CREATE SCHEMA …` + owner assertion block                       | MATCH                            |
| `fb_action_ledger_delivery_definer` not provisioned by M001/M101                                                                                                                                  | M001 role array (5 roles), M101 role array (13 roles); no occurrence anywhere in repository | MATCH (absent, as Rev-5 expects) |
| M001 Unit 2 schema USAGE only to the four runtimes                                                                                                                                                | M001 lines 50–53                                                                            | MATCH                            |
| Setting-only helpers (`require_uuid_setting`, `optional_location_id`, `assert_scope_context`) are `SECURITY INVOKER`, read settings only                                                          | M002 lines 3–68                                                                             | MATCH                            |
| Table-backed helpers (`visible_location_for_context`, `assert_visible_location`, `assert_visible_principal`) read Unit 2 tables                                                                   | M002 lines 70–106                                                                           | MATCH                            |
| All six helpers PUBLIC-revoked, EXECUTE only to four Unit 2 runtimes                                                                                                                              | M002 lines 187–205                                                                          | MATCH                            |
| `append_audit_event(uuid,uuid,uuid,uuid,text,text,uuid,text,text,uuid,uuid,text,text)` is `SECURITY DEFINER`; EXECUTE `fb_api_runtime` (M003:207) + three Unit 3 definers (M101:133/141/148)      | M003, M101                                                                                  | MATCH                            |
| `verify_audit_chain(uuid)` EXECUTE only `fb_api_runtime`, `fb_verification`                                                                                                                       | M003:208                                                                                    | MATCH                            |
| `reserve_synthetic_action(uuid,uuid,text,uuid,text,uuid,text,text,text,uuid,uuid,uuid,text,text)` is `SECURITY DEFINER`, created as `fb_migration`, PUBLIC-revoked, EXECUTE only `fb_api_runtime` | M004 lines 89–159                                                                           | MATCH                            |
| No frozen Unit 3 callable is granted to the U4 definer                                                                                                                                            | M101–M106 grep                                                                              | MATCH (D2 M107 required)         |

Composition observations relevant to M205/M107 design (static, for Assurance):

1. `reserve_synthetic_action` internally calls `assert_visible_location` (LOCATION scope) and `append_audit_event` (which calls `assert_visible_principal`). Because it executes as its owner, the U4 definer composes it with **no** EXECUTE on the table-backed helpers, consistent with Rev-5 §4.5.1(d).
2. The Unit 2 outbox `canonical_event_id` is a caller-supplied UUID, so Unit 4 can materialize its inbox inside the same acceptance transaction **without** any SELECT on frozen Unit 2 relations.
3. `freebyrd_policy_action.policy_decision` is owned by `fb_policy_action_definer` (created via `SET ROLE` in M105). M107 is therefore created as `fb_policy_action_definer` (which already holds `USAGE, CREATE` on `freebyrd_policy_action` from M101), not by changing any frozen ownership.
4. The frozen Unit 3 runner (`apps/migration/src/unit3.ts`) and checksum manifest admit exactly six files in `db/migrations/unit3/`; a seventh file there would fail the frozen Unit 3 gate. This is why M107 is placed in `db/migrations/unit3-additive/` (Founder decision 1).

## 6. Runtime absence and toolchain

| Check                                                             | Result                                                                                                   |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Database engine / container / worker / watcher / provider process | None running (`dockerd`, `containerd`, `postgres`, `redis-server` absent; no listener on 5432/6379)      |
| Node                                                              | `v24.21.0` (official tarball, checksum-verified, session-local install)                                  |
| pnpm                                                              | `10.34.6` via corepack                                                                                   |
| Local image store                                                 | Present (1.4 GB). Exact pinned-digest presence for PostgreSQL 17.11 is confirmed at G4 without any pull. |

## 7. Founder decisions recorded for this unit (2026-10-03)

1. **M107 placement:** `db/migrations/unit3-additive/202610010107_unit3_u4_current_fact_read.sql`; the Unit 4 runner applies and hash-checks it before M201. Frozen Unit 3 directory and checksum list unchanged.
2. **G3 tooling:** option (b) with explicit limitation. No SAST/secret/advisory scanner binary is installed locally (semgrep, gitleaks, trivy, syft, grype, osv-scanner, trufflehog, cyclonedx-npm all absent). G3 will use the existing dependency inventory (`docs/evidence/baseline-1/*`) plus scripted secret, no-network and no-real-data scans, and record exactly what was and was not tested. No tool download.
3. **Git preservation:** commit and push only to `claude/trusting-franklin-unl2o7`. No PR, merge, `main` change, release, deployment or activation.

## 8. Evidence classification of earlier activity

The 2026-10-03 pre-Unit-4 run of `pnpm verify:baseline` on `f712162` (which started PostgreSQL and Redis containers via Testcontainers) is **pre-Unit-4 baseline evidence only**. It does not satisfy G0 or G4 and consumed no Unit 4 authority. One Docker Hub rate-limit failure occurred on the first attempt (Redis image pull); the digest-pinned image was then pulled and the full run passed (46/46 tests).

## 9. G0 conclusion

All static readiness conditions in work order §11.1(1) and Rev-5 §2.4 / stop record items 1–5 are satisfied. No material baseline, ACL, role or port mismatch was found. Implementation may begin inside the work-order paths plus the Founder-approved M107 path. Actual role attributes, catalog rows, ACL/RLS and port composition remain G4 evidence.
