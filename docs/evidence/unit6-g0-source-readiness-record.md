# Unit 6 M403 — G0 Source-Readiness Record

**Status:** **G0 GREEN on rerun (§8).** The first run stopped on one predecessor-hash mismatch (§3); the accepted erratum resolves it. No source edit was made before the green rerun.
**Date:** 2026-10-04
**Authority:** Founder U6-D1 source-effectivity record (handoff package `13e0e848…`, SHA-256 `60080ed47ae613473ddc9ad2e2e019cb93385a670561d96bcb781e07a43b77d5`, 149,047 bytes; 16/16 members verified against `SHA256SUMS.non-self-listed`).
**Effective artifacts:** M403 Work Order V1.0 `86ecfa21fcbd702e38e20eb7da87100a2f040ac8e1e6746470f33181196d6263` (56,627 bytes) and Composition/Atomicity Ruling `d81a472c41fc1175a792d6c323e0da7512b30144c3613f23831f379b905c6390` (10,153 bytes). Both match U6-D1 exactly.
**Git:** saved on the Founder-approved save-only branch `claude/unit6-m403` (see §7). No PR, merge, tag or other ref.

## 1. Baseline (work order §1.1)

| Check         | Expected                                   | Observed                                       | Result |
| ------------- | ------------------------------------------ | ---------------------------------------------- | ------ |
| `main` commit | `efcb5d784185d42e29bc34e91e8b0f8862be86fe` | same (checked out detached from `origin/main`) | PASS   |
| Tree          | `5aa4c0354c395149449e48594d20a2173ebfbc6f` | same                                           | PASS   |
| Working tree  | clean                                      | clean                                          | PASS   |

## 2. Governing controls (work order §1.1)

| Control                           | Expected SHA-256 | Result                                                                                  |
| --------------------------------- | ---------------- | --------------------------------------------------------------------------------------- |
| U5/U6 Foundation Work Order       | `788f0283…cbab`  | PASS                                                                                    |
| Unit 5 G4 Assurance disposition   | `7c650f77…22ef`  | PASS                                                                                    |
| Unit 5 G5 closure record          | `c0652f63…e3b2`  | PASS (packaged as `FreeByrd_Backend_Unit_5_G5_Architecture_Review_Request_20261004.md`) |
| Units 4–9 specification Rev-5     | `059363a3…795d`  | PASS                                                                                    |
| Units 4–9 matrix Rev-5            | `75045ccc…18a6`  | PASS                                                                                    |
| M403 composition/atomicity ruling | `d81a472c…6390`  | PASS                                                                                    |
| Safety/Assurance baseline         | `83e1d6ef…200a`  | PASS                                                                                    |

## 3. Predecessor bytes — STOP

| File                                                                          | Work order SHA-256                                                         | Observed on `main`                                                         | Result                          |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------- |
| `db/migrations/unit6/202610010401_unit6_connection_capability_credential.sql` | `a7fa9139…6b9e`                                                            | identical                                                                  | PASS                            |
| `db/migrations/unit6/202610010402_unit6_crosswalk_ingress_cursor.sql`         | `6d96b064…1232`                                                            | identical                                                                  | PASS                            |
| `apps/migration/src/unit6.ts`                                                 | `f3eb191ecd2e58a92161c1b557047f3`**`f4b`**`39c42fb63470544af18daafbf527f0` | `f3eb191ecd2e58a92161c1b557047f3`**`bfb`**`39c42fb63470544af18daafbf527f0` | **MISMATCH (2 hex characters)** |

Analysis (for disposition; not a self-correction): `apps/migration/src/unit6.ts` has exactly one committed version in the repository history (introduced in `fe21f85`, unchanged through the merge `efcb5d7`). Its hash is the observed value, which is also the value bound in the accepted Unit 5 G1–G3 package. No byte of the file has ever produced the work-order value. This is consistent with a transcription error in the work order, but under work order §9 a predecessor-hash mismatch is a stop condition, and the work order is a governing document I cannot amend. Disposition needed: an Architecture/Assurance correction of the work-order hash (or confirmation that the observed bytes are the intended predecessor) with a matching Founder record.

Other predecessor hashes recorded for reference: `db/schema/unit6-foundation-migration-checksums.json` `bee48d33…040e`; M301–M304 identical to the Unit 5 accepted hashes; `pnpm-lock.yaml` `2a8c3dd8…15c5` (frozen).

## 4. Predecessor interfaces (work order §2.1)

| Interface                                                                                              | Evidence in `main` source                                                              | Result |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | ------ |
| N2 `read_provider_connection_lifecycle_fact_v1`, sole non-owner grantee `fb_provider_adapters_definer` | M401 lines 414, 825–826                                                                | PASS   |
| U5 `capture_raw_ingress_v1` EXECUTE + schema/type USAGE to `fb_provider_adapters_definer` (M304)       | M304 lines 24, 26, 35; asserted roster line 73                                         | PASS   |
| Scope helpers and `append_audit_event` granted to U6 definers                                          | M401 lines 386–389                                                                     | PASS   |
| `adapter_registry` readable only by the adapters definer (FORCE RLS policy)                            | M401 lines 307, 402                                                                    | PASS   |
| M402 `adapter_source_observation` state check (to stay unchanged)                                      | M402 line 154: `('CAPTURED','SUBMITTED_TO_U5','DUPLICATE','QUARANTINED','RESTRICTED')` | PASS   |
| U4 future U6 reference slot                                                                            | M201 `u6_capability_reference_id` / `_digest` (lines 125–126, 291–292)                 | PASS   |

