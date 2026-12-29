# Unit 5 / U6 Foundation — G0 Source-Readiness Record

**Record date:** 2026-10-04  
**Gate:** U5-G0 — source readiness / predecessor proof / runtime absence  
**Result:** **PASS — source readiness established; no implementation source was edited during G0.**  
**Scope:** Exact U5-D1-approved U5 M301–M304 plus U6 M401–M402 envelope only.  
**Git route:** **U5-D2 RESERVED.** No branch was created, no push/PR/merge was attempted, and no Git route is implied by this record.

## 1. Founder source-effectivity binding

Founder approved U5-D1 for the exact Unit 5 / U6-foundation work order:

- Work order: `FreeByrd_Backend_Unit_5_U5_U6_Foundation_Work_Order_V1.0_REVIEW_ONLY.md`
- SHA-256: `788f0283a41d4af92746a9f6ee5cb9e2e003678c6bbdc8917249ec4233b1cbab`
- Scope: U5 M301 → U6 M401 → U6 M402 → U5 M302 → U5 M303 → U5 M304.
- G4: exactly one future local/synthetic disposable validation, only after G1–G3 pass.
- Unchanged exclusions: no provider, credential, network runtime, real data/effect, activation, deployment, push, PR, merge, or path outside the approved envelope.

The independently accepted closure disposition is preserved in the private Drive root as file ID `1ZLxbTm9DuaIu1GumUa7ZHGDRt3zldBDV`, SHA-256 `c9d0e85332d6e4237bee4a5739e27ef2e9d47c6ef8c1e4bb4d43dc98f1206319`.

## 2. Exact baseline

| Check                                  | Observed value                                                       | Result   |
| -------------------------------------- | -------------------------------------------------------------------- | -------- |
| Fresh local checkout                   | `/home/ubuntu/work/freebyrd-backend-u5-g0-20261004`                  | PASS     |
| Repository                             | `Connoriv/freebyrd-backend`                                          | PASS     |
| Checked-out branch                     | `main`                                                               | PASS     |
| HEAD                                   | `cb07288e026011facedb34db6e6cd56f0cd13249`                           | PASS     |
| Tree                                   | `70b3695bbe5f6412bad29192f0d8bbb9c557d159`                           | Recorded |
| Worktree before this controlled record | clean                                                                | PASS     |
| Lock SHA-256                           | `2a8c3dd8fd2c96156d41ad0a35248c44365f6c3d5ff6b293a9e0e0bfbabe15c5`   | PASS     |
| Unit 4 merge state                     | `cb07288` — `Merge Unit 4: controlled execution / action layer (#4)` | PASS     |

## 3. Governing-input hash binding

| Governing input                         | SHA-256                                                            | Shared-corpus verification |
| --------------------------------------- | ------------------------------------------------------------------ | -------------------------- |
| Rev-5 architecture specification        | `059363a3b56dc97173014174ab1c6dae3e9171c1db20ed32947d5755808d795d` | PASS                       |
| Rev-5 contract and acceptance matrix    | `75045ccc46a34e4dab608fd1195963f74cdbe41b7241b71844a5f8d577f418a6` | PASS                       |
| Unit 4 G4 independent Assurance review  | `bf55a7503a313094b3a248a4592493cf8ebead1a14497a6e59303d0394d0f7ad` | PASS                       |
| Unit 2 work order                       | `25ede6ee03dde7783dcaf8abe6b291b4a89cb409cb245fb88da0ea87467aa0f7` | PASS                       |
| Unit 3 source-effectivity successor     | `d73da4659ab5901059b054877a2f7de5e90591e5277fa9c39c0c2416c08ec8db` | PASS                       |
| Unit 3 S3-106 amendment                 | `ea9e6a247d12fb5529491cb01070f7b8ff60e7959a6c1fd992439f4d8a852b22` | PASS                       |
| Assurance baseline                      | `83e1d6ef207d3423b3fe1651cf9cd86e365747abf47c6f2939f173983260200a` | PASS                       |
| Risk-proportionate governance amendment | `ba0057872190b5a656bab415924396992a58e0912840450ad1eb31ced5a36967` | PASS                       |

