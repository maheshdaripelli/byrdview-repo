/**
 * Unit 7 port request builders and grantee-role invocations (local/synthetic only). Every request digest is computed
 * by the typed module digest that mirrors the server recomputation; callers may override any field, including the
 * digest, to prove server-side rejection.
 */
import type { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { unit7 as u7 } from "../../../packages/modules/agent-gateway-orchestration/src/index.js";
import * as kit7 from "./kit.js";
import {
  chainFields,
  envelope,
  GATEWAY_RUNTIME,
  GRANT_AUTHORITY,
  u7Call,
  U7_DEFINER,
  type Agent,
  type Chain,
} from "./harness.js";

type Overrides<T> = Partial<T> & Record<string, unknown>;
const sign = <T extends { request_digest?: Buffer }>(
  unsigned: Record<string, unknown>,
  digest: (r: never) => Buffer,
): T => {
  const { request_digest: provided, ...rest } = unsigned as {
    request_digest?: Buffer;
  };
  return {
    ...rest,
    request_digest: provided ?? digest(rest as never),
  } as unknown as T;
};

export const U5_EVENT_TYPE = "SYNTHETIC_OBSERVATION" as const;
export const INJECT_AUDIT_FAILURE = {
  "app.unit2_inject_audit_failure": "true",
};
export const INJECT_TRACE_FAILURE = { "app.u7_inject_trace_failure": "true" };

// ---------- intent ----------
export function intentSpec(
  route: (typeof u7.U7_TARGET_ROUTES)[number],
  objectKey = "SYNTHETIC-1",
) {
  return {
    operation: "INTENT" as const,
    contractName: route.targetContract,
    objectType: "SYNTHETIC_OBJECT",
    objectKey,
    purposeCode: kit7.U7_SYNTHETIC_PURPOSE,
  };
}
export function buildIntent(
  agent: Agent,
  chain: Chain,
  correlationId: string,
  routeCode: string,
  overrides: Overrides<u7.U7AgentIntentRequestV1> = {},
): u7.U7AgentIntentRequestV1 {
  return sign(
    {
      ...envelope(agent, correlationId, u7.U7_CONTRACTS.intent),
      ...chainFields(chain, agent.lane),
      route_code: routeCode,
      target_contract_name: chain.spec.contractName,
      target_contract_version: "1",
      target_object_type: chain.spec.objectType,
      target_object_ref: chain.spec.objectKey,
      intent_type: "SYNTHETIC_INTENT",
      purpose_code: chain.spec.purposeCode,
      payload_digest: kit7.u7SyntheticDigest(`payload|${correlationId}`),
      evidence_digest: null,
      policy_claim_digest: null,
      target_idempotency_key: randomUUID(),
      target_expires_at_utc: new Date(Date.now() + 3_600_000),
      ...overrides,
    },
    u7.agentIntentRequestDigest,
  );
}
export const submitIntent = (
  pool: Pool,
  agent: Agent,
  build: (cid: string) => unknown,
  settings: Record<string, string> = {},
  role: string = GATEWAY_RUNTIME,
) =>
  u7Call(
    pool,
    role,
    agent,
    "submit_agent_intent_v1",
    "fb_u7_agent_intent_request_v1",
    build,
    settings,
  );

// ---------- read ----------
export function buildRouteRead(
  agent: Agent,
  chain: Chain,
  correlationId: string,
  routeCode: string,
  overrides: Overrides<u7.U7AgentReadRequestV1> = {},
): u7.U7AgentReadRequestV1 {
  return sign(
    {
      ...envelope(agent, correlationId, u7.U7_CONTRACTS.read),
      ...chainFields(chain, agent.lane),
      route_code: routeCode,
      read_contract_name: chain.spec.contractName,
      read_contract_version: "1",
      target_object_type: chain.spec.objectType,
      target_object_ref: chain.spec.objectKey,
      subscription_id: null,
      purpose_code: chain.spec.purposeCode,
      max_deliveries: null,
      ...overrides,
    },
    u7.agentReadRequestDigest,
  );
}
export function buildDeliveryRead(
  agent: Agent,
  chain: Chain,
  correlationId: string,
  subscriptionId: string,
  overrides: Overrides<u7.U7AgentReadRequestV1> = {},
): u7.U7AgentReadRequestV1 {
  return sign(
    {
      ...envelope(agent, correlationId, u7.U7_CONTRACTS.read),
      ...chainFields(chain, agent.lane),
      route_code: null,
      read_contract_name: "freebyrd.canonical-delivery",
      read_contract_version: "1",
      target_object_type: null,
      target_object_ref: null,
      subscription_id: subscriptionId,
      purpose_code: chain.spec.purposeCode,
      max_deliveries: 100,
      ...overrides,
    },
    u7.agentReadRequestDigest,
  );
}
export const readPort = (
  pool: Pool,
  agent: Agent,
  build: (cid: string) => unknown,
  settings: Record<string, string> = {},
  role: string = GATEWAY_RUNTIME,
) =>
  u7Call(
    pool,
    role,
    agent,
    "request_agent_read_v1",
    "fb_u7_agent_read_request_v1",
    build,
    settings,
  );

// ---------- subscription ----------
export const subscribeSpec = (filter = U5_EVENT_TYPE) => ({
  operation: "SUBSCRIBE" as const,
  contractName: "freebyrd.canonical-delivery",
  objectType: "CANONICAL_EVENT_TYPE",
  objectKey: filter,
  purposeCode: kit7.U7_SYNTHETIC_PURPOSE,
});
export const deliveryReadSpec = (filter = U5_EVENT_TYPE) => ({
  ...subscribeSpec(filter),
  operation: "READ" as const,
});
export function buildSubscription(
  agent: Agent,
  chain: Chain,
  correlationId: string,
  operation: u7.U7SubscriptionManageRequestV1["operation"],
  overrides: Overrides<u7.U7SubscriptionManageRequestV1> = {},
): u7.U7SubscriptionManageRequestV1 {
  return sign(
    {
      ...envelope(agent, correlationId, u7.U7_CONTRACTS.subscriptionManage),
      operation,
      subscription_id: null,
      expected_state_version: null,
      ...chainFields(chain, agent.lane),
      delivery_contract_name: "freebyrd.canonical-delivery",
      delivery_contract_version: "1",
      event_type_filter: operation === "CREATE" ? chain.spec.objectKey : null,
      purpose_code: chain.spec.purposeCode,
      source_delivery_id: null,
      source_delivery_digest: null,
      expires_at_utc: null,
      ...overrides,
    },
    u7.subscriptionManageRequestDigest,
  );
}
export const manageSubscription = (
  pool: Pool,
  agent: Agent,
  build: (cid: string) => unknown,
  settings: Record<string, string> = {},
  role: string = GATEWAY_RUNTIME,
) =>
  u7Call(
    pool,
    role,
    agent,
    "manage_agent_event_subscription_v1",
    "fb_u7_subscription_manage_request_v1",
    build,
    settings,
  );

// ---------- SDR ----------
export const sdrCreateSpec = (vgmPrincipalId: string) => ({
  operation: "SDR_CREATE" as const,
  contractName: "freebyrd.u7.sdr-create",
  objectType: "SDR_RECIPIENT",
  objectKey: vgmPrincipalId,
  purposeCode: kit7.U7_SYNTHETIC_PURPOSE,
});
export const sdrRespondSpec = (csaPrincipalId: string) => ({
  operation: "SDR_RESPOND" as const,
  contractName: "freebyrd.u7.sdr-response",
  objectType: "SDR_ORIGIN_PRINCIPAL",
  objectKey: csaPrincipalId,
  purposeCode: kit7.U7_SYNTHETIC_PURPOSE,
});
export function sdrFacts(start: number, count = 2): u7.U7SdrFactV1[] {
  return Array.from({ length: count }, (_, i) => {
    const ref = randomUUID();
    return {
      fact_ordinal: start + i,
      source_label: "U5_CANONICAL_EVENT",
      fact_ref_type: "CANONICAL_EVENT",
      fact_ref: ref,
      fact_digest: kit7.u7SyntheticDigest(`fact|${ref}`),
      observed_at_utc: new Date(Date.now() - 60_000),
      fact_classification: "INTERNAL" as const,
    };
  });
}
export type Vgm = Readonly<{ agent: Agent; respond: Chain }>;
export function buildSdrCreate(
  csa: Agent,
  chain: Chain,
  vgm: Vgm,
  correlationId: string,
  overrides: Overrides<u7.U7SdrCreateRequestV1> = {},
): u7.U7SdrCreateRequestV1 {
  return sign(
    {
      ...envelope(csa, correlationId, u7.U7_CONTRACTS.sdrCreate),
      request_mode: "CREATE",
      sdr_id: null,
      expected_state_version: null,
      csa_lane_grant_id: chain.lane.id,
      csa_lane_grant_version: chain.lane.version,
      csa_lane_grant_digest: chain.lane.digest,
      csa_contract_grant_id: chain.contract.id,
      csa_contract_grant_version: chain.contract.version,
      csa_contract_grant_digest: chain.contract.digest,
      csa_data_scope_id: chain.dataScope.id,
      csa_data_scope_version: chain.dataScope.version,
      csa_data_scope_digest: chain.dataScope.digest,
      redaction_policy_id: chain.redaction.id,
      redaction_policy_digest: chain.redaction.digest,
      vgm_principal_id: vgm.agent.principalId,
      vgm_lane_grant_id: vgm.respond.lane.id,
      vgm_contract_grant_id: vgm.respond.contract.id,
      interaction_owner_ref: csa.principalId,
      customer_interaction_type: "SYNTHETIC_CONVERSATION",
      customer_interaction_ref: randomUUID(),
      authority_boundary_ref: randomUUID(),
      policy_ref: randomUUID(),
      question_code: "REMEDY_APPROVAL",
      options_digest: kit7.u7SyntheticDigest(`options|${correlationId}`),
      proposed_action_digest: kit7.u7SyntheticDigest(`action|${correlationId}`),
      facts: sdrFacts(1),
      expires_at_utc: new Date(Date.now() + 7_200_000),
      response_deadline_utc: new Date(Date.now() + 3_600_000),
      ...overrides,
    },
    u7.sdrCreateRequestDigest,
  );
}
export function buildSdrAppend(
  csa: Agent,
  chain: Chain,
  sdrId: string,
  expectedVersion: number,
  firstOrdinal: number,
  correlationId: string,
  overrides: Overrides<u7.U7SdrCreateRequestV1> = {},
): u7.U7SdrCreateRequestV1 {
  return sign(
    {
      ...envelope(csa, correlationId, u7.U7_CONTRACTS.sdrCreate),
      request_mode: "APPEND_EVIDENCE",
      sdr_id: sdrId,
      expected_state_version: expectedVersion,
      csa_lane_grant_id: chain.lane.id,
      csa_lane_grant_version: chain.lane.version,
      csa_lane_grant_digest: chain.lane.digest,
      csa_contract_grant_id: chain.contract.id,
      csa_contract_grant_version: chain.contract.version,
      csa_contract_grant_digest: chain.contract.digest,
      csa_data_scope_id: chain.dataScope.id,
      csa_data_scope_version: chain.dataScope.version,
      csa_data_scope_digest: chain.dataScope.digest,
      redaction_policy_id: chain.redaction.id,
      redaction_policy_digest: chain.redaction.digest,
      vgm_principal_id: null,
      vgm_lane_grant_id: null,
      vgm_contract_grant_id: null,
      interaction_owner_ref: null,
      customer_interaction_type: null,
      customer_interaction_ref: null,
      authority_boundary_ref: null,
      policy_ref: null,
      question_code: null,
      options_digest: null,
      proposed_action_digest: null,
      facts: sdrFacts(firstOrdinal),
      expires_at_utc: null,
      response_deadline_utc: null,
      ...overrides,
    },
    u7.sdrCreateRequestDigest,
  );
}
export const createSdr = (
  pool: Pool,
  agent: Agent,
  build: (cid: string) => unknown,
  settings: Record<string, string> = {},
  role: string = GATEWAY_RUNTIME,
) =>
  u7Call(
    pool,
    role,
    agent,
    "create_structured_decision_request_v1",
    "fb_u7_sdr_create_request_v1",
    build,
    settings,
  );
export function buildSdrResponse(
  vgm: Vgm,
  sdrId: string,
  expectedVersion: number,
  responseCode: u7.U7SdrResponseRequestV1["response_code"],
  correlationId: string,
  overrides: Overrides<u7.U7SdrResponseRequestV1> = {},
): u7.U7SdrResponseRequestV1 {
  const c = vgm.respond;
  return sign(
    {
      ...envelope(vgm.agent, correlationId, u7.U7_CONTRACTS.sdrResponse),
      sdr_id: sdrId,
      expected_state_version: expectedVersion,
      vgm_lane_grant_id: c.lane.id,
      vgm_lane_grant_version: c.lane.version,
      vgm_lane_grant_digest: c.lane.digest,
      vgm_contract_grant_id: c.contract.id,
      vgm_contract_grant_version: c.contract.version,
      vgm_contract_grant_digest: c.contract.digest,
      vgm_data_scope_id: c.dataScope.id,
      vgm_data_scope_version: c.dataScope.version,
      vgm_data_scope_digest: c.dataScope.digest,
      redaction_policy_id: c.redaction.id,
      redaction_policy_digest: c.redaction.digest,
      response_code: responseCode,
      basis_digest: kit7.u7SyntheticDigest(`basis|${correlationId}`),
      evidence_request_digest:
        responseCode === "REQUEST_EVIDENCE"
          ? kit7.u7SyntheticDigest(`evidence-request|${correlationId}`)
          : null,
      ...overrides,
    },
    u7.sdrResponseRequestDigest,
  );
}
export const respondSdr = (
  pool: Pool,
  agent: Agent,
  build: (cid: string) => unknown,
  settings: Record<string, string> = {},
  role: string = GATEWAY_RUNTIME,
) =>
  u7Call(
    pool,
    role,
    agent,
    "respond_to_structured_decision_request_v1",
    "fb_u7_sdr_response_request_v1",
    build,
    settings,
  );

// ---------- revocation (grant authority) ----------
export function buildRevoke(
  authority: Readonly<{ scope: Agent["scope"]; principalId: string }>,
  agentPrincipalId: string,
  grantKind: u7.U7AgentGrantRevokeRequestV1["grant_kind"],
  grantId: string,
  expectedVersion: number,
  correlationId: string,
  overrides: Overrides<u7.U7AgentGrantRevokeRequestV1> = {},
): u7.U7AgentGrantRevokeRequestV1 {
  return sign(
    {
      ...envelope(authority, correlationId, u7.U7_CONTRACTS.grantRevoke),
      agent_principal_id: agentPrincipalId,
      grant_kind: grantKind,
      grant_id: grantId,
      expected_grant_version: expectedVersion,
      reason_code: "SYNTHETIC_REVOCATION",
      evidence_digest: kit7.u7SyntheticDigest(
        `revoke-evidence|${correlationId}`,
      ),
      effective_at_utc: new Date(Date.now() - 1_000),
      ...overrides,
    },
    u7.agentGrantRevokeRequestDigest,
  );
}
export const revokeGrant = (
  pool: Pool,
  authority: Readonly<{ scope: Agent["scope"]; principalId: string }>,
  build: (cid: string) => unknown,
  settings: Record<string, string> = {},
  role: string = GRANT_AUTHORITY,
) =>
  u7Call(
    pool,
    role,
    authority,
    "revoke_agent_grant_v1",
    "fb_u7_agent_grant_revoke_request_v1",
    build,
    settings,
  );

// ---------- export grant status (no present grantee: exercised only through the owner definer session) ----------
export const exportSpec = (code = "SYNTHETIC_EXPORT") => ({
  operation: "EXPORT_AUTHORIZE" as const,
  contractName: "freebyrd.u7.export-grant-status",
  objectType: "EXPORT_DEFINITION",
  objectKey: code,
  purposeCode: kit7.U7_SYNTHETIC_PURPOSE,
});
export function buildExportStatus(
  caller: Readonly<{ scope: Agent["scope"]; principalId: string }>,
  agent: Agent,
  chain: Chain,
  correlationId: string,
  overrides: Overrides<u7.U7ExportGrantStatusRequestV1> = {},
): u7.U7ExportGrantStatusRequestV1 {
  return sign(
    {
      ...envelope(caller, correlationId, u7.U7_CONTRACTS.exportStatus),
      agent_principal_id: agent.principalId,
      contract_grant_id: chain.contract.id,
      contract_grant_digest: chain.contract.digest,
      data_scope_id: chain.dataScope.id,
      data_scope_digest: chain.dataScope.digest,
      export_definition_code: chain.spec.objectKey,
      purpose_code: chain.spec.purposeCode,
      redaction_policy_id: chain.redaction.id,
      redaction_policy_digest: chain.redaction.digest,
      expected_grant_version: chain.contract.version,
      ...overrides,
    },
    u7.exportGrantStatusRequestDigest,
  );
}
export const exportStatus = (
  pool: Pool,
  caller: Readonly<{ scope: Agent["scope"]; principalId: string }>,
  build: (cid: string) => unknown,
  role: string = U7_DEFINER,
) =>
  u7Call(
    pool,
    role,
    caller,
    "read_agent_export_grant_status_v1",
    "fb_u7_export_grant_status_request_v1",
    build,
  );
