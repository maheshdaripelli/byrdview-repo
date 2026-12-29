/**
 * Unit 4 Controlled Execution / Action Layer — closed V1 wire contracts.
 * Field names mirror the PostgreSQL composite types in
 * db/migrations/unit4/202610010201_unit4_action_intent_and_action_root.sql exactly.
 * Local/synthetic only: no provider, credential, endpoint or real-world effect.
 */
export const U4_CLAIM_CEILING = "SIMULATOR_TEST_ONLY" as const;

export const U4_CONTRACT_VERSIONS = Object.freeze({
  actionIntent: "freebyrd.u4.action-intent/1",
  dispatchClaim: "freebyrd.u4.dispatch-claim/1",
  executionAttempt: "freebyrd.u4.execution-attempt/1",
  simulatorResult: "freebyrd.u4.simulator-result/1",
  reconciliationRequest: "freebyrd.u4.reconciliation-request/1",
  verificationHandoff: "freebyrd.u4.verification-handoff/1",
  claimRecovery: "freebyrd.u4.claim-recovery/1",
} as const);

/** Exact migration-owned twelve-state vocabulary (M202). */
export const U4_ACTION_STATES = Object.freeze([
  "RESERVED",
  "DISPATCH_ELIGIBLE",
  "ATTEMPTED",
  "SUBMITTED",
  "SIMULATED_ACCEPTANCE_SHAPE",
  "PENDING",
  "UNKNOWN",
  "REJECTED",
  "BLOCKED",
  "CANCELLED",
  "EXPIRED",
  "VERIFIED_SYNTHETIC_EVIDENCE",
] as const);
export type U4ActionState = (typeof U4_ACTION_STATES)[number];

/** States that keep a causal lane occupied (successor lane entries cannot be claimed). */
export const U4_LANE_OPEN_STATES = Object.freeze([
  "RESERVED",
  "DISPATCH_ELIGIBLE",
  "ATTEMPTED",
  "PENDING",
  "UNKNOWN",
] as const satisfies readonly U4ActionState[]);

export const U4_RECHECK_OUTCOMES = Object.freeze([
  "ALLOW_LOCAL_SIMULATOR",
  "BLOCKED",
  "UNKNOWN_HOLD",
] as const);
export type U4RecheckOutcome = (typeof U4_RECHECK_OUTCOMES)[number];

export const U4_ADAPTER_CODES = Object.freeze([
  "NULL_ADAPTER",
  "LOCAL_SIMULATOR",
] as const);
export type U4AdapterCode = (typeof U4_ADAPTER_CODES)[number];

export const U4_SIMULATOR_RESULT_CLASSES = Object.freeze([
  "SUBMISSION_SHAPE",
  "SIMULATED_ACCEPTANCE_SHAPE",
  "REJECTED",
  "TIMEOUT",
  "PARTIAL",
  "CONTRADICTORY",
] as const);
export type U4SimulatorResultClass =
  (typeof U4_SIMULATOR_RESULT_CLASSES)[number];

/** Result class to resulting action state; matches action_execution_result_state_map. */
export const U4_RESULT_STATE_MAP = Object.freeze({
  SUBMISSION_SHAPE: "SUBMITTED",
  SIMULATED_ACCEPTANCE_SHAPE: "SIMULATED_ACCEPTANCE_SHAPE",
  REJECTED: "REJECTED",
  TIMEOUT: "UNKNOWN",
  PARTIAL: "UNKNOWN",
  CONTRADICTORY: "UNKNOWN",
} as const satisfies Record<U4SimulatorResultClass, U4ActionState>);

/** Seven external SECURITY DEFINER ports and their sole runtime grantee (work order §8.2). */
export const U4_PORT_RUNTIME_MATRIX = Object.freeze({
  accept_authorized_action_intent_v1: "fb_api_runtime",
  claim_local_dispatch_v1: "fb_worker_runtime",
  release_expired_local_claim_v1: "fb_worker_runtime",
  recheck_and_begin_simulated_attempt_v1: "fb_provider_action_runtime",
  record_simulator_result_v1: "fb_provider_action_runtime",
  request_reconciliation_v1: "fb_verification",
  record_synthetic_verification_handoff_v1: "fb_verification",
} as const);
export type U4PortName = keyof typeof U4_PORT_RUNTIME_MATRIX;

export const U4_ACTION_CODES = Object.freeze([
  "U4_SYNTHETIC_LOCAL_ACTION",
  "U4_SYNTHETIC_LOCAL_FOLLOW_UP",
] as const);
export const U4_PARAMETER_KINDS = Object.freeze({
  SYNTHETIC_LABEL: "TEXT",
  SYNTHETIC_REFERENCE: "UUID",
  SYNTHETIC_COUNT: "INTEGER",
  SYNTHETIC_AMOUNT: "MINOR_AMOUNT",
  SYNTHETIC_DURATION: "DURATION",
  SYNTHETIC_USE_COUNT: "USE_COUNT",
  SYNTHETIC_FLAG: "BOOLEAN",
} as const);
export type U4ParameterCode = keyof typeof U4_PARAMETER_KINDS;