## 4. Frozen predecessors and allowed boundary

- The current target contains the accepted Unit 2 M001–M004, Unit 3 M101–M107, Unit 4 M201–M205, `apps/migration/src/unit3.ts`, `apps/migration/src/unit4.ts`, relevant Unit 3/4 modules, and the frozen lockfile.
- A hash manifest of 31 frozen Unit 1–4/lock paths was captured during G0: SHA-256 `82be61b422e448a236a2786b687009a046d505c37244898557098e2f7bda4099`.
- No U5 M301–M304 or U6 M401–M402 migration path exists at baseline; no U5/U6 role, schema, function, composite-type, or migration-number collision was found.
- Existing permitted entrypoints were baseline-hashed before any future additive export/runner registration. The missing `db/migrations/unit5` and `db/migrations/unit6` directories are expected additive paths, not defects.

## 5. Scope and composition checks

| Requirement                     | Evidence                                                                                                                                              | Result |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| U5-S02 setting-only scope basis | Frozen M002 defines `require_uuid_setting`, `optional_location_id`, `assert_scope_context`; U5 will receive only these exact helper EXECUTEs.         | PASS   |
| Table-backed helper exclusion   | `visible_location_for_context`, `assert_visible_location`, and `assert_visible_principal` remain excluded; no predecessor table SELECT is authorized. | PASS   |
| U5-S03 U6 binding dependency    | U6 M402 binding-read surface is absent at baseline and available only as the approved additive migration; no guessed non-adapter binding exists.      | PASS   |
| Frozen audit composition        | M003 retains `append_audit_event(...)` as the canonical predecessor audit port; future grants must remain exact and no table DML is permitted.        | PASS   |
| Unit 4 D2 prerequisite          | Frozen Unit 3-additive M107 `read_current_u4_recheck_fact_v1` is present and Unit 4 catalog checks bind it to the action-ledger definer only.         | PASS   |

## 6. Runtime and toolchain inventory

| Item                    | Observed state                                                                                                    | G0 treatment                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Node                    | `/home/ubuntu/.nvm/versions/node/v24.21.0/bin/node` reports `v24.21.0`                                            | Required toolchain available                                                            |
| pnpm                    | Node-24-local pnpm reports `10.34.6`                                                                              | Required toolchain available                                                            |
| Default shell Node/pnpm | Node `v22.13.0`, pnpm `11.25.0`                                                                                   | Must not be used; all later commands must select Node 24.21.0 / pnpm 10.34.6 explicitly |
| Vitest                  | not installed in the fresh checkout before frozen local install                                                   | Recorded; no test run attempted                                                         |
| Docker                  | Docker client `27.5.1`; no socket/daemon                                                                          | Recorded; no engine use attempted                                                       |
| PostgreSQL client       | absent                                                                                                            | Recorded; G4 requires the pinned disposable container route, not a host database        |
| Validation resources    | no Postgres, Redis, Testcontainers, Ryuk, Docker container, volume, or network from a validation run              | PASS                                                                                    |
| Listeners/processes     | no project worker, watcher, provider process, or validation listener; only Sandbox platform services were present | PASS                                                                                    |

The unavailable Docker daemon, absent local image cache and fresh-checkout dependency absence do **not** consume G4 and do not authorize any network, image pull, or engine start. They are recorded environmental prerequisites for later G2/G4 handling under the work order’s fail-stop rules.

## 7. G0 disposition and next boundary

U5-G0 is complete and establishes the exact clean baseline and source boundary required for the U5-D1-approved local implementation envelope. This record itself is an authorized `docs/evidence/unit5-*` controlled record; it does not alter product source, migrations, role/ACL behavior, dependencies, lockfile, configuration, or Git state.

Per §10.1, G0 now stops and reports. Any subsequent work must remain inside §6, use Node `v24.21.0` and pnpm `10.34.6`, preserve U5-D2’s no-branch/no-push/no-PR/no-merge hold, and stop on a G1–G3 discrepancy before any G4 attempt.
