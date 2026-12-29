# Unit 8 migration-readiness data dictionary (M601–M603)

Scope: `LOCAL_SYNTHETIC` evidence only. Unit 8 never imports, reads, transforms or writes real source data, never writes a predecessor or product target, never makes a Unit 7 route available, and never treats `READY` as activation. Schema `freebyrd_migration_readiness` and every relation/type are owned by `fb_migration`; every relation is `ENABLE` + `FORCE ROW LEVEL SECURITY`, `PUBLIC`-revoked, with no sequence, view, trigger or rule. Retention for every row is `PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION`. Only scope-spine foreign keys reach Unit 2 (`tenant`, `location`, `principal`), on `source_inventory` and `migration_rehearsal_run`.

## 1. Roles (fixture `tests/fixtures/unit8/u8_role_bootstrap.sql`)

All four are `NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS` with no credential. The only memberships are `fb_migration` → each definer, `SET TRUE, INHERIT FALSE, ADMIN FALSE`.

| Role                                        | Kind      | Privileges                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fb_migration_readiness_definer`            | definer   | Owns the seven public ports. Predecessor set: `freebyrd_control` `USAGE` + `require_uuid_setting`/`optional_location_id`/`assert_scope_context` `EXECUTE`; `freebyrd_evidence_audit` `USAGE` + `append_audit_event` `EXECUTE` (six entries). `EXECUTE` on the sealed target reader. Relation roster per §4 below. |
| `fb_migration_rehearsal_target_definer`     | definer   | Owns the sealed target reader. U8 schema `USAGE`, reader request-type `USAGE`, `SELECT` on `synthetic_rehearsal_target_status` only. No predecessor grant of any kind.                                                                                                                                            |
| `fb_migration_readiness_runtime`            | runtime   | `EXECUTE` on `register_source_inventory_v1`, `register_field_mapping_v1`, `start_synthetic_rehearsal_v1`, `advance_rehearsal_checkpoint_v1`, `record_reconciliation_result_v1`; schema/type `USAGE` to build those requests. No relation privilege.                                                               |
| `fb_migration_readiness_recovery_authority` | authority | `EXECUTE` on `record_migration_recovery_plan_v1`; schema/type `USAGE`. No relation privilege.                                                                                                                                                                                                                     |

`read_migration_readiness_v1` has no present non-owner grantee; `fb_read_model_export_definer` (Unit 9) is not created.

## 2. Relations

| Relation                            | Migration       | Purpose                                                                                                                                                                                   |
| ----------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unit8_migration_metadata`          | M601            | Unit 8 register: exactly M601/M602/M603; owner-only policy; no non-owner privilege.                                                                                                       |
| `source_inventory`                  | M601            | Metadata-only source declaration (`TBD`/`PENDING`/`BLOCKED`/`NOT_APPLICABLE`). Unknown owner/contract/access/profile can never be `PENDING` (CHECK). No locator, credential or sample.    |
| `source_entity_inventory`           | M601            | Entity/schema/key-strategy/profile digests (`INVENTORIED`/`PROFILED`/`BLOCKED`). Only `current_assessment_id`, `current_assessment_version`, `changed_at_utc` move, with a version fence. |
| `field_mapping`                     | M601            | Append-only typed mapping revisions (`DRAFT`/`VALIDATED`/`REVOKED`); explicit null/default/unknown treatment (CHECKs); a revocation is a new revision.                                    |
| `mapping_crosswalk_rule`            | M601            | Declarative crosswalk rule; `UNRESOLVED` is `BLOCKED`; never a U6 external identity binding.                                                                                              |
| `retention_classification`          | M601            | Classification declaration only; declared retention is fixed to the preserve code; legal hold `UNKNOWN`/`PENDING`; never a deletion.                                                      |
| `rehearsal_target_registry`         | M602 (row M603) | Literal one-row registry `U8_LOCAL_SYNTHETIC_REHEARSAL_STATUS`; every column CHECK-pinned; created empty in M602, its row inserted by `fb_migration` in M603.                             |
| `synthetic_rehearsal_target_status` | M602            | Fixture-only `LOCAL_SYNTHETIC` target status (`CONFIRMED`/`REJECTED`/`UNKNOWN`/`REVOKED`); seeded by the disposable bootstrap only; read only by the sealed reader.                       |
| `migration_rehearsal_run`           | M602            | `LOCAL_SYNTHETIC` run (`PLANNED`→…→`COMPLETED`, `FAILED`→`RECOVERY_REQUIRED`); unique tenant/key and tenant/scope/plan digest.                                                            |
| `migration_checkpoint`              | M602            | `PENDING`→`APPLIED`→`RECONCILED`, `BLOCKED`; unique run/partition/sequence; `APPLIED` requires target evidence.                                                                           |
| `migration_checkpoint_event`        | M602            | Append-only event ledger for every run, checkpoint and recovery-plan edge (from/to state and version, request digest, audit).                                                             |
| `migration_gap`                     | M602            | Append-only gap evidence; target reasons are the closed §5.3 set, reconciliation reasons `U8_RECONCILIATION_MISMATCH`/`U8_RECONCILIATION_UNKNOWN`.                                        |
| `migration_reconciliation_result`   | M602            | Append-only reconciliation evidence (`MATCH`/`MISMATCH`/`UNKNOWN`/`NOT_APPLICABLE`); `MATCH` CHECK-bound to equal counts/digests.                                                         |
| `migration_recovery_plan`           | M602            | Forward-only recovery evidence (`PROPOSED`/`EVIDENCED`/`EXECUTED`/`REJECTED`; `FORWARD_FIX`/`REPLAY_FROM_CHECKPOINT`/`ABANDON_SYNTHETIC_RUN`).                                            |
| `migration_readiness_assessment`    | M602            | Append-only readiness assessment; closed §4.1 edges are a CHECK; `READY` requires the complete eight-bit evidence bitmap.                                                                 |

