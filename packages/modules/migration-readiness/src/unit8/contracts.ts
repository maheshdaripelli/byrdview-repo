/**
 * Unit 8 migration-readiness contracts. Field names, kinds and order mirror the PostgreSQL composite types and return
 * tables in db/migrations/unit8/202610010601..603 exactly. LOCAL_SYNTHETIC evidence only: no real source data, no
 * target write, no Unit 7 route, and READY is never activation.
 */
export const U8_SCHEMA = "freebyrd_migration_readiness" as const;
export const U8_STAGE = "U8_MIGRATION_READINESS_V1" as const;
export const U8_EVIDENCE_SCOPE = "LOCAL_SYNTHETIC" as const;
export const U8_RETENTION =
  "PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION" as const;

export const U8_CLASSIFICATIONS = Object.freeze([
  "TBD",
  "PUBLIC",
  "INTERNAL",
  "CONFIDENTIAL",
  "RESTRICTED",
] as const);
export type U8Classification = (typeof U8_CLASSIFICATIONS)[number];

/** §4.1 closed state vocabularies. */
export const U8_STATES = Object.freeze({
  inventory: ["TBD", "PENDING", "BLOCKED", "NOT_APPLICABLE"],
  entity: ["INVENTORIED", "PROFILED", "BLOCKED"],
  mapping: ["DRAFT", "VALIDATED", "REVOKED"],
  readiness: [
    "TBD",
    "PENDING",
    "BLOCKED",
    "EVIDENCED",
    "READY",
    "NOT_APPLICABLE",
  ],
  run: [
    "PLANNED",
    "EXPANDED",
    "BACKFILLING",
    "RECONCILING",
    "ADOPTED",
    "OBSERVING",
    "CONTRACTING",
    "COMPLETED",
    "FAILED",
    "RECOVERY_REQUIRED",
  ],
  checkpoint: ["PENDING", "APPLIED", "RECONCILED", "BLOCKED"],
  reconciliation: ["MATCH", "MISMATCH", "UNKNOWN", "NOT_APPLICABLE"],
  recovery: ["PROPOSED", "EVIDENCED", "EXECUTED", "REJECTED"],
  recoveryStrategy: [
    "FORWARD_FIX",
    "REPLAY_FROM_CHECKPOINT",
    "ABANDON_SYNTHETIC_RUN",
  ],
  targetStatus: ["CONFIRMED", "REJECTED", "UNKNOWN", "REVOKED"],
  nullPolicy: ["REQUIRED", "ALLOW_NULL", "QUARANTINE"],
  defaultPolicy: ["NO_DEFAULT", "LITERAL_VERSIONED_DEFAULT"],
  unknownHandling: ["RESTRICT", "QUARANTINE", "NOT_APPLICABLE"],
  crosswalkKind: [
    "EXACT_HASH",
    "COMPOSITE_HASH",
    "MANUAL_EVIDENCE",
    "UNRESOLVED",
  ],
  collisionDisposition: ["BLOCK", "QUARANTINE"],
  legalHold: ["UNKNOWN", "PENDING"],
} as const);

/** §4.1 readiness edges (closed). TBD->READY and READY->anything-but-BLOCKED do not exist. */
export const U8_READINESS_EDGES = Object.freeze({
  TBD: ["PENDING", "BLOCKED", "NOT_APPLICABLE"],
  PENDING: ["BLOCKED", "EVIDENCED"],
  BLOCKED: ["PENDING", "EVIDENCED"],
  EVIDENCED: ["READY", "BLOCKED"],
  READY: ["BLOCKED"],
  NOT_APPLICABLE: [],
} as const);

/** §4.1 rehearsal forward chain (OBSERVING mandatory) plus FAILED from any non-terminal state, FAILED->RECOVERY_REQUIRED. */
export const U8_RUN_FORWARD_CHAIN = Object.freeze([
  "PLANNED",
  "EXPANDED",
  "BACKFILLING",
  "RECONCILING",
  "ADOPTED",
  "OBSERVING",
  "CONTRACTING",
  "COMPLETED",
] as const);
export const U8_RUN_TERMINAL = Object.freeze([
  "COMPLETED",
  "FAILED",
  "RECOVERY_REQUIRED",
] as const);

