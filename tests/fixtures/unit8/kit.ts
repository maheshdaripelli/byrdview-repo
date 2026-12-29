/**
 * Unit 8 synthetic test kit (fixture-local; engine-free): deterministic digests and signed request builders for every
 * Unit 8 composite. Every request digest is computed by the typed module digest that mirrors the server
 * recomputation; callers may override any field, including the digest, to prove server-side rejection.
 * LOCAL_SYNTHETIC metadata only: no source locator, value, credential or endpoint is representable.
 */
import { createHash, randomUUID } from "node:crypto";
import type { U5Scope } from "../unit5/session.js";
import { unit8 as u8 } from "../../../packages/modules/migration-readiness/src/index.js";

export const u8SyntheticDigest = (label: string): Buffer =>
  createHash("sha256")
    .update(`freebyrd.u8.synthetic|${label}`, "utf8")
    .digest();

export const U8_SYNTHETIC_PURPOSE = "U8_SYNTHETIC_READINESS_REVIEW" as const;
export const U8_SYNTHETIC_PARTITION = "SYNTHETIC_PARTITION_A" as const;

type Overrides<T> = Partial<T> & Record<string, unknown>;

/** Signs an unsigned composite unless the caller supplied request_digest explicitly. */
export function sign<T>(
  type: u8.U8CompositeType,
  unsigned: Record<string, unknown>,
): T {
  const { request_digest: provided, ...rest } = unsigned as {
    request_digest?: Buffer;
  };
  return {
    ...rest,
    request_digest: provided ?? u8.u8RequestDigest(type, rest),
  } as unknown as T;
}

/** §5.1 envelope; recorded_at_utc is server-set and never part of a request. */
export const envelope = (
  scope: U5Scope,
  correlationId: string,
  contractName: string,
) => ({
  contract_name: contractName,
  contract_version: "1",
  request_id: randomUUID(),
  idempotency_key: randomUUID(),
  tenant_id: scope.tenantId,
  location_id: scope.locationId,
  scope_kind: scope.scopeKind,
  principal_ref: scope.principalId,
  actor_ref: scope.principalId,
  correlation_id: correlationId,
  causation_id: null,
  classification: "INTERNAL" as const,
  provenance_digest: u8SyntheticDigest(`provenance|${correlationId}`),
  occurred_at_utc: new Date("2026-10-05T00:00:00.000Z"),
  received_at_utc: new Date("2026-10-05T00:00:01.000Z"),
});

/** A fully evidenced (owner/contract/access/profile known) LOCAL_SYNTHETIC inventory + PROFILED entity. */
export function buildInventory(
  scope: U5Scope,
  correlationId: string,
  overrides: Overrides<u8.U8SourceInventoryRequestV1> = {},
): u8.U8SourceInventoryRequestV1 {
  const code = (overrides.source_system_code as string) ?? "SYNTHETIC_LEDGER";
  return sign("fb_u8_source_inventory_request_v1", {
    ...envelope(scope, correlationId, u8.U8_CONTRACTS.sourceInventory),
    evidence_scope: u8.U8_EVIDENCE_SCOPE,
    source_system_code: code,
    source_owner_ref: scope.principalId,
    source_owner_digest: u8SyntheticDigest(`owner|${code}`),
    system_of_record: "YES",
    source_contract_name: "synthetic.ledger-export",
    source_contract_version: "1",
    source_kind: "FILE_EXPORT",
    sensitivity_classification: "INTERNAL",
    access_certification_digest: u8SyntheticDigest(`access|${code}`),
    profile_digest: u8SyntheticDigest(`profile|${code}`),
    inventory_digest: u8SyntheticDigest(`inventory|${code}`),
    inventory_version: 1,
    inventory_state: "PENDING",
    source_entity_code: "SYNTHETIC_ACCOUNT",
    entity_schema_digest: u8SyntheticDigest(`schema|${code}|SYNTHETIC_ACCOUNT`),
    key_strategy_code: "SURROGATE_KEY",
    key_strategy_digest: u8SyntheticDigest(`key|${code}`),
    cardinality_lower: 0,
    cardinality_upper: 1000,
    volume_upper_bound: 1000,
    change_frequency_code: "DAILY",
    scope_resolution_method:
      scope.scopeKind === "LOCATION" ? "EXPLICIT_LOCATION" : "EXPLICIT_TENANT",
    entity_classification: "INTERNAL",
    sample_profile_digest: u8SyntheticDigest(`sample|${code}`),
    entity_state: "PROFILED",
    ...overrides,
  });
}

