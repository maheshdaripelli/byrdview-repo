# Unit 4 Source-to-Requirement Traceability

Work order V2.0 APPROVED (`ac855212…1dded`) and Rev-5 (`ae655b7b…259f6`; Rev-5 controls on conflict). Test files: **U** `tests/unit/unit4-intent-digest-and-compositions.spec.ts`, **C** `tests/contract/unit4-port-and-schema-contracts.spec.ts`, **S** `tests/security/unit4-no-effect-boundary.spec.ts`, **E** `tests/integration/unit4-controlled-execution.spec.ts`, **A** `tests/integration/unit4-acl-rls-scope.spec.ts`, **M** `tests/integration/unit4-migration-catalog.spec.ts`. Integration suites (E, A, M) are G4 evidence; until G4 they are validated only by non-evidence development runs.

## Work order §10 acceptance families

| Family                            | Implementation                                                                                                            | Proof                                                                                                                                                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ActionIntent / atomic reservation | M201 types/root/snapshot; M205 `accept_authorized_action_intent_v1`; `computeIntentDigest`                                | E "composes exactly one reservation…", "denies missing, malformed…", "rolls back … injected Unit 2 failure", "DUPLICATE … CONFLICT", "refuses to adopt … backfilled", "location-scoped"; U digest tests                                         |
| Scope / RLS / ACL                 | FORCE RLS policies (M201–M204); exact grants (M205); context checks in every port                                         | A (all four tests in each block); M "exact Rev-5 M205/M107 catalog"; E "denies acceptance when … inactive … platform restriction"                                                                                                               |
| Recheck / revocation              | M205 `recheck_and_begin_simulated_attempt_v1`; M107                                                                       | E "U4 execution-time recheck and revocation" (scope, platform ACTIVE/UNKNOWN, configuration, approval/evidence/fallback revocation, health, NULL adapter, U6 reference, snapshot tamper, revision change, principal/token/lease/second recheck) |
| Worker / lease / recovery         | M203 inbox/claim/attempt/checkpoint; `claim_local_dispatch_v1`; `release_expired_local_claim_v1`; `apps/worker/src/unit4` | E "U4 worker lanes, leases, fencing and recovery" (lane head, claim race, token hash only, pre-attempt reclaim, post-attempt UNKNOWN, crash windows)                                                                                            |
| Adapter truth / no effect         | `apps/provider-action/src/unit4` (NULL default, private simulator); M204 truth constraints                                | E "maps every deterministic simulator class", "rejects a simulator result that claims provider … truth", "DUPLICATE … conflicting"; S no-network/SDK/credential/real-data scans and runtime guard; U simulator/composition tests                |
| Outcome / reconciliation          | M204 receipt/result/reconciliation; `record_simulator_result_v1`; `request_reconciliation_v1`                             | E "preserves reconciliation history, never reissues…" and simulator-class mapping (UNKNOWN ⇒ one request)                                                                                                                                       |
| Verification / handoff            | M204 handoff; `record_synthetic_verification_handoff_v1`; verification-reconciliation contracts                           | E "creates a synthetic verification handoff only from exact simulator evidence…"; A "rejects cross-action evidence objects"                                                                                                                     |
| Boundaries / evidence             | `apps/migration/src/unit4.ts` verifier/exporter; `db/verification/unit4-verification.sql`; data dictionary                | M manifest drift, Unit 2/3 verifiers, idempotent re-apply, pre/post catalog delta whitelist, role-precondition fail-stops; S frozen bytes, SQL boundary, containment; E audit-chain verification                                                |

## Rev-5 Unit 4 bindings

| Rev-5 item                                        | Implementation                                                      | Proof                                                         |
| ------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------- |
| §3.2.1(1) controlled role fixture, M201 assertion | `tests/fixtures/unit4/u4-role-bootstrap.sql`; M201 DO block         | M "fails before M107 DDL … wrong membership"                  |
| §3.2.1(2) final ownership; temporary CREATE       | M205 GRANT/REVOKE CREATE + `SET ROLE`                               | M catalog verifier (owner, USAGE=true, CREATE=false)          |
| §3.2.1(3) D1 surface only                         | M205 grants                                                         | M `d1d2Surface` exact map; S SQL body scan                    |
| §3.2.1(3) D2 via M107 only                        | `db/migrations/unit3-additive/202610010107_…sql`                    | M M107 owner/EXECUTE matrix; A runtime denial of M107         |
| §3.2.1(4) relation access                         | M205 table grants                                                   | M per-table definer privilege check; A direct DML denial      |
| §3.2.1(5) exactly seven ports                     | M205                                                                | C port/runtime matrix; M function contract and overload count |
| §3.2.1(6) assertion set                           | M205 DO block; `verifyUnit4DatabaseCatalog`                         | M                                                             |
| §3.2.2 current-fact failure rule                  | recheck M107 call with BLOCKED/UNKNOWN mapping; U6 reference blocks | E recheck family                                              |
| §3.3 lifecycle vocabulary and truth               | M202 catalog and transition constraint                              | C vocabulary/lane/result-state checks; E state assertions     |
| §3.4 transport/lease/recovery                     | M203; claim/release ports                                           | E worker family                                               |
| §3.5 adapter boundary                             | provider-action unit4                                               | S, U, E                                                       |
| §4.3 scope-spine FK rule                          | M201/M203 FKs                                                       | M pre/post delta (no frozen row changed)                      |
| §4.5.1 one audit per consequential write          | `append_audit_event` in every write path                            | E "keeps every tenant audit chain verifiable…"                |
| §4.5.2 M107 literal interface                     | M107 type/function/ACL                                              | M, C, E (acceptance and recheck BLOCKED/UNKNOWN paths)        |

## Founder decisions applied (2026-10-03)

M107 placement (`db/migrations/unit3-additive`, applied and hash-checked by the U4 runner); G3 option (b) with recorded limitation; branch-only preservation push; option (a) non-evidence development runs. See `docs/source-control/unit4-g0-readiness-record.md` and `docs/evidence/unit4-g1-g3-gate-record.md`.

## Architecture §6 disposition (2026-10-03)

Corrections for items 5, 6 and 7 and the evidence for items 1–4 and 8–10 are mapped in `docs/source-control/unit4-section6-correction-record.md`. The additional suite **X** = `tests/integration/unit4-section6-evidence.spec.ts`.