/** Literal public contracts (all version 1). */
export const U8_CONTRACTS = Object.freeze({
  sourceInventory: "freebyrd.u8.source-inventory-register",
  fieldMapping: "freebyrd.u8.field-mapping-register",
  rehearsalStart: "freebyrd.u8.rehearsal-start",
  checkpointAdvance: "freebyrd.u8.checkpoint-advance",
  reconciliation: "freebyrd.u8.reconciliation-record",
  recoveryPlan: "freebyrd.u8.recovery-plan-record",
  readinessRead: "freebyrd.u8.readiness-read",
} as const);

/** §5.3 the one sealed LOCAL_SYNTHETIC target contract and its literal registry row. */
export const U8_TARGET = Object.freeze({
  registryCode: "U8_LOCAL_SYNTHETIC_REHEARSAL_STATUS",
  moduleBoundary: "migration-readiness-local-synthetic-target",
  contractName: "freebyrd.u8.synthetic-rehearsal-target-status",
  contractVersion: "1",
  functionName: "read_synthetic_rehearsal_target_status_v1",
  requestType: "fb_u8_synthetic_rehearsal_target_status_read_request_v1",
  functionIdentity:
    "freebyrd_migration_readiness.read_synthetic_rehearsal_target_status_v1(freebyrd_migration_readiness.fb_u8_synthetic_rehearsal_target_status_read_request_v1)",
  ownerRole: "fb_migration_rehearsal_target_definer",
  evidenceClassification: "LOCAL_SYNTHETIC",
  availabilityPosture: "LOCAL_SYNTHETIC_ONLY",
  /** Server freshness floor: verified_at_utc within this many seconds before now, never in the future. */
  freshnessSeconds: 3600,
} as const);

/** §5.3 closed target-specific reason-code set. Every one is restrictive: gap + checkpoint BLOCKED, no target write. */
export const U8_TARGET_REASON_CODES = Object.freeze([
  "UNKNOWN_TARGET_CONTRACT",
  "U8_TARGET_STATUS_UNKNOWN",
  "U8_TARGET_STATUS_REJECTED",
  "U8_TARGET_STATUS_REVOKED",
  "U8_TARGET_STATUS_STALE",
  "U8_TARGET_BINDING_MISMATCH",
] as const);
export type U8TargetReasonCode = (typeof U8_TARGET_REASON_CODES)[number];
export const U8_RECONCILIATION_GAP_CODES = Object.freeze([
  "U8_RECONCILIATION_MISMATCH",
  "U8_RECONCILIATION_UNKNOWN",
] as const);

/** §3.1 the exact four fixture roles; only the two definers receive an fb_migration SET-only membership. */
export const U8_ROLES = Object.freeze({
  readinessDefiner: "fb_migration_readiness_definer",
  runtime: "fb_migration_readiness_runtime",
  recoveryAuthority: "fb_migration_readiness_recovery_authority",
  targetDefiner: "fb_migration_rehearsal_target_definer",
} as const);
export const U8_SET_ONLY_DEFINERS = Object.freeze([
  U8_ROLES.readinessDefiner,
  U8_ROLES.targetDefiner,
] as const);

export const U8_SEARCH_PATH =
  "search_path=pg_catalog, freebyrd_migration_readiness, freebyrd_control, freebyrd_evidence_audit, pg_temp" as const;