/** A VALIDATED mapping revision with explicit null/default/unknown/crosswalk/retention treatment. */
export function buildMapping(
  scope: U5Scope,
  correlationId: string,
  sourceEntityId: string,
  overrides: Overrides<u8.U8FieldMappingRequestV1> = {},
): u8.U8FieldMappingRequestV1 {
  const field = (overrides.source_field_code as string) ?? "ACCOUNT_LABEL";
  return sign("fb_u8_field_mapping_request_v1", {
    ...envelope(scope, correlationId, u8.U8_CONTRACTS.fieldMapping),
    evidence_scope: u8.U8_EVIDENCE_SCOPE,
    source_entity_id: sourceEntityId,
    expected_prior_revision: 0,
    source_field_code: field,
    source_field_type_code: "TEXT",
    source_nullable: true,
    target_module_code: "tenant-location",
    target_contract_name: "freebyrd.synthetic-account-shape",
    target_contract_version: "1",
    target_entity_code: "SYNTHETIC_ACCOUNT",
    target_field_code: field,
    target_typed_ref_digest: u8SyntheticDigest(`target-ref|${field}`),
    transform_rule_code: "COPY_TRIMMED_TEXT",
    transform_rule_digest: u8SyntheticDigest("transform|COPY_TRIMMED_TEXT"),
    null_policy: "QUARANTINE",
    default_policy: "NO_DEFAULT",
    default_literal_digest: null,
    default_version: null,
    unknown_handling: "RESTRICT",
    mapping_classification: "INTERNAL",
    mapping_state: "VALIDATED",
    effective_from_utc: new Date("2026-10-01T00:00:00.000Z"),
    effective_until_utc: null,
    approval_evidence_digest: u8SyntheticDigest(`approval|${field}`),
    mapping_digest: u8SyntheticDigest(`mapping|${sourceEntityId}|${field}`),
    crosswalk_rule_kind: "EXACT_HASH",
    crosswalk_key_field_set_digest: u8SyntheticDigest(`key-fields|${field}`),
    crosswalk_target_ref_kind: "SYNTHETIC_ACCOUNT_REF",
    crosswalk_collision_disposition: "BLOCK",
    crosswalk_evidence_digest: null,
    retention_data_classification: "INTERNAL",
    retention_legal_hold_state: "UNKNOWN",
    retention_policy_evidence_digest: null,
    ...overrides,
  });
}

export function buildRehearsalStart(
  scope: U5Scope,
  correlationId: string,
  sourceEntityId: string,
  mappings: readonly Readonly<{ id: string; mappingDigest: Buffer }>[],
  overrides: Overrides<u8.U8RehearsalStartRequestV1> = {},
): u8.U8RehearsalStartRequestV1 {
  const plan = randomUUID();
  return sign("fb_u8_rehearsal_start_request_v1", {
    ...envelope(scope, correlationId, u8.U8_CONTRACTS.rehearsalStart),
    source_entity_id: sourceEntityId,
    mapping_ids: mappings.map((m) => m.id),
    mapping_set_digest: u8.mappingSetDigest(mappings),
    fixture_dataset_digest: u8SyntheticDigest(`dataset|${plan}`),
    fixture_classification: u8.U8_EVIDENCE_SCOPE,
    plan_digest: u8SyntheticDigest(`plan|${plan}`),
    checkpoint_partition_digest: u8SyntheticDigest(`partitions|${plan}`),
    expected_target_contract_name: u8.U8_TARGET.contractName,
    expected_target_contract_version: u8.U8_TARGET.contractVersion,
    ...overrides,
  });
}

const advanceNulls = {
  checkpoint_id: null,
  expected_checkpoint_version: null,
  partition_code: null,
  checkpoint_sequence: null,
  source_position_digest: null,
  content_digest: null,
  mapping_set_digest: null,
  input_count: null,
  output_count: null,
  target_evidence_ref: null,
  gap_set_digest: null,
  transition_reason_code: null,
};

export function buildRunAdvance(
  scope: U5Scope,
  correlationId: string,
  runId: string,
  expectedRunVersion: number,
  requestedState: string,
  overrides: Overrides<u8.U8CheckpointAdvanceRequestV1> = {},
): u8.U8CheckpointAdvanceRequestV1 {
  return sign("fb_u8_checkpoint_advance_request_v1", {
    ...envelope(scope, correlationId, u8.U8_CONTRACTS.checkpointAdvance),
    run_id: runId,
    expected_run_version: expectedRunVersion,
    subject_kind: "RUN",
    requested_state: requestedState,
    ...advanceNulls,
    transition_reason_code:
      requestedState === "FAILED" ? "U8_SYNTHETIC_RUN_FAILED" : null,
    ...overrides,
  });
}

export type CheckpointPosition = Readonly<{
  partitionCode: string;
  sequence: number;
  sourcePositionDigest: Buffer;
  contentDigest: Buffer;
  mappingSetDigest: Buffer;
}>;
export const checkpointPosition = (
  runId: string,
  sequence: number,
  mappingSetDigest: Buffer,
  partitionCode: string = U8_SYNTHETIC_PARTITION,
): CheckpointPosition => ({
  partitionCode,
  sequence,
  sourcePositionDigest: u8SyntheticDigest(
    `position|${runId}|${partitionCode}|${sequence}`,
  ),
  contentDigest: u8SyntheticDigest(
    `content|${runId}|${partitionCode}|${sequence}`,
  ),
  mappingSetDigest,
});