## 5. Collisions, runtime absence and tools

- No existing M403 path from work order §3.1 (all absent).
- No existing object named `record_adapter_inbound_verification_v1`, `submit_adapter_read_result_v1`, `record_reconciliation_readback_v1`, `read_u4_restrictive_capability_fact_v1`, `read_adapter_registry_fact_v1`, `fb_u6_u4_capability_fact_read_request_v1` or `freebyrd_unit6_m403_migrations`.
- No database/container/test runtime: `dockerd`/`containerd`/`postgres`/`redis-server` absent; no listener on 5432/55433/6379; no Vitest/Testcontainers process.
- Tools: Node `v24.21.0`, pnpm `10.34.6`, Vitest `4.1.11`, Docker client `29.6.2` (daemon stopped). Cached images (from the Unit 5 G4 inventory, daemon not started for G0): `postgres@sha256:639ab7ce…b652` (17.11), `redis@sha256:976ab0f0…68c8`, `testcontainers/ryuk:0.14.0`, and unrelated `postgres:17`.

## 6. Items needing Founder disposition before G1

1. **Predecessor-hash mismatch (§3)** — a corrected or confirmed `unit6.ts` hash.
2. **No save route for source work.** U6-D1 holds every Git write, so G1–G3 work would exist only in this temporary workspace and could be lost. Unit 5 used a save-only branch (U5-D2). A named U6-D2 save-only branch (work order §9 anticipates one) is requested, or confirmation that work stays local-only.
3. **Non-evidence development database runs.** The Unit 5 confirmation of the Unit 4 option (a) practice was given for Unit 5. Confirmation is requested that the same bounded throwaway local/synthetic dev-database practice applies to M403 G1–G3 (G3 itself stays engine-free; G4 stays separately authorized).

## 7. Founder dispositions (2026-10-04)

1. **Predecessor hash:** Architecture (Manus Architect) is correcting the `apps/migration/src/unit6.ts` hash in the work order. G0 remains stopped until the corrected work order is received. Because U6-D1 binds the work order by its exact SHA-256 (`86ecfa21…6263`), the corrected work order will carry a new hash and needs its own Founder effectivity record before G0 can be re-run against it.
2. **Save-only branch (U6-D2):** approved "just as with Unit 5". Route: create and push only to `claude/unit6-m403`, branched from `main` `efcb5d78…`. No PR, merge, tag, release, deployment, activation, `main` push or other ref.
3. **Development databases:** disposable local/synthetic development databases are approved through G3. They are non-evidence, do not consume or substitute for the separately authorized G4, and G3 itself remains engine-free.

## 8. G0 rerun after the accepted erratum (2026-10-04)

**Erratum basis.** Founder instruction "UNIT 6 M403 — ERRATUM CLEARED / RERUN G0" and the confined Assurance delta confirmation (`Unit 6 M403 G0 Predecessor-Fingerprint Erratum — Confined Assurance Delta Confirmation`, 4,127 bytes, SHA-256 `cdc33b43d216316422a51d1fe7e00821a706b0ad6192c563573effe122f373e6`, disposition CONFIRMED). The confirmation cites the erratum record (`bffe62df…5dc9`, 3,957 bytes) and the Founder acknowledgment (`8922b738…da21`, 2,261 bytes); those two files were not delivered to this workspace and are bound here by the hashes the confirmation states. The effective work order (`86ecfa21…6263`) and ruling (`d81a472c…6390`) are unchanged. The only change is the reading of the `apps/migration/src/unit6.ts` predecessor fingerprint as `f3eb191ecd2e58a92161c1b557047f3bfb39c42fb63470544af18daafbf527f0`. The confirmation is filed beside the unchanged handoff package as a supplement.

**Result:** 32 assertions, 32 PASS, 0 FAIL (log SHA-256 `bb1c780551501f00fe795d79a955c4598f1cba38f3599fe29ef96993781faa36`).

| Group              | Assertions                                                                                                                                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Baseline           | `main` `efcb5d78…` and tree `5aa4c035…` exact; branch `claude/unit6-m403` differs from `main` only by this record                                                                                                                                                                                |
| Predecessor bytes  | M401 `a7fa9139…`, M402 `6d96b064…`, `unit6.ts` `f3eb191e…3bfb…` (per erratum), foundation manifest `bee48d33…`, lockfile `2a8c3dd8…`                                                                                                                                                             |
| Governing controls | work order, ruling, U5/U6 work order, U5 G4 disposition, U5 G5 closure record, Rev-5 specification and matrix, safety baseline: all exact                                                                                                                                                        |
| Interfaces         | N2 function and sole adapters-definer grant; M304 capture EXECUTE, schema USAGE and envelope-type USAGE to the adapters definer; scope helpers and audit append to both U6 definers; adapters-only registry policy; unchanged M402 observation-state check; U4 `u6_capability_reference_id` slot |
| Collisions         | no M403 object name and no M403 path exists                                                                                                                                                                                                                                                      |
| Runtime            | no engine process, no DB listener                                                                                                                                                                                                                                                                |
| Toolchain          | Node `v24.21.0`, pnpm `10.34.6`, Vitest `4.1.11`, Docker client `29.6.2`                                                                                                                                                                                                                         |

G1 may begin under U6-D1 (envelope), U6-D2 (save-only `claude/unit6-m403`) and U6-D3 (non-evidence dev databases through G3). G4 stays separately controlled.
