# Unit 4 §6 Bounded Architecture Review Request — 10 Implementation Interpretations

**Requested by:** Founder, 2026-10-03. **Status: G4 ON HOLD** until this review is returned. The official single-use G4 run has not been invoked.
**Scope (bounded):** these 10 items only, against the approved Unit 4 work order V2.0 (`ac855212…1dded`) and Rev-5 (`ae655b7b…259f6`; Rev-5 controls on conflict). G0–G3 are not reopened; this is not a broader Unit 4 review.
**Source under review:** branch `claude/trusting-franklin-unl2o7`, gate commit `f8f460a2f91edfb4b70ae740fd3ab745bb4197da` (record commit `d6d0361`). Migration hashes are in `docs/evidence/unit4-g1-g3-gate-record.md` §1.
**Answer requested per item:** `CONSISTENT` with the governing architecture, or `CORRECTION/CLARIFICATION REQUIRED BEFORE G4` (with the required direction).

The Baseline-1 `testcontainers` inventory discrepancy (inventory 10.28.0 vs frozen lockfile 12.2.0) remains recorded and unchanged; no action is proposed unless Architecture identifies it as material.

---

## 1. Sealed local-simulator profile digests

- **Governing text:** Rev-5 §4.5.2 (`LOCAL_SYNTHETIC_ELIGIBLE` requires "exact required local capability/recheck profile digests"); §3.2.2 (a sealed local-simulator ActionIntent "names the U4-owned local fixture profile").
- **Gap:** neither document names the source or value of those digests.
- **Implementation:** fixed profile code `U4_LOCAL_SIMULATOR_SEALED_V1`; capability digest = SHA-256(`freebyrd.u4.local-simulator.capability-profile/1`); recheck digest = SHA-256(`freebyrd.u4.local-simulator.recheck-profile/1`). M107 and the U4 accept port compare against these literals; any other value is `BLOCKED/CAPABILITY_PROFILE_UNSUPPORTED` (M107) or `FB_U4_CAPABILITY_PROFILE_UNSUPPORTED` (accept).
- **Where:** M107 step 8; M205 `accept_authorized_action_intent_v1`; `packages/modules/action-ledger-delivery/src/unit4/digest.ts` (`U4_SEALED_PROFILE`).

## 2. M107 assignment requirement and authority code

- **Governing text:** Rev-5 §4.5.2 ("calls … `assert_active_assignment_v1` when an assignment is supplied"; eligibility requires "currently effective synthetic assignment when required").
- **Gap:** "when required" is not defined; `assert_active_assignment_v1` takes an authority code that M107's literal request type does not carry.
- **Implementation:** an assignment is **always** required for `LOCAL_SYNTHETIC_ELIGIBLE` (absent ⇒ `BLOCKED/ASSIGNMENT_REQUIRED`), and it must equal the policy decision's assignment. It is checked with fixed authority code `OWNER_EFFECTIVE_STATE`, the code M105 itself uses for the same port. Status mapping: `ACTIVE_SYNTHETIC`, `EXPIRED`, `REVOKED`, `UNKNOWN` from the frozen port's error codes.
- **Where:** M107 steps 4 and 8.

## 3. Current-fact check also at acceptance

- **Governing text:** Rev-5 §3.2.2 and §4.4 frame M107 as the execution-time recheck read. Work order §10 requires "missing/malformed/**stale**/wrong-scope … inputs deny without U4 or Unit 2 write".
- **Implementation:** `accept_authorized_action_intent_v1` also calls M107 before reserving. A non-eligible fact raises `FB_U4_ACCEPT_BLOCKED:<reason>` with no U4, Unit 2, audit or outbox write. The execution-time recheck still re-reads M107 independently; acceptance never substitutes for it.
- **Effect:** stricter than a recheck-only reading; it uses the same sole M107 grant (no added privilege).

## 4. Causal-lane definition

- **Governing text:** work order §7 ("Tenant-qualified normalized-consequence/action lane only. There is no global or tenant-wide FIFO claim.").
- **Gap:** the frozen Unit 2 port allows only one reservation per (tenant, location, consequence key, action kind), so a lane keyed by consequence + action has at most one action and ordering would be unobservable.
- **Implementation:** lane key = tenant + location (or `TENANT`) + normalized-consequence key, with no action code. Two closed synthetic action codes (`U4_SYNTHETIC_LOCAL_ACTION`, `U4_SYNTHETIC_LOCAL_FOLLOW_UP`) may share a lane. The head is the earliest inbox entry; a predecessor in `RESERVED`, `DISPATCH_ELIGIBLE`, `ATTEMPTED`, `PENDING` or `UNKNOWN` keeps the lane closed (UNKNOWN blocks successors).
- **Where:** M201 `lane_key`; M202 `is_lane_open`; M205 `claim_local_dispatch_v1`.

## 5. Replay provenance without an audit event