## 3. Callables

All are `SECURITY DEFINER`, PL/pgSQL, one composite `IN`, no default/variadic/overload/alias, `PUBLIC` revoked, fixed `search_path = pg_catalog, freebyrd_migration_readiness, freebyrd_control, freebyrd_evidence_audit, pg_temp`. Public ports return `(subject_id uuid, classification text, state text, evidence_digest bytea, reason_code text)`.

| Function                                                                                             | Contract                                          | Owner             | Grantee            |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ----------------- | ------------------ |
| `register_source_inventory_v1(fb_u8_source_inventory_request_v1)`                                    | `freebyrd.u8.source-inventory-register/1`         | readiness definer | runtime            |
| `register_field_mapping_v1(fb_u8_field_mapping_request_v1)`                                          | `freebyrd.u8.field-mapping-register/1`            | readiness definer | runtime            |
| `start_synthetic_rehearsal_v1(fb_u8_rehearsal_start_request_v1)`                                     | `freebyrd.u8.rehearsal-start/1`                   | readiness definer | runtime            |
| `advance_rehearsal_checkpoint_v1(fb_u8_checkpoint_advance_request_v1)`                               | `freebyrd.u8.checkpoint-advance/1`                | readiness definer | runtime            |
| `record_reconciliation_result_v1(fb_u8_reconciliation_request_v1)`                                   | `freebyrd.u8.reconciliation-record/1`             | readiness definer | runtime            |
| `record_migration_recovery_plan_v1(fb_u8_recovery_plan_request_v1)`                                  | `freebyrd.u8.recovery-plan-record/1`              | readiness definer | recovery authority |
| `read_migration_readiness_v1(fb_u8_readiness_read_request_v1)`                                       | `freebyrd.u8.readiness-read/1`                    | readiness definer | none               |
| `read_synthetic_rehearsal_target_status_v1(fb_u8_synthetic_rehearsal_target_status_read_request_v1)` | `freebyrd.u8.synthetic-rehearsal-target-status/1` | target definer    | readiness definer  |

## 4. Readiness-definer relation roster (§3.4)

`SELECT` + `INSERT` on every business relation except `unit8_migration_metadata` and `synthetic_rehearsal_target_status`; `rehearsal_target_registry` is `SELECT` only. Column `UPDATE` only on: `source_entity_inventory(current_assessment_id, current_assessment_version, changed_at_utc)`; `migration_rehearsal_run(run_state, state_version, changed_at_utc, ended_at_utc)`; `migration_checkpoint(checkpoint_state, state_version, target_evidence_digest, blocked_reason_code, changed_at_utc)`; `migration_recovery_plan(recovery_state, state_version, changed_at_utc)`. Totals: 26 table-level and 15 column-level non-owner entries; 17 policies.

## 5. Implementation determinations (recorded for Assurance)

1. The sealed reader's owner holds no predecessor grant, so its forced-RLS policy and context checks read `current_setting('app.*', true)` directly.
2. Target freshness floor: `verified_at_utc` must be within one hour before the server clock and not in the future.
3. An absent (or out-of-scope) target response returns one payload-free row classified `U8_TARGET_BINDING_MISMATCH`; reader exceptions and row-count anomalies are `UNKNOWN_TARGET_CONTRACT`.
4. Readiness assessments are appended by `record_reconciliation_result_v1` and by `advance_rehearsal_checkpoint_v1` (run `ADOPTED`/`COMPLETED`/`FAILED`, target restriction), one allowed edge per event. Evidence bitmap: owner 1, source contract 2, profile/sample 4, access/certification 8, mapping/crosswalk 16, run `COMPLETED` 32, all checkpoints `RECONCILED` 64, signed-off `MATCH` 128.
5. Gaps are scoped to their run and are never cleared in place; recovery is by a successor run.
6. A `NOT_APPLICABLE` reconciliation outcome is recorded evidence only and never moves entity readiness, because `NOT_APPLICABLE` has no outgoing readiness edge.