/** §5.2/§5.3 the exact eight-function roster: seven public ports plus the sealed reader. */
export const U8_FUNCTIONS = Object.freeze({
  register_source_inventory_v1: {
    argType: "fb_u8_source_inventory_request_v1",
    contract: U8_CONTRACTS.sourceInventory,
    migration: "M601",
    owner: U8_ROLES.readinessDefiner,
    grantees: [U8_ROLES.runtime],
  },
  register_field_mapping_v1: {
    argType: "fb_u8_field_mapping_request_v1",
    contract: U8_CONTRACTS.fieldMapping,
    migration: "M601",
    owner: U8_ROLES.readinessDefiner,
    grantees: [U8_ROLES.runtime],
  },
  start_synthetic_rehearsal_v1: {
    argType: "fb_u8_rehearsal_start_request_v1",
    contract: U8_CONTRACTS.rehearsalStart,
    migration: "M602",
    owner: U8_ROLES.readinessDefiner,
    grantees: [U8_ROLES.runtime],
  },
  advance_rehearsal_checkpoint_v1: {
    argType: "fb_u8_checkpoint_advance_request_v1",
    contract: U8_CONTRACTS.checkpointAdvance,
    migration: "M602",
    owner: U8_ROLES.readinessDefiner,
    grantees: [U8_ROLES.runtime],
  },
  record_reconciliation_result_v1: {
    argType: "fb_u8_reconciliation_request_v1",
    contract: U8_CONTRACTS.reconciliation,
    migration: "M602",
    owner: U8_ROLES.readinessDefiner,
    grantees: [U8_ROLES.runtime],
  },
  record_migration_recovery_plan_v1: {
    argType: "fb_u8_recovery_plan_request_v1",
    contract: U8_CONTRACTS.recoveryPlan,
    migration: "M602",
    owner: U8_ROLES.readinessDefiner,
    grantees: [U8_ROLES.recoveryAuthority],
  },
  read_migration_readiness_v1: {
    argType: "fb_u8_readiness_read_request_v1",
    contract: U8_CONTRACTS.readinessRead,
    migration: "M603",
    owner: U8_ROLES.readinessDefiner,
    grantees: [],
  },
  read_synthetic_rehearsal_target_status_v1: {
    argType: U8_TARGET.requestType,
    contract: U8_TARGET.contractName,
    migration: "M602",
    owner: U8_ROLES.targetDefiner,
    grantees: [U8_ROLES.readinessDefiner],
  },
} as const);
export type U8FunctionName = keyof typeof U8_FUNCTIONS;
export const U8_PUBLIC_PORTS = Object.freeze(
  (Object.keys(U8_FUNCTIONS) as U8FunctionName[]).filter(
    (name) => name !== U8_TARGET.functionName,
  ),
);

export const U8_PORT_RETURN = Object.freeze([
  "subject_id",
  "classification",
  "state",
  "evidence_digest",
  "reason_code",
] as const);
export const U8_TARGET_RETURN = Object.freeze([
  "target_response_id",
  "target_contract_name",
  "target_contract_version",
  "tenant_id",
  "location_id",
  "scope_kind",
  "source_sequence",
  "mapping_set_digest",
  "target_response_digest",
  "target_status",
  "verified_at_utc",
  "target_fact_digest",
  "reason_code",
] as const);

/** §3.3 the exact six-entry predecessor composition received by the readiness definer (and nothing else). */
export const U8_PREDECESSOR_COMPOSITION = Object.freeze([
  "schema:freebyrd_control:USAGE",
  "function:freebyrd_control.require_uuid_setting:EXECUTE",
  "function:freebyrd_control.optional_location_id:EXECUTE",
  "function:freebyrd_control.assert_scope_context:EXECUTE",
  "schema:freebyrd_evidence_audit:USAGE",
  "function:freebyrd_evidence_audit.append_audit_event:EXECUTE",
] as const);

/** The fifteen Unit 8 relations (§4). */
export const U8_RELATIONS = Object.freeze([
  "unit8_migration_metadata",
  "source_inventory",
  "source_entity_inventory",
  "field_mapping",
  "mapping_crosswalk_rule",
  "retention_classification",
  "rehearsal_target_registry",
  "synthetic_rehearsal_target_status",
  "migration_rehearsal_run",
  "migration_checkpoint",
  "migration_checkpoint_event",
  "migration_gap",
  "migration_reconciliation_result",
  "migration_recovery_plan",
  "migration_readiness_assessment",
] as const);

/** §3.4 fenced column updates (the only non-insert writes). */
export const U8_UPDATE_COLUMNS = Object.freeze({
  source_entity_inventory: [
    "current_assessment_id",
    "current_assessment_version",
    "changed_at_utc",
  ],
  migration_rehearsal_run: [
    "run_state",
    "state_version",
    "changed_at_utc",
    "ended_at_utc",
  ],
  migration_checkpoint: [
    "checkpoint_state",
    "state_version",
    "target_evidence_digest",
    "blocked_reason_code",
    "changed_at_utc",
  ],
  migration_recovery_plan: [
    "recovery_state",
    "state_version",
    "changed_at_utc",
  ],
} as const);

/** Field kind -> PostgreSQL composite column type. */
export const U8_FIELD_SQL_TYPES = Object.freeze({
  text: "text",
  uuid: "uuid",
  bytea: "bytea",
  ts: "timestamptz",
  int: "integer",
  bigint: "bigint",
  bool: "boolean",
  uuids: "uuid[]",
  ref: "freebyrd_migration_readiness.fb_u8_target_rehearsal_evidence_ref_v1",
} as const);
export type U8FieldKind = keyof typeof U8_FIELD_SQL_TYPES;
type FieldSpec = readonly (readonly [string, U8FieldKind])[];

