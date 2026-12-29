# Unit 7 — G0 Source-Readiness Record

**Status:** **G0 GREEN.** No source edit was made during G0. The §6 items have been dispositioned (§7).
**Date:** 2026-10-04
**Authority:** Founder U7-D1 (recorded verbatim, record SHA-256 `53efffba23a6dfed630ae0de40e85d160cbda0ff4bc3388a57e69a85bbafd51a`).
**Effective work order:** Unit 7 — Agent Gateway Work Order V1.0, 55,360 bytes, SHA-256 `a6d2a8b64ce06960ee887a11ed5cb8f579d32d68e116b0e782dbfeda7af7c13d` (received bytes re-hashed: exact).
**Git:** committed locally on the U7-D2 save-only branch `claude/unit7-agent-gateway` (no push).

## 1. Baseline (work order header, §7 G0)

| Check         | Expected                                   | Observed                                                                                     | Result |
| ------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------- | ------ |
| `main` commit | `eefe12b102c4d4d1ee1a626f532b548ed32a9dfe` | same (`origin/main`)                                                                         | PASS   |
| `main` tree   | `8edffbc57fa19244043eaf96b38a736e6968e694` | same                                                                                         | PASS   |
| Working tree  | clean, equal to `main`                     | clean; local tree `8edffbc5…` identical to `main` (checkout is the merged PR head `a6b8639`) | PASS   |

## 2. Predecessor fingerprints (§1.2), hashed from `main`

All 12 PASS: Unit 2 audit `1a92d591…7f66`; U4 M205 `374c5ff3…4641`; U5 M303 `fb9f89e2…a567`; U5 M304 `c7fe6873…c25f`; U6 M401 `a7fa9139…6b9e`; U6 M402 `6d96b064…1232`; U6 M403 `58c31f73…b2`; adapters `contracts.ts` `ea1694f6…0e18`; health `contracts.ts` `2485427a…d4d3`; `unit6-m403.ts` `acda886e…ad71`; frozen verifier `unit5-u6-foundation-verification.sql` `cbf9bd91…a0fb`; frozen spec `unit5-migration-catalog.spec.ts` `59e30077…2759`.

## 3. Governing controls (§1)

|   # | Control                                                | SHA-256                                                                                       | Result                                  |
| --: | ------------------------------------------------------ | --------------------------------------------------------------------------------------------- | --------------------------------------- |
|   1 | Founder Unit 7 directive (`pasted_content_9.txt`)      | `c7c19de8e2998935ddfd6fd95a62e6b91717298d56555dfd9584b45cec257ebf` (work order gives no hash) | Delivered in the control input set (§7) |
|   2 | Rev-5 Architecture Specification                       | `059363a3…795d`                                                                               | PASS (bytes held)                       |
|   3 | Rev-5 Contract/Acceptance Matrix                       | `75045ccc…18a6`                                                                               | PASS                                    |
|   4 | U6 M403 G5 Paired Closure                              | `feb489ec…1726`                                                                               | PASS                                    |
|   5 | U6 M403 G5 Architecture Disposition                    | `4a5a4c96…8aa7`                                                                               | PASS (delivered, §7)                    |
|   6 | Virtual GM Operating Brain v1.1                        | `4f121d8d…22c5`                                                                               | PASS (governing package rev3)           |
|   7 | Assurance Baseline / Canonical Safety Contract         | `83e1d6ef…200a`                                                                               | PASS                                    |
|   8 | Module and Service Boundary Map                        | `e2685efa…822e`                                                                               | PASS                                    |
|   9 | ByrdView / FreeByrd Boundary Integration Contract V1.2 | `70c90625…3b`                                                                                 | PASS (`.docx`)                          |
|  10 | Backend Stack ADR                                      | `b6398454…bf3c`                                                                               | PASS                                    |
|   — | U7 initial Assurance disposition                       | `ed2223fa…0560`                                                                               | PASS (delivered, §7)                    |
|   — | U7 F1–F3 delta Assurance disposition                   | `8bf538d6…3690`                                                                               | PASS (delivered, §7)                    |

## 4. Predecessor interfaces (§6.2)