export type U4ActionSubjectV1 = Readonly<{
  subject_ordinal: number;
  subject_type: "SYNTHETIC_SUBJECT";
  subject_id: string;
  subject_reference_hash: string;
}>;

/** Exactly one value branch is non-null per value_kind; bigint values travel as decimal strings. */
export type U4BoundParameterV1 = Readonly<{
  parameter_code: U4ParameterCode;
  value_kind: (typeof U4_PARAMETER_KINDS)[U4ParameterCode];
  text_value: string | null;
  uuid_value: string | null;
  integer_value: string | null;
  minor_amount_value: string | null;
  currency_code: string | null;
  duration_seconds: number | null;
  use_count: number | null;
  boolean_value: boolean | null;
}>;

export type U4AuthorizedActionIntentV1 = Readonly<{
  contract_version: typeof U4_CONTRACT_VERSIONS.actionIntent;
  intent_id: string;
  tenant_id: string;
  location_id: string | null;
  scope_kind: "TENANT" | "LOCATION";
  actor_principal_id: string;
  correlation_id: string;
  case_reference_hash: string | null;
  event_reference_hash: string | null;
  causation_id: string | null;
  action_code: (typeof U4_ACTION_CODES)[number];
  capability_code: "U4_LOCAL_SIMULATOR";
  workflow_code: "U4_SYNTHETIC_WORKFLOW";
  purpose_code: "U4_SYNTHETIC_ACCEPTANCE_TEST";
  stable_action_key: string;
  normalized_consequence_key: string;
  decision_reference_hash: string;
  restriction_reference_hash: string;
  policy_decision_id: string;
  configuration_revision_id: string;
  configuration_state_event_id: string;
  authority_assignment_id: string;
  authority_reference_hash: string;
  evidence_reference_hash: string;
  synthetic_capability_reference_hash: string;
  f_level: "F0";
  result_classification: "SYNTHETIC_LOCAL_ONLY";
  approval_reference_hash: string | null;
  cap_reference_hash: string | null;
  recipient_reference_hash: string;
  subjects: readonly U4ActionSubjectV1[];
  parameters: readonly U4BoundParameterV1[];
  expected_outcome_code: "SUBMISSION_SHAPE" | "SIMULATED_ACCEPTANCE_SHAPE";
  verification_mode: "VERIFICATION" | "RECONCILIATION";
  stability_reference_hash: string;
  fallback_reference_hash: string;
  classification_reference_hash: string;
  capability_profile_code: "U4_LOCAL_SIMULATOR_SEALED_V1";
  capability_profile_digest: string;
  recheck_profile_digest: string;
  u6_capability_reference_id: string | null;
  u6_capability_reference_digest: string | null;
  normalized_consequence_id: string;
  action_reservation_id: string;
  reservation_audit_event_id: string;
  canonical_event_id: string;
  intent_digest: string;
}>;

type U4ScopedRequest = Readonly<{
  request_id: string;
  tenant_id: string;
  location_id: string | null;
  scope_kind: "TENANT" | "LOCATION";
  principal_id: string;
  correlation_id: string;
}>;

export type U4DispatchClaimRequestV1 = U4ScopedRequest &
  Readonly<{
    contract_version: typeof U4_CONTRACT_VERSIONS.dispatchClaim;
    worker_id: string;
    lease_seconds: number;
  }>;

export type U4ExecutionAttemptRequestV1 = U4ScopedRequest &
  Readonly<{
    contract_version: typeof U4_CONTRACT_VERSIONS.executionAttempt;
    action_id: string;
    attempt_id: string;
    claim_token: string;
    lease_generation: string;
    adapter_code: U4AdapterCode;
  }>;

export type U4SimulatorResultV1 = U4ScopedRequest &
  Readonly<{
    contract_version: typeof U4_CONTRACT_VERSIONS.simulatorResult;
    action_id: string;
    attempt_id: string;
    claim_token: string;
    lease_generation: string;
    result_class: U4SimulatorResultClass;
    origin: "LOCAL_SIMULATOR";
    claim_ceiling: typeof U4_CLAIM_CEILING;
    authoritativeness: "NON_AUTHORITATIVE";
    protocol_version: string;
    fixture_version: string;
    redaction_version: string;
    simulator_digest: string;
    run_reference: string;
  }>;

export type U4ClaimRecoveryRequestV1 = U4ScopedRequest &
  Readonly<{
    contract_version: typeof U4_CONTRACT_VERSIONS.claimRecovery;
    action_id: string;
    lease_generation: string;
    worker_id: string;
  }>;