/** §5.1 envelope (request_digest in its composite position; recorded_at_utc is server-set, never a request field). */
export const U8_ENVELOPE_FIELDS: FieldSpec = Object.freeze([
  ["contract_name", "text"],
  ["contract_version", "text"],
  ["request_id", "uuid"],
  ["idempotency_key", "uuid"],
  ["tenant_id", "uuid"],
  ["location_id", "uuid"],
  ["scope_kind", "text"],
  ["principal_ref", "uuid"],
  ["actor_ref", "uuid"],
  ["correlation_id", "uuid"],
  ["causation_id", "uuid"],
  ["classification", "text"],
  ["provenance_digest", "bytea"],
  ["request_digest", "bytea"],
  ["occurred_at_utc", "ts"],
  ["received_at_utc", "ts"],
] as const);

export const U8_EVIDENCE_REF_FIELDS: FieldSpec = Object.freeze([
  ["target_contract_name", "text"],
  ["target_contract_version", "text"],
  ["target_response_id", "uuid"],
  ["target_response_digest", "bytea"],
  ["source_sequence", "bigint"],
  ["tenant_id", "uuid"],
  ["location_id", "uuid"],
  ["scope_kind", "text"],
  ["mapping_set_digest", "bytea"],
  ["verification_timestamp_utc", "ts"],
] as const);