export function buildCheckpointOpen(
  scope: U5Scope,
  correlationId: string,
  runId: string,
  expectedRunVersion: number,
  position: CheckpointPosition,
  overrides: Overrides<u8.U8CheckpointAdvanceRequestV1> = {},
): u8.U8CheckpointAdvanceRequestV1 {
  return sign("fb_u8_checkpoint_advance_request_v1", {
    ...envelope(scope, correlationId, u8.U8_CONTRACTS.checkpointAdvance),
    run_id: runId,
    expected_run_version: expectedRunVersion,
    subject_kind: "CHECKPOINT",
    requested_state: "PENDING",
    ...advanceNulls,
    partition_code: position.partitionCode,
    checkpoint_sequence: position.sequence,
    source_position_digest: position.sourcePositionDigest,
    content_digest: position.contentDigest,
    mapping_set_digest: position.mappingSetDigest,
    input_count: 10,
    output_count: 10,
    ...overrides,
  });
}

export function buildCheckpointApply(
  scope: U5Scope,
  correlationId: string,
  runId: string,
  expectedRunVersion: number,
  checkpointId: string,
  expectedCheckpointVersion: number,
  position: CheckpointPosition,
  ref: u8.U8TargetRehearsalEvidenceRefV1,
  overrides: Overrides<u8.U8CheckpointAdvanceRequestV1> = {},
): u8.U8CheckpointAdvanceRequestV1 {
  return sign("fb_u8_checkpoint_advance_request_v1", {
    ...envelope(scope, correlationId, u8.U8_CONTRACTS.checkpointAdvance),
    run_id: runId,
    expected_run_version: expectedRunVersion,
    subject_kind: "CHECKPOINT",
    requested_state: "APPLIED",
    ...advanceNulls,
    checkpoint_id: checkpointId,
    expected_checkpoint_version: expectedCheckpointVersion,
    source_position_digest: position.sourcePositionDigest,
    content_digest: position.contentDigest,
    mapping_set_digest: position.mappingSetDigest,
    target_evidence_ref: ref,
    ...overrides,
  });
}

export function buildReconciliation(
  scope: U5Scope,
  correlationId: string,
  runId: string,
  checkpointId: string,
  expectedCheckpointVersion: number,
  mappingSetDigest: Buffer,
  outcome: u8.U8ReconciliationRequestV1["outcome"],
  overrides: Overrides<u8.U8ReconciliationRequestV1> = {},
): u8.U8ReconciliationRequestV1 {
  const expected = u8SyntheticDigest(`expected|${checkpointId}`);
  const observed =
    outcome === "MATCH"
      ? expected
      : outcome === "MISMATCH"
        ? u8SyntheticDigest(`observed|${checkpointId}`)
        : null;
  return sign("fb_u8_reconciliation_request_v1", {
    ...envelope(scope, correlationId, u8.U8_CONTRACTS.reconciliation),
    run_id: runId,
    checkpoint_id: checkpointId,
    expected_checkpoint_version: expectedCheckpointVersion,
    mapping_set_digest: mappingSetDigest,
    expected_count: 10,
    observed_count:
      outcome === "MATCH" ? 10 : outcome === "MISMATCH" ? 9 : null,
    expected_digest: expected,
    observed_digest: observed,
    outcome,
    outcome_evidence_digest: u8SyntheticDigest(
      `outcome|${checkpointId}|${outcome}`,
    ),
    gap_set_digest: null,
    signoff_evidence_digest: null,
    ...overrides,
  });
}

export function buildRecovery(
  scope: U5Scope,
  correlationId: string,
  runId: string,
  operation: u8.U8RecoveryPlanRequestV1["plan_operation"],
  overrides: Overrides<u8.U8RecoveryPlanRequestV1> = {},
): u8.U8RecoveryPlanRequestV1 {
  const propose = operation === "PROPOSE";
  return sign("fb_u8_recovery_plan_request_v1", {
    ...envelope(scope, correlationId, u8.U8_CONTRACTS.recoveryPlan),
    plan_operation: operation,
    recovery_plan_id: null,
    expected_plan_version: null,
    run_id: runId,
    affected_checkpoint_set_digest: propose
      ? u8SyntheticDigest(`affected|${runId}`)
      : null,
    gap_set_digest: propose ? u8SyntheticDigest(`gaps|${runId}`) : null,
    recovery_strategy: propose ? "ABANDON_SYNTHETIC_RUN" : null,
    successor_mapping_set_digest: null,
    successor_plan_digest: null,
    replay_from_checkpoint_id: null,
    approval_evidence_digest:
      operation === "EVIDENCE" ? u8SyntheticDigest(`approval|${runId}`) : null,
    successor_run_id: null,
    ...overrides,
  });
}

export function buildReadinessRead(
  scope: U5Scope,
  correlationId: string,
  sourceEntityId: string,
  overrides: Overrides<u8.U8ReadinessReadRequestV1> = {},
): u8.U8ReadinessReadRequestV1 {
  return sign("fb_u8_readiness_read_request_v1", {
    ...envelope(scope, correlationId, u8.U8_CONTRACTS.readinessRead),
    source_entity_id: sourceEntityId,
    run_id: null,
    purpose_code: U8_SYNTHETIC_PURPOSE,
    ...overrides,
  });
}