/** Composite field order exactly as declared in M201 (used by contract tests). */
export const U4_COMPOSITE_FIELD_ORDER = Object.freeze({
  fb_u4_action_subject_v1: [
    "subject_ordinal",
    "subject_type",
    "subject_id",
    "subject_reference_hash",
  ],
  fb_u4_bound_parameter_v1: [
    "parameter_code",
    "value_kind",
    "text_value",
    "uuid_value",
    "integer_value",
    "minor_amount_value",
    "currency_code",
    "duration_seconds",
    "use_count",
    "boolean_value",
  ],
  fb_u4_authorized_action_intent_v1: [
    "contract_version",
    "intent_id",
    "tenant_id",
    "location_id",
    "scope_kind",
    "actor_principal_id",
    "correlation_id",
    "case_reference_hash",
    "event_reference_hash",
    "causation_id",
    "action_code",
    "capability_code",
    "workflow_code",
    "purpose_code",
    "stable_action_key",
    "normalized_consequence_key",
    "decision_reference_hash",
    "restriction_reference_hash",
    "policy_decision_id",
    "configuration_revision_id",
    "configuration_state_event_id",
    "authority_assignment_id",
    "authority_reference_hash",
    "evidence_reference_hash",
    "synthetic_capability_reference_hash",
    "f_level",
    "result_classification",
    "approval_reference_hash",
    "cap_reference_hash",
    "recipient_reference_hash",
    "subjects",
    "parameters",
    "expected_outcome_code",
    "verification_mode",
    "stability_reference_hash",
    "fallback_reference_hash",
    "classification_reference_hash",
    "capability_profile_code",
    "capability_profile_digest",
    "recheck_profile_digest",
    "u6_capability_reference_id",
    "u6_capability_reference_digest",
    "normalized_consequence_id",
    "action_reservation_id",
    "reservation_audit_event_id",
    "canonical_event_id",
    "intent_digest",
  ],
  fb_u4_dispatch_claim_request_v1: [
    "contract_version",
    "request_id",
    "tenant_id",
    "location_id",
    "scope_kind",
    "principal_id",
    "correlation_id",
    "worker_id",
    "lease_seconds",
  ],
  fb_u4_execution_attempt_request_v1: [
    "contract_version",
    "request_id",
    "tenant_id",
    "location_id",
    "scope_kind",
    "principal_id",
    "correlation_id",
    "action_id",
    "attempt_id",
    "claim_token",
    "lease_generation",
    "adapter_code",
  ],
  fb_u4_simulator_result_v1: [
    "contract_version",
    "request_id",
    "tenant_id",
    "location_id",
    "scope_kind",
    "principal_id",
    "correlation_id",
    "action_id",
    "attempt_id",
    "claim_token",
    "lease_generation",
    "result_class",
    "origin",
    "claim_ceiling",
    "authoritativeness",
    "protocol_version",
    "fixture_version",
    "redaction_version",
    "simulator_digest",
    "run_reference",
  ],
  fb_u4_reconciliation_request_v1: [
    "contract_version",
    "request_id",
    "tenant_id",
    "location_id",
    "scope_kind",
    "principal_id",
    "correlation_id",
    "action_id",
    "request_kind",
    "disposition_code",
    "evidence_reference_hash",
  ],
  fb_u4_verification_handoff_v1: [
    "contract_version",
    "request_id",
    "tenant_id",
    "location_id",
    "scope_kind",
    "principal_id",
    "correlation_id",
    "action_id",
    "handoff_kind",
    "evidence_origin",
    "evidence_result_id",
    "evidence_digest",
  ],
  fb_u4_claim_recovery_request_v1: [
    "contract_version",
    "request_id",
    "tenant_id",
    "location_id",
    "scope_kind",
    "principal_id",
    "correlation_id",
    "action_id",
    "lease_generation",
    "worker_id",
  ],
} as const);

/** U4-owned relations (all in freebyrd_action_ledger_delivery, owner fb_migration, FORCE RLS). */
export const unit4OwnedTables = Object.freeze([
  "freebyrd_action_ledger_delivery.controlled_action",
  "freebyrd_action_ledger_delivery.action_intent_snapshot",
  "freebyrd_action_ledger_delivery.action_intent_subject",
  "freebyrd_action_ledger_delivery.action_bound_parameter",
  "freebyrd_action_ledger_delivery.action_outcome_plan_snapshot",
  "freebyrd_action_ledger_delivery.action_state_catalog",
  "freebyrd_action_ledger_delivery.action_state_current",
  "freebyrd_action_ledger_delivery.action_state_transition",
  "freebyrd_action_ledger_delivery.action_execution_recheck",
  "freebyrd_action_ledger_delivery.action_local_simulator_fixture",
  "freebyrd_action_ledger_delivery.action_local_simulator_fixture_revocation",
  "freebyrd_action_ledger_delivery.action_consumer_inbox",
  "freebyrd_action_ledger_delivery.action_delivery_claim",
  "freebyrd_action_ledger_delivery.action_delivery_attempt",
  "freebyrd_action_ledger_delivery.action_consumer_checkpoint",
  "freebyrd_action_ledger_delivery.action_replay_reference",
  "freebyrd_action_ledger_delivery.action_execution_receipt",
  "freebyrd_action_ledger_delivery.action_execution_result",
  "freebyrd_action_ledger_delivery.action_reconciliation_request",
  "freebyrd_action_ledger_delivery.action_reconciliation_event",
  "freebyrd_action_ledger_delivery.action_verification_handoff",
] as const);