/** Every Unit 8 composite, in exact SQL field order. */
export const U8_REQUEST_FIELDS = Object.freeze({
  fb_u8_source_inventory_request_v1: [
    ...U8_ENVELOPE_FIELDS,
    ["evidence_scope", "text"],
    ["source_system_code", "text"],
    ["source_owner_ref", "uuid"],
    ["source_owner_digest", "bytea"],
    ["system_of_record", "text"],
    ["source_contract_name", "text"],
    ["source_contract_version", "text"],
    ["source_kind", "text"],
    ["sensitivity_classification", "text"],
    ["access_certification_digest", "bytea"],
    ["profile_digest", "bytea"],
    ["inventory_digest", "bytea"],
    ["inventory_version", "int"],
    ["inventory_state", "text"],
    ["source_entity_code", "text"],
    ["entity_schema_digest", "bytea"],
    ["key_strategy_code", "text"],
    ["key_strategy_digest", "bytea"],
    ["cardinality_lower", "bigint"],
    ["cardinality_upper", "bigint"],
    ["volume_upper_bound", "bigint"],
    ["change_frequency_code", "text"],
    ["scope_resolution_method", "text"],
    ["entity_classification", "text"],
    ["sample_profile_digest", "bytea"],
    ["entity_state", "text"],
  ],
  fb_u8_field_mapping_request_v1: [
    ...U8_ENVELOPE_FIELDS,
    ["evidence_scope", "text"],
    ["source_entity_id", "uuid"],
    ["expected_prior_revision", "int"],
    ["source_field_code", "text"],
    ["source_field_type_code", "text"],
    ["source_nullable", "bool"],
    ["target_module_code", "text"],
    ["target_contract_name", "text"],
    ["target_contract_version", "text"],
    ["target_entity_code", "text"],
    ["target_field_code", "text"],
    ["target_typed_ref_digest", "bytea"],
    ["transform_rule_code", "text"],
    ["transform_rule_digest", "bytea"],
    ["null_policy", "text"],
    ["default_policy", "text"],
    ["default_literal_digest", "bytea"],
    ["default_version", "int"],
    ["unknown_handling", "text"],
    ["mapping_classification", "text"],
    ["mapping_state", "text"],
    ["effective_from_utc", "ts"],
    ["effective_until_utc", "ts"],
    ["approval_evidence_digest", "bytea"],
    ["mapping_digest", "bytea"],
    ["crosswalk_rule_kind", "text"],
    ["crosswalk_key_field_set_digest", "bytea"],
    ["crosswalk_target_ref_kind", "text"],
    ["crosswalk_collision_disposition", "text"],
    ["crosswalk_evidence_digest", "bytea"],
    ["retention_data_classification", "text"],
    ["retention_legal_hold_state", "text"],
    ["retention_policy_evidence_digest", "bytea"],
  ],
  fb_u8_rehearsal_start_request_v1: [
    ...U8_ENVELOPE_FIELDS,
    ["source_entity_id", "uuid"],
    ["mapping_ids", "uuids"],
    ["mapping_set_digest", "bytea"],
    ["fixture_dataset_digest", "bytea"],
    ["fixture_classification", "text"],
    ["plan_digest", "bytea"],
    ["checkpoint_partition_digest", "bytea"],
    ["expected_target_contract_name", "text"],
    ["expected_target_contract_version", "text"],
  ],
  fb_u8_target_rehearsal_evidence_ref_v1: [...U8_EVIDENCE_REF_FIELDS],
  fb_u8_checkpoint_advance_request_v1: [
    ...U8_ENVELOPE_FIELDS,
    ["run_id", "uuid"],
    ["expected_run_version", "bigint"],
    ["subject_kind", "text"],
    ["requested_state", "text"],
    ["checkpoint_id", "uuid"],
    ["expected_checkpoint_version", "bigint"],
    ["partition_code", "text"],
    ["checkpoint_sequence", "bigint"],
    ["source_position_digest", "bytea"],
    ["content_digest", "bytea"],
    ["mapping_set_digest", "bytea"],
    ["input_count", "bigint"],
    ["output_count", "bigint"],
    ["target_evidence_ref", "ref"],
    ["gap_set_digest", "bytea"],
    ["transition_reason_code", "text"],
  ],
  fb_u8_reconciliation_request_v1: [
    ...U8_ENVELOPE_FIELDS,
    ["run_id", "uuid"],
    ["checkpoint_id", "uuid"],
    ["expected_checkpoint_version", "bigint"],
    ["mapping_set_digest", "bytea"],
    ["expected_count", "bigint"],
    ["observed_count", "bigint"],
    ["expected_digest", "bytea"],
    ["observed_digest", "bytea"],
    ["outcome", "text"],
    ["outcome_evidence_digest", "bytea"],
    ["gap_set_digest", "bytea"],
    ["signoff_evidence_digest", "bytea"],
  ],
  fb_u8_recovery_plan_request_v1: [
    ...U8_ENVELOPE_FIELDS,
    ["plan_operation", "text"],
    ["recovery_plan_id", "uuid"],
    ["expected_plan_version", "bigint"],
    ["run_id", "uuid"],
    ["affected_checkpoint_set_digest", "bytea"],
    ["gap_set_digest", "bytea"],
    ["recovery_strategy", "text"],
    ["successor_mapping_set_digest", "bytea"],
    ["successor_plan_digest", "bytea"],
    ["replay_from_checkpoint_id", "uuid"],
    ["approval_evidence_digest", "bytea"],
    ["successor_run_id", "uuid"],
  ],
  fb_u8_readiness_read_request_v1: [
    ...U8_ENVELOPE_FIELDS,
    ["source_entity_id", "uuid"],
    ["run_id", "uuid"],
    ["purpose_code", "text"],
  ],
  fb_u8_synthetic_rehearsal_target_status_read_request_v1: [
    ["contract_name", "text"],
    ["contract_version", "text"],
    ["request_id", "uuid"],
    ["idempotency_key", "uuid"],
    ["tenant_id", "uuid"],
    ["location_id", "uuid"],
    ["scope_kind", "text"],
    ["principal_ref", "uuid"],
    ["correlation_id", "uuid"],
    ["target_response_id", "uuid"],
    ["expected_target_response_digest", "bytea"],
    ["source_sequence", "bigint"],
    ["mapping_set_digest", "bytea"],
    ["verification_not_before_utc", "ts"],
    ["request_digest", "bytea"],
  ],
} as const satisfies Record<string, FieldSpec>);
export type U8CompositeType = keyof typeof U8_REQUEST_FIELDS;

/** Composite -> USAGE grantees beyond the owner (§6.3 type ACL). */
export const U8_TYPE_GRANTEES = Object.freeze({
  fb_u8_source_inventory_request_v1: [
    U8_ROLES.readinessDefiner,
    U8_ROLES.runtime,
  ],
  fb_u8_field_mapping_request_v1: [U8_ROLES.readinessDefiner, U8_ROLES.runtime],
  fb_u8_rehearsal_start_request_v1: [
    U8_ROLES.readinessDefiner,
    U8_ROLES.runtime,
  ],
  fb_u8_target_rehearsal_evidence_ref_v1: [
    U8_ROLES.readinessDefiner,
    U8_ROLES.runtime,
  ],
  fb_u8_checkpoint_advance_request_v1: [
    U8_ROLES.readinessDefiner,
    U8_ROLES.runtime,
  ],
  fb_u8_reconciliation_request_v1: [
    U8_ROLES.readinessDefiner,
    U8_ROLES.runtime,
  ],
  fb_u8_recovery_plan_request_v1: [
    U8_ROLES.readinessDefiner,
    U8_ROLES.recoveryAuthority,
  ],
  fb_u8_readiness_read_request_v1: [U8_ROLES.readinessDefiner],
  fb_u8_synthetic_rehearsal_target_status_read_request_v1: [
    U8_ROLES.readinessDefiner,
    U8_ROLES.targetDefiner,
  ],
} as const satisfies Record<U8CompositeType, readonly string[]>);