| Interface                                   | Evidence on `main`                                                                                                           | Result |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------ |
| U5 delivery types, exact §5.3.1 field order | M303 lines 420–448: subscription, status, replay request; delivery fact; delivery row. Every field and order matches §5.3.1. | PASS   |
| U5 delivery functions                       | M303 lines 1192, 1264, 1315                                                                                                  | PASS   |
| Owner-only delivery ACL at the M304 point   | M304 contains no grant on any of the three delivery functions                                                                | PASS   |
| Unit 2 audit signature                      | `append_audit_event(uuid,uuid,uuid,uuid,text,text,uuid,text,text,uuid,uuid,text,text)`                                       | PASS   |
| Scope helpers                               | `require_uuid_setting(text)`, `optional_location_id()`, `assert_scope_context(text)` (Unit 2)                                | PASS   |

## 5. Collisions, role fixture, controls, toolchain, runtime

- No Unit 7 migration, verification, test, fixture or runner path exists. There are no references anywhere on `main` to `fb_agent_gateway*`, `fb_agent_grant_authority_runtime`, `fb_read_model_export_definer`, `freebyrd_agent_gateway_orchestration` or `fb_u7_`. The `tests/fixtures/unit7/u7_role_bootstrap.sql` role fixture is absent (§3.3).
- The module scaffold `packages/modules/agent-gateway-orchestration/{package.json,tsconfig.json,src/index.ts}` exists as the Baseline-1 boundary only (`BASELINE_1_BOUNDARY_ONLY`), as §3.2 anticipates.
- The product/messaging originals `SafeSpin24_Launch_Repository_V1.0.md` and `ShiftFree_Messaging_Repository.md` are not in the repository: unavailable, as §1.1 states. Disclosure: this executor's session tooling separately offers a "shiftfree-launch-repository" skill. It is not part of the repository or the shared corpus. It was not loaded or used, and no source will make a product or messaging claim.
- Toolchain: Node `v24.21.0`, pnpm `10.34.6`. Runtime: 0 engine processes, Docker socket absent; no active database, container or resource.
- No unauthorized predecessor privilege: on `main`, no grant names any Unit 7 role.

## 6. Items needing Founder disposition before G1

1. **Save route.** U7-D1 grants no Git route, so all G1–G3 source would exist only in this ephemeral workspace and could be lost. For Unit 6, U6-D2 approved a save-only branch (`claude/unit6-m403`). A U7-D2 save-only branch, e.g. `claude/unit7-agent-gateway`, is requested, or confirmation that work stays local-only.
2. **Development databases.** G2 requires executable local/synthetic tests. U7-D1 does not name disposable non-evidence development databases, which U6-D3 approved for Unit 6. A U7-D3 confirmation is requested (G3 remains engine-free; G4 stays separately controlled).
3. **Undelivered controls (informational).** The Founder directive (#1) and the three hash-bound dispositions are not in this workspace. G0 does not depend on their bytes. Delivering them lets the G1–G3 package bind them directly.

## 7. Founder dispositions (2026-10-04)

1. **U7-D2 — APPROVED:** "a save-only Git branch named claude/unit7-agent-gateway for Unit 7 G1–G3 implementation work. This authorizes saving/committing only within the accepted Unit 7 source envelope. It does not authorize push, PR, merge, release, deployment, activation, or changes to main or other refs." The branch was created locally from `main` `eefe12b`. Commits are local only: no push.
2. **U7-D3 — APPROVED:** "disposable local/synthetic development and test databases as required for Unit 7 through G2 and the accepted G1–G3 progression. No real/customer data, provider credentials, external provider effects, production resources, or persistent evidence environment is authorized. G3 remains database-free as specified, and G4 remains separately gated and unauthorized."
3. **Controls delivered:** `U7_Governing_Control_Input_Set_20261004.zip` (SHA-256 `68037abfb376be29d0ce40d3a11f7552d6a9826bad2b572ba8a17ae59adbd212`). It contains #1 (`c7c19de8…7ebf`), #5 (`4a5a4c96…8aa7`, exact), the initial disposition (`ed2223fa…0560`, exact; ACCEPT WITH NON-BLOCKING FINDINGS F1–F3) and the delta disposition (`8bf538d6…3690`, exact; ACCEPT, F1–F3 closed). Nothing in them adds a stop condition. F1–F3 are already incorporated in the effective work-order bytes.

G1 may begin under U7-D1, U7-D2 and U7-D3. G4 stays separately controlled.
