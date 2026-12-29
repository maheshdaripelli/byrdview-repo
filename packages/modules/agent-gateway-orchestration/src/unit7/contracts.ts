/**
 * Unit 7 Agent Gateway contracts. Field names and order mirror the PostgreSQL composite types and return tables in
 * db/migrations/unit7/202610010501..503 exactly. LOCAL_SYNTHETIC only; no route is AVAILABLE.
 */
export const U7_SCHEMA = "freebyrd_agent_gateway_orchestration" as const;

export const U7_LANES = Object.freeze([
  "ONBOARDING",
  "CSA",
  "VGM",
  "INBOUND_SHIFTFREE_SALES",
] as const);
export type U7Lane = (typeof U7_LANES)[number];

export const U7_CLASSIFICATIONS = Object.freeze([
  "PUBLIC",
  "INTERNAL",
  "CONFIDENTIAL",
  "RESTRICTED",
] as const);
export type U7Classification = (typeof U7_CLASSIFICATIONS)[number];

export const U7_GRANT_OPERATIONS = Object.freeze([
  "INTENT",
  "READ",
  "SUBSCRIBE",
  "SDR_CREATE",
  "SDR_RESPOND",
  "EXPORT_AUTHORIZE",
] as const);
export type U7GrantOperation = (typeof U7_GRANT_OPERATIONS)[number];

export const U7_GRANT_STATES = Object.freeze([
  "DRAFT",
  "ACTIVE",
  "SUSPENDED",
  "REVOKED",
  "EXPIRED",
] as const);
export const U7_GATEWAY_REQUEST_STATES = Object.freeze([
  "RECEIVED",
  "VALIDATED",
  "FORWARDED",
  "COMPLETED",
  "REJECTED",
  "RETRYABLE_FAILURE",
  "UNKNOWN_TARGET_OUTCOME",
] as const);
export const U7_SDR_STATES = Object.freeze([
  "PENDING",
  "RESPONDED",
  "ESCALATED",
  "EXPIRED",
  "CANCELLED",
] as const);
export const U7_SUBSCRIPTION_STATES = Object.freeze([
  "DRAFT",
  "ACTIVE",
  "PAUSED",
  "REVOKED",
  "EXPIRED",
] as const);
export const U7_DELIVERY_STATES = Object.freeze([
  "PENDING",
  "DELIVERED",
  "ACKNOWLEDGED",
  "UNKNOWN_TARGET_OUTCOME",
  "FAILED",
] as const);

/** Literal U7 port contracts (all version 1). */
export const U7_CONTRACTS = Object.freeze({
  intent: "freebyrd.u7.agent-intent",
  read: "freebyrd.u7.agent-read",
  exportStatus: "freebyrd.u7.export-grant-status",
  sdrCreate: "freebyrd.u7.sdr-create",
  sdrResponse: "freebyrd.u7.sdr-response",
  subscriptionManage: "freebyrd.u7.subscription-manage",
  grantRevoke: "freebyrd.u7.agent-grant-revoke",
} as const);
/** The only U5 consumer contract (§5.3.1). */
export const U7_CANONICAL_DELIVERY_CONTRACT = Object.freeze({
  name: "freebyrd.canonical-delivery",
  version: "1",
  subscriberCode: "U7_AGENT_GATEWAY",
} as const);

/** Grant object bindings used by the SDR, subscription/read and export-status ports. */
export const U7_GRANT_OBJECTS = Object.freeze({
  sdrRecipient: "SDR_RECIPIENT",
  sdrOriginPrincipal: "SDR_ORIGIN_PRINCIPAL",
  canonicalEventType: "CANONICAL_EVENT_TYPE",
  exportDefinition: "EXPORT_DEFINITION",
} as const);

const SP =
  "search_path=pg_catalog, freebyrd_agent_gateway_orchestration, freebyrd_control, freebyrd_evidence_audit, pg_temp";
const SP_U5 =
  "search_path=pg_catalog, freebyrd_agent_gateway_orchestration, freebyrd_control, freebyrd_evidence_audit, freebyrd_event_ingress_normalization, pg_temp";