type Bytes = Buffer;
type Uuid = string;
type Ts = Date | null;

/** §5.1 universal U8 envelope. */
export type U8Envelope = {
  contract_name: string;
  contract_version: string;
  request_id: Uuid;
  idempotency_key: Uuid;
  tenant_id: Uuid;
  location_id: Uuid | null;
  scope_kind: "TENANT" | "LOCATION";
  principal_ref: Uuid;
  actor_ref: Uuid;
  correlation_id: Uuid;
  causation_id: Uuid | null;
  classification: U8Classification;
  provenance_digest: Bytes;
  request_digest: Bytes;
  occurred_at_utc: Ts;
  received_at_utc: Ts;
};

export type U8SourceInventoryRequestV1 = U8Envelope & {
  evidence_scope: string;
  source_system_code: string;
  source_owner_ref: Uuid | null;
  source_owner_digest: Bytes | null;
  system_of_record: "YES" | "NO" | "UNKNOWN";
  source_contract_name: string | null;
  source_contract_version: string | null;
  source_kind: string;
  sensitivity_classification: U8Classification;
  access_certification_digest: Bytes | null;
  profile_digest: Bytes | null;
  inventory_digest: Bytes;
  inventory_version: number;
  inventory_state: string;
  source_entity_code: string;
  entity_schema_digest: Bytes;
  key_strategy_code: string;
  key_strategy_digest: Bytes;
  cardinality_lower: number;
  cardinality_upper: number;
  volume_upper_bound: number;
  change_frequency_code: string;
  scope_resolution_method: string;
  entity_classification: U8Classification;
  sample_profile_digest: Bytes | null;
  entity_state: string;
};

export type U8FieldMappingRequestV1 = U8Envelope & {
  evidence_scope: string;
  source_entity_id: Uuid;
  expected_prior_revision: number;
  source_field_code: string;
  source_field_type_code: string;
  source_nullable: boolean;
  target_module_code: string;
  target_contract_name: string;
  target_contract_version: string;
  target_entity_code: string;
  target_field_code: string;
  target_typed_ref_digest: Bytes;
  transform_rule_code: string;
  transform_rule_digest: Bytes;
  null_policy: string;
  default_policy: string;
  default_literal_digest: Bytes | null;
  default_version: number | null;
  unknown_handling: string;
  mapping_classification: U8Classification;
  mapping_state: string;
  effective_from_utc: Date;
  effective_until_utc: Ts;
  approval_evidence_digest: Bytes | null;
  mapping_digest: Bytes;
  crosswalk_rule_kind: string;
  crosswalk_key_field_set_digest: Bytes;
  crosswalk_target_ref_kind: string;
  crosswalk_collision_disposition: string;
  crosswalk_evidence_digest: Bytes | null;
  retention_data_classification: U8Classification;
  retention_legal_hold_state: string;
  retention_policy_evidence_digest: Bytes | null;
};

export type U8RehearsalStartRequestV1 = U8Envelope & {
  source_entity_id: Uuid;
  mapping_ids: Uuid[];
  mapping_set_digest: Bytes;
  fixture_dataset_digest: Bytes;
  fixture_classification: string;
  plan_digest: Bytes;
  checkpoint_partition_digest: Bytes;
  expected_target_contract_name: string;
  expected_target_contract_version: string;
};

export type U8TargetRehearsalEvidenceRefV1 = {
  target_contract_name: string;
  target_contract_version: string;
  target_response_id: Uuid;
  target_response_digest: Bytes;
  source_sequence: number;
  tenant_id: Uuid;
  location_id: Uuid | null;
  scope_kind: "TENANT" | "LOCATION";
  mapping_set_digest: Bytes;
  verification_timestamp_utc: Date;
};