- **Governing text:** work order §5 (M203 append-only `action_replay_reference`) and §10 (identical/concurrent/replay inputs produce "one surviving action/reservation/**audit**/outbox"); Rev-5 §4.5.1 (one canonical audit per consequential transition).
- **Implementation:** an identical replay returns `DUPLICATE` and writes one `action_replay_reference` row (unique per action and correlation; a further replay inserts nothing). It writes **no** audit event, reservation, outbox or state change. The replay row is classified as non-consequential provenance, since it changes no state.

## 6. UNKNOWN_HOLD semantics

- **Governing text:** work order §6.3 (recheck outcomes are only `ALLOW_LOCAL_SIMULATOR`, `BLOCKED`, `UNKNOWN_HOLD`); Rev-5 §3.4.
- **Gap:** what happens to the action and claim after `UNKNOWN_HOLD` is not specified.
- **Implementation:** used only when M107 returns `UNKNOWN` (unknown or non-current platform truth). The recheck row is recorded and the claim set to `HELD`; the action stays `DISPATCH_ELIGIBLE` with no attempt and no simulator invocation. A later claim gets a new generation and must recheck afresh; the held token is fenced out. `BLOCKED` is terminal for that action.

## 7. Harness-controlled synthetic health and revocation inputs

- **Governing text:** work order §6.3 (recheck covers "approval/cap/evidence/fallback facts, synthetic capability/health fixture"); §10 ("all mutation/clock/profile fixtures are controlled by the harness, never runtime input").
- **Gap:** no Unit 4 source of synthetic health or of approval/cap/evidence/fallback revocation exists in V1.
- **Implementation:** the provider-action recheck request carries `synthetic_health_digest` (must equal SHA-256(`freebyrd.u4.local-simulator.health/HEALTHY/1`) or the result is `BLOCKED/SYNTHETIC_HEALTH_UNAVAILABLE`) and `synthetic_revocation_hashes` (any match with an intent reference ⇒ `BLOCKED/REFERENCE_REVOKED`). Both inputs can only block, never allow. In tests the harness supplies them.
- **Disclosure:** structurally these are fields of the `fb_provider_action_runtime` request type, so a runtime caller, not only the harness, supplies them. Please confirm this restrictive-only runtime-carried fixture is acceptable, or direct an alternative.

## 8. Privileges narrower than Rev-5 permits

- **Governing text:** Rev-5 §3.2.1(4) permits the definer `SELECT, INSERT, UPDATE` on "current action state, inbox, claim and producer/consumer checkpoint rows".
- **Implementation:** the inbox is insert-only for the definer (`SELECT, INSERT`); `UPDATE` is granted only on `action_state_current`, `action_delivery_claim` and `action_consumer_checkpoint`. Claim selection therefore row-locks the action-state row (`FOR UPDATE OF` state, `SKIP LOCKED`) rather than the inbox row. A development run showed that locking the inbox row would require UPDATE on it.

## 9. Scope-spine foreign keys

- **Governing text:** Rev-5 §4.3 (new relations may reference only `tenant`, `location`, `principal`, declared from the new relation only, `ON UPDATE RESTRICT ON DELETE RESTRICT`; "no frozen relation, key, index, RLS policy or ACL is altered"; applies "throughout Units 4–9"). Work order §5.1 says no physical FK on a frozen Unit 2/3 object.
- **Implementation:** applying Rev-5 precedence, `controlled_action` declares FKs to tenant, (tenant, location) and (tenant, actor principal), and `action_consumer_checkpoint` declares one to tenant. All other cross-unit references are typed IDs or digests, and no frozen relation's key, index, policy or ACL changes (verified by the pre/post catalog delta).
- **Disclosure:** PostgreSQL implements every FK with internal referential-integrity triggers created on the **referenced** (frozen) tables `freebyrd_tenant_location.tenant`, `freebyrd_tenant_location.location` and `freebyrd_identity_scope.principal` (`pg_trigger` rows). Rev-5's "not altered" list does not mention triggers, and the catalog export does not include triggers. Please confirm these system-generated RI triggers are within Rev-5 §4.3, or direct removal of the FKs in favour of typed-reference-only scope.

## 10. Reserved but unreachable vocabulary

- **Governing text:** work order §6.2 fixes a 12-state vocabulary including `CANCELLED` and `EXPIRED`.
- **Implementation:** both states exist in the migration-owned catalog as restrictive terminal states, but no V1 port and no allowed transition produces them (the work order defines no cancellation or expiry port). The catalog describes them as "Reserved vocabulary; no V1 U4 port produces it."

---

**Response format requested:** a table of items 1–10, each `CONSISTENT` or `CORRECTION/CLARIFICATION REQUIRED BEFORE G4` with direction. On return, any correction is applied and re-verified through G1–G3 (with non-evidence dev runs) before G4 is requested again.