/** §3.4 the exact seven-function roster: argument type, closed proconfig and the sole present non-owner grantee. */
export const U7_FUNCTIONS = Object.freeze({
  submit_agent_intent_v1: {
    argType: "fb_u7_agent_intent_request_v1",
    proconfig: SP,
    grantees: ["fb_agent_gateway_runtime"],
  },
  request_agent_read_v1: {
    argType: "fb_u7_agent_read_request_v1",
    proconfig: SP_U5,
    grantees: ["fb_agent_gateway_runtime"],
  },
  read_agent_export_grant_status_v1: {
    argType: "fb_u7_export_grant_status_request_v1",
    proconfig: SP,
    grantees: [],
  },
  create_structured_decision_request_v1: {
    argType: "fb_u7_sdr_create_request_v1",
    proconfig: SP,
    grantees: ["fb_agent_gateway_runtime"],
  },
  respond_to_structured_decision_request_v1: {
    argType: "fb_u7_sdr_response_request_v1",
    proconfig: SP,
    grantees: ["fb_agent_gateway_runtime"],
  },
  manage_agent_event_subscription_v1: {
    argType: "fb_u7_subscription_manage_request_v1",
    proconfig: SP_U5,
    grantees: ["fb_agent_gateway_runtime"],
  },
  revoke_agent_grant_v1: {
    argType: "fb_u7_agent_grant_revoke_request_v1",
    proconfig: SP,
    grantees: ["fb_agent_grant_authority_runtime"],
  },
} as const);

/** §3.4 names that must never exist (no alias, overload or wrapper). */
export const U7_EXCLUDED_CALLABLES = Object.freeze([
  "register_agent_principal_v1",
  "issue_agent_grant_v1",
  "read_gateway_request_status_v1",
  "read_agent_subscription_status_v1",
  "manage_agent_subscription_v1",
  "respond_structured_decision_request_v1",
  "record_agent_delivery_ack_v1",
] as const);

/** §4.2/§5.4 closed target registry: exactly four rows, all UNAVAILABLE. */
export const U7_TARGET_ROUTES = Object.freeze([
  {
    routeId: "b7000000-0000-4000-8000-000000000001",
    routeCode: "ONBOARDING_CONFIGURATION_REQUEST",
    lane: "ONBOARDING",
    operations: ["INTENT"],
    targetContract: "freebyrd.onboarding-configuration-request",
    ownerModule: "configuration-authority",
    ownerUnit: "U3",
  },
  {
    routeId: "b7000000-0000-4000-8000-000000000002",
    routeCode: "CSA_REMEDY_READ",
    lane: "CSA",
    operations: ["INTENT", "READ"],
    targetContract: "freebyrd.customer-remedy-proposal",
    ownerModule: "policy-action",
    ownerUnit: "U3",
  },
  {
    routeId: "b7000000-0000-4000-8000-000000000003",
    routeCode: "VGM_MANAGEMENT_READ",
    lane: "VGM",
    operations: ["INTENT", "READ"],
    targetContract: "freebyrd.operations-management-proposal",
    ownerModule: "case-task-lifecycle",
    ownerUnit: "FUTURE",
  },
  {
    routeId: "b7000000-0000-4000-8000-000000000004",
    routeCode: "INBOUND_SHIFTFREE_SALES_PROPOSAL",
    lane: "INBOUND_SHIFTFREE_SALES",
    operations: ["INTENT"],
    targetContract: "freebyrd.hubspot-commercial-proposal",
    ownerModule: "hubspot-commercial",
    ownerUnit: "FUTURE",
  },
] as const);

/** Externally visible reason codes. Detailed causes appear only in the audit path. */
export const U7_REASONS = Object.freeze({
  restricted: "U7_RESTRICTED",
  targetUnavailable: "U7_TARGET_UNAVAILABLE",
  u3TargetUnavailable: "U7_U3_TARGET_UNAVAILABLE",
  versionConflict: "U7_EXPECTED_VERSION_CONFLICT",
} as const);

type Bytes = Buffer;
type Uuid = string;
type Ts = Date | null;