export type U8CheckpointAdvanceRequestV1 = U8Envelope & {
  run_id: Uuid;
  expected_run_version: number;
  subject_kind: "RUN" | "CHECKPOINT";
  requested_state: string;
  checkpoint_id: Uuid | null;
  expected_checkpoint_version: number | null;
  partition_code: string | null;
  checkpoint_sequence: number | null;
  source_position_digest: Bytes | null;
  content_digest: Bytes | null;
  mapping_set_digest: Bytes | null;
  input_count: number | null;
  output_count: number | null;
  target_evidence_ref: U8TargetRehearsalEvidenceRefV1 | null;
  gap_set_digest: Bytes | null;
  transition_reason_code: string | null;
};

export type U8ReconciliationRequestV1 = U8Envelope & {
  run_id: Uuid;
  checkpoint_id: Uuid;
  expected_checkpoint_version: number;
  mapping_set_digest: Bytes;
  expected_count: number;
  observed_count: number | null;
  expected_digest: Bytes;
  observed_digest: Bytes | null;
  outcome: "MATCH" | "MISMATCH" | "UNKNOWN" | "NOT_APPLICABLE";
  outcome_evidence_digest: Bytes;
  gap_set_digest: Bytes | null;
  signoff_evidence_digest: Bytes | null;
};

export type U8RecoveryPlanRequestV1 = U8Envelope & {
  plan_operation: "PROPOSE" | "EVIDENCE" | "MARK_EXECUTED" | "REJECT";
  recovery_plan_id: Uuid | null;
  expected_plan_version: number | null;
  run_id: Uuid;
  affected_checkpoint_set_digest: Bytes | null;
  gap_set_digest: Bytes | null;
  recovery_strategy: string | null;
  successor_mapping_set_digest: Bytes | null;
  successor_plan_digest: Bytes | null;
  replay_from_checkpoint_id: Uuid | null;
  approval_evidence_digest: Bytes | null;
  successor_run_id: Uuid | null;
};

export type U8ReadinessReadRequestV1 = U8Envelope & {
  source_entity_id: Uuid;
  run_id: Uuid | null;
  purpose_code: string;
};

export type U8TargetStatusReadRequestV1 = {
  contract_name: string;
  contract_version: string;
  request_id: Uuid;
  idempotency_key: Uuid;
  tenant_id: Uuid;
  location_id: Uuid | null;
  scope_kind: "TENANT" | "LOCATION";
  principal_ref: Uuid;
  correlation_id: Uuid;
  target_response_id: Uuid;
  expected_target_response_digest: Bytes;
  source_sequence: number;
  mapping_set_digest: Bytes;
  verification_not_before_utc: Date;
  request_digest: Bytes;
};

/** One fixture-seeded LOCAL_SYNTHETIC target status fact (the inputs of the target fact digest). */
export type U8TargetFact = {
  target_response_id: Uuid | null;
  target_contract_name: string;
  target_contract_version: string;
  tenant_id: Uuid | null;
  location_id: Uuid | null;
  scope_kind: string | null;
  source_sequence: number | null;
  mapping_set_digest: Bytes | null;
  target_response_digest: Bytes | null;
  target_status: "CONFIRMED" | "REJECTED" | "UNKNOWN" | "REVOKED";
  verified_at_utc: Date | null;
};

// ---------- §4.1/§5.3 pure state rules (mirrors of the server-side PL/pgSQL; engine-free contract evidence) ----------

export type U8RunState = (typeof U8_STATES.run)[number];
export type U8ReadinessState = (typeof U8_STATES.readiness)[number];

/** True only for the fixed forward chain, FAILED from a non-terminal state, and FAILED -> RECOVERY_REQUIRED. */
export function u8RunEdgeAllowed(from: U8RunState, to: U8RunState): boolean {
  const i = (U8_RUN_FORWARD_CHAIN as readonly string[]).indexOf(from);
  if (
    i >= 0 &&
    i < U8_RUN_FORWARD_CHAIN.length - 1 &&
    U8_RUN_FORWARD_CHAIN[i + 1] === to
  )
    return true;
  if (to === "FAILED")
    return !(U8_RUN_TERMINAL as readonly string[]).includes(from);
  return from === "FAILED" && to === "RECOVERY_REQUIRED";
}

/** Evidence bitmap bits (owner 1 ... signed-off MATCH 128); READY requires all eight (255). */
export const U8_EVIDENCE_BITS = Object.freeze({
  owner: 1,
  sourceContract: 2,
  profileSample: 4,
  accessCertification: 8,
  mappingCrosswalk: 16,
  runCompleted: 32,
  allCheckpointsReconciled: 64,
  signoff: 128,
} as const);
export function u8EvidenceBitmap(
  present: Partial<Record<keyof typeof U8_EVIDENCE_BITS, boolean>>,
): number {
  return (Object.keys(U8_EVIDENCE_BITS) as (keyof typeof U8_EVIDENCE_BITS)[])
    .filter((k) => present[k] === true)
    .reduce((sum, k) => sum + U8_EVIDENCE_BITS[k], 0);
}

export type U8ReadinessTrigger =
  | "RECONCILIATION_MATCH"
  | "RECONCILIATION_RESTRICTIVE"
  | "RECONCILIATION_NOT_APPLICABLE"
  | "RUN_ADOPTED"
  | "RUN_COMPLETED"
  | "RUN_FAILED"
  | "TARGET_RESTRICTIVE";

/** The justified goal for an evaluation event; null = no evaluation (a NOT_APPLICABLE reconciliation is evidence only). */
export function u8ReadinessGoal(
  trigger: U8ReadinessTrigger,
  blockingGapCount: number,
  bitmap: number,
): U8ReadinessState | null {
  if (trigger === "RECONCILIATION_NOT_APPLICABLE") return null;
  if (
    trigger === "TARGET_RESTRICTIVE" ||
    trigger === "RUN_FAILED" ||
    trigger === "RECONCILIATION_RESTRICTIVE" ||
    blockingGapCount > 0
  )
    return "BLOCKED";
  if (bitmap === 255) return "READY";
  if ((bitmap & U8_EVIDENCE_BITS.allCheckpointsReconciled) !== 0)
    return "EVIDENCED";
  return "PENDING";
}

/** At most one allowed §4.1 edge from `from` toward `goal`; null means no new assessment. */
export function u8ReadinessStep(
  from: U8ReadinessState,
  goal: U8ReadinessState | null,
): U8ReadinessState | null {
  let to: U8ReadinessState | null = null;
  if (goal === null) to = null;
  else if (goal === "BLOCKED")
    to = ["TBD", "PENDING", "EVIDENCED", "READY"].includes(from)
      ? "BLOCKED"
      : null;
  else if (from === "TBD") to = "PENDING";
  else if (from === "PENDING" && (goal === "EVIDENCED" || goal === "READY"))
    to = "EVIDENCED";
  else if (from === "BLOCKED")
    to = goal === "EVIDENCED" || goal === "READY" ? "EVIDENCED" : "PENDING";
  else if (from === "EVIDENCED" && goal === "READY") to = "READY";
  if (
    to !== null &&
    !(U8_READINESS_EDGES[from] as readonly string[]).includes(to)
  )
    throw new Error(`FB_U8_READINESS_EDGE_VIOLATION:${from}->${to}`);
  return to;
}

/** Inputs to the §5.3 target decision, in the order the server evaluates them. */
export type U8TargetReadObservation = Readonly<{
  registryExact: boolean;
  refContractExact: boolean;
  refBindingExact: boolean;
  readerRaised: boolean;
  readerRowCount: number;
  returnedBindingExact: boolean;
  status: "CONFIRMED" | "REJECTED" | "UNKNOWN" | "REVOKED" | string;
  fresh: boolean;
  readerReason: string | null;
}>;

/** null = exact fresh CONFIRMED (the only positive outcome); otherwise one closed restrictive reason. */
export function u8SelectTargetReason(
  o: U8TargetReadObservation,
): U8TargetReasonCode | null {
  if (!o.registryExact || !o.refContractExact) return "UNKNOWN_TARGET_CONTRACT";
  if (!o.refBindingExact) return "U8_TARGET_BINDING_MISMATCH";
  if (o.readerRaised || o.readerRowCount !== 1)
    return "UNKNOWN_TARGET_CONTRACT";
  if (
    !o.returnedBindingExact ||
    o.readerReason === "U8_TARGET_BINDING_MISMATCH"
  )
    return "U8_TARGET_BINDING_MISMATCH";
  if (o.status === "UNKNOWN") return "U8_TARGET_STATUS_UNKNOWN";
  if (o.status === "REJECTED") return "U8_TARGET_STATUS_REJECTED";
  if (o.status === "REVOKED") return "U8_TARGET_STATUS_REVOKED";
  if (o.status !== "CONFIRMED") return "UNKNOWN_TARGET_CONTRACT";
  if (!o.fresh || o.readerReason === "U8_TARGET_STATUS_STALE")
    return "U8_TARGET_STATUS_STALE";
  if (o.readerReason !== null) return "UNKNOWN_TARGET_CONTRACT";
  return null;
}