/** §5.1 universal U7 envelope. */
export type U7Envelope = {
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
  classification: U7Classification;
  provenance_digest: Bytes;
  request_digest: Bytes;
  occurred_at_utc: Ts;
};

type ChainTriple = {
  lane_code: U7Lane;
  lane_grant_id: Uuid;
  lane_grant_version: number;
  lane_grant_digest: Bytes;
  contract_grant_id: Uuid;
  contract_grant_version: number;
  contract_grant_digest: Bytes;
  data_scope_id: Uuid;
  data_scope_version: number;
  data_scope_digest: Bytes;
  redaction_policy_id: Uuid;
  redaction_policy_digest: Bytes;
};

export type U7AgentIntentRequestV1 = U7Envelope &
  ChainTriple & {
    route_code: string;
    target_contract_name: string;
    target_contract_version: string;
    target_object_type: string;
    target_object_ref: string;
    intent_type: string;
    purpose_code: string;
    payload_digest: Bytes;
    evidence_digest: Bytes | null;
    policy_claim_digest: Bytes | null;
    target_idempotency_key: Uuid;
    target_expires_at_utc: Date;
  };

export type U7AgentReadRequestV1 = U7Envelope &
  ChainTriple & {
    route_code: string | null;
    read_contract_name: string;
    read_contract_version: string;
    target_object_type: string | null;
    target_object_ref: string | null;
    subscription_id: Uuid | null;
    purpose_code: string;
    max_deliveries: number | null;
  };

export type U7ExportGrantStatusRequestV1 = U7Envelope & {
  agent_principal_id: Uuid;
  contract_grant_id: Uuid;
  contract_grant_digest: Bytes;
  data_scope_id: Uuid;
  data_scope_digest: Bytes;
  export_definition_code: string;
  purpose_code: string;
  redaction_policy_id: Uuid;
  redaction_policy_digest: Bytes;
  expected_grant_version: number;
};

export type U7SdrFactV1 = {
  fact_ordinal: number;
  source_label: string;
  fact_ref_type: string;
  fact_ref: Uuid;
  fact_digest: Bytes;
  observed_at_utc: Date;
  fact_classification: U7Classification;
};

export type U7SdrCreateRequestV1 = U7Envelope & {
  request_mode: "CREATE" | "APPEND_EVIDENCE";
  sdr_id: Uuid | null;
  expected_state_version: number | null;
  csa_lane_grant_id: Uuid;
  csa_lane_grant_version: number;
  csa_lane_grant_digest: Bytes;
  csa_contract_grant_id: Uuid;
  csa_contract_grant_version: number;
  csa_contract_grant_digest: Bytes;
  csa_data_scope_id: Uuid;
  csa_data_scope_version: number;
  csa_data_scope_digest: Bytes;
  redaction_policy_id: Uuid;
  redaction_policy_digest: Bytes;
  vgm_principal_id: Uuid | null;
  vgm_lane_grant_id: Uuid | null;
  vgm_contract_grant_id: Uuid | null;
  interaction_owner_ref: Uuid | null;
  customer_interaction_type: string | null;
  customer_interaction_ref: Uuid | null;
  authority_boundary_ref: Uuid | null;
  policy_ref: Uuid | null;
  question_code: string | null;
  options_digest: Bytes | null;
  proposed_action_digest: Bytes | null;
  facts: U7SdrFactV1[];
  expires_at_utc: Ts;
  response_deadline_utc: Ts;
};

export type U7SdrResponseRequestV1 = U7Envelope & {
  sdr_id: Uuid;
  expected_state_version: number;
  vgm_lane_grant_id: Uuid;
  vgm_lane_grant_version: number;
  vgm_lane_grant_digest: Bytes;
  vgm_contract_grant_id: Uuid;
  vgm_contract_grant_version: number;
  vgm_contract_grant_digest: Bytes;
  vgm_data_scope_id: Uuid;
  vgm_data_scope_version: number;
  vgm_data_scope_digest: Bytes;
  redaction_policy_id: Uuid;
  redaction_policy_digest: Bytes;
  response_code: "APPROVE" | "DENY" | "REQUEST_EVIDENCE" | "ESCALATE";
  basis_digest: Bytes;
  evidence_request_digest: Bytes | null;
};

export type U7SubscriptionManageRequestV1 = U7Envelope &
  ChainTriple & {
    operation: "CREATE" | "PAUSE" | "RESUME" | "REVOKE" | "ACK";
    subscription_id: Uuid | null;
    expected_state_version: number | null;
    delivery_contract_name: string;
    delivery_contract_version: string;
    event_type_filter: string | null;
    purpose_code: string;
    source_delivery_id: Uuid | null;
    source_delivery_digest: Bytes | null;
    expires_at_utc: Ts;
  };

export type U7AgentGrantRevokeRequestV1 = U7Envelope & {
  agent_principal_id: Uuid;
  grant_kind: "LANE" | "CONTRACT" | "DATA_SCOPE";
  grant_id: Uuid;
  expected_grant_version: number;
  reason_code: string;
  evidence_digest: Bytes;
  effective_at_utc: Date;
};

/** Rev-5 operational port result (intent, read summary, SDR create, subscription manage, revoke). */
export type U7PortResult = {
  request_or_subject_id: Uuid | null;
  classification:
    "SUCCESS" | "RESTRICTED" | "REJECTED" | "RETRYABLE_FAILURE" | "UNKNOWN";
  state: string | null;
  response_digest: Bytes | null;
  reason_code: string;
};

/** Exact ordered fields of every U7 composite (mirrors CREATE TYPE in M501/M502; checked by the contract suite). */
export const U7_REQUEST_FIELDS = Object.freeze({
  fb_u7_agent_grant_revoke_request_v1: [
    "contract_name",
    "contract_version",
    "request_id",
    "idempotency_key",
    "tenant_id",
    "location_id",
    "scope_kind",
    "principal_ref",
    "actor_ref",
    "correlation_id",
    "causation_id",
    "classification",
    "provenance_digest",
    "request_digest",
    "occurred_at_utc",
    "agent_principal_id",
    "grant_kind",
    "grant_id",
    "expected_grant_version",
    "reason_code",
    "evidence_digest",
    "effective_at_utc",
  ],
  fb_u7_agent_intent_request_v1: [
    "contract_name",
    "contract_version",
    "request_id",
    "idempotency_key",
    "tenant_id",
    "location_id",
    "scope_kind",
    "principal_ref",
    "actor_ref",
    "correlation_id",
    "causation_id",
    "classification",
    "provenance_digest",
    "request_digest",
    "occurred_at_utc",
    "lane_code",
    "lane_grant_id",
    "lane_grant_version",
    "lane_grant_digest",
    "contract_grant_id",
    "contract_grant_version",
    "contract_grant_digest",
    "data_scope_id",
    "data_scope_version",
    "data_scope_digest",
    "redaction_policy_id",
    "redaction_policy_digest",
    "route_code",
    "target_contract_name",
    "target_contract_version",
    "target_object_type",
    "target_object_ref",
    "intent_type",
    "purpose_code",
    "payload_digest",
    "evidence_digest",
    "policy_claim_digest",
    "target_idempotency_key",
    "target_expires_at_utc",
  ],
  fb_u7_agent_read_request_v1: [
    "contract_name",
    "contract_version",
    "request_id",
    "idempotency_key",
    "tenant_id",
    "location_id",
    "scope_kind",
    "principal_ref",
    "actor_ref",
    "correlation_id",
    "causation_id",
    "classification",
    "provenance_digest",
    "request_digest",
    "occurred_at_utc",
    "lane_code",
    "lane_grant_id",
    "lane_grant_version",
    "lane_grant_digest",
    "contract_grant_id",
    "contract_grant_version",
    "contract_grant_digest",
    "data_scope_id",
    "data_scope_version",
    "data_scope_digest",
    "redaction_policy_id",
    "redaction_policy_digest",
    "route_code",
    "read_contract_name",
    "read_contract_version",
    "target_object_type",
    "target_object_ref",
    "subscription_id",
    "purpose_code",
    "max_deliveries",
  ],
  fb_u7_export_grant_status_request_v1: [
    "contract_name",
    "contract_version",
    "request_id",
    "idempotency_key",
    "tenant_id",
    "location_id",
    "scope_kind",
    "principal_ref",
    "actor_ref",
    "correlation_id",
    "causation_id",
    "classification",
    "provenance_digest",
    "request_digest",
    "occurred_at_utc",
    "agent_principal_id",
    "contract_grant_id",
    "contract_grant_digest",
    "data_scope_id",
    "data_scope_digest",
    "export_definition_code",
    "purpose_code",
    "redaction_policy_id",
    "redaction_policy_digest",
    "expected_grant_version",
  ],
  fb_u7_sdr_fact_v1: [
    "fact_ordinal",
    "source_label",
    "fact_ref_type",
    "fact_ref",
    "fact_digest",
    "observed_at_utc",
    "fact_classification",
  ],
  fb_u7_sdr_create_request_v1: [
    "contract_name",
    "contract_version",
    "request_id",
    "idempotency_key",
    "tenant_id",
    "location_id",
    "scope_kind",
    "principal_ref",
    "actor_ref",
    "correlation_id",
    "causation_id",
    "classification",
    "provenance_digest",
    "request_digest",
    "occurred_at_utc",
    "request_mode",
    "sdr_id",
    "expected_state_version",
    "csa_lane_grant_id",
    "csa_lane_grant_version",
    "csa_lane_grant_digest",
    "csa_contract_grant_id",
    "csa_contract_grant_version",
    "csa_contract_grant_digest",
    "csa_data_scope_id",
    "csa_data_scope_version",
    "csa_data_scope_digest",
    "redaction_policy_id",
    "redaction_policy_digest",
    "vgm_principal_id",
    "vgm_lane_grant_id",
    "vgm_contract_grant_id",
    "interaction_owner_ref",
    "customer_interaction_type",
    "customer_interaction_ref",
    "authority_boundary_ref",
    "policy_ref",
    "question_code",
    "options_digest",
    "proposed_action_digest",
    "facts",
    "expires_at_utc",
    "response_deadline_utc",
  ],
  fb_u7_sdr_response_request_v1: [
    "contract_name",
    "contract_version",
    "request_id",
    "idempotency_key",
    "tenant_id",
    "location_id",
    "scope_kind",
    "principal_ref",
    "actor_ref",
    "correlation_id",
    "causation_id",
    "classification",
    "provenance_digest",
    "request_digest",
    "occurred_at_utc",
    "sdr_id",
    "expected_state_version",
    "vgm_lane_grant_id",
    "vgm_lane_grant_version",
    "vgm_lane_grant_digest",
    "vgm_contract_grant_id",
    "vgm_contract_grant_version",
    "vgm_contract_grant_digest",
    "vgm_data_scope_id",
    "vgm_data_scope_version",
    "vgm_data_scope_digest",
    "redaction_policy_id",
    "redaction_policy_digest",
    "response_code",
    "basis_digest",
    "evidence_request_digest",
  ],
  fb_u7_subscription_manage_request_v1: [
    "contract_name",
    "contract_version",
    "request_id",
    "idempotency_key",
    "tenant_id",
    "location_id",
    "scope_kind",
    "principal_ref",
    "actor_ref",
    "correlation_id",
    "causation_id",
    "classification",
    "provenance_digest",
    "request_digest",
    "occurred_at_utc",
    "operation",
    "subscription_id",
    "expected_state_version",
    "lane_code",
    "lane_grant_id",
    "lane_grant_version",
    "lane_grant_digest",
    "contract_grant_id",
    "contract_grant_version",
    "contract_grant_digest",
    "data_scope_id",
    "data_scope_version",
    "data_scope_digest",
    "redaction_policy_id",
    "redaction_policy_digest",
    "delivery_contract_name",
    "delivery_contract_version",
    "event_type_filter",
    "purpose_code",
    "source_delivery_id",
    "source_delivery_digest",
    "expires_at_utc",
  ],
} as const);
