import {
  canonicalDigest,
  hexPart,
  intPart,
  timestampPart,
  uuidPart,
  type CanonicalPart,
} from "./canonical.js";
import type {
  U7AgentGrantRevokeRequestV1,
  U7AgentIntentRequestV1,
  U7AgentReadRequestV1,
  U7Envelope,
  U7ExportGrantStatusRequestV1,
  U7SdrCreateRequestV1,
  U7SdrFactV1,
  U7SdrResponseRequestV1,
  U7SubscriptionManageRequestV1,
} from "./contracts.js";

type Unsigned<T> = Omit<T, "request_digest">;

/** §5.1 envelope components in composite order, request_digest excluded. */
function envelopeParts(r: Unsigned<U7Envelope>): CanonicalPart[] {
  return [
    r.contract_name,
    r.contract_version,
    uuidPart(r.request_id),
    uuidPart(r.idempotency_key),
    uuidPart(r.tenant_id),
    uuidPart(r.location_id),
    r.scope_kind,
    uuidPart(r.principal_ref),
    uuidPart(r.actor_ref),
    uuidPart(r.correlation_id),
    uuidPart(r.causation_id),
    r.classification,
    hexPart(r.provenance_digest),
    timestampPart(r.occurred_at_utc),
  ];
}

type Chain = Pick<
  U7AgentIntentRequestV1,
  | "lane_code"
  | "lane_grant_id"
  | "lane_grant_version"
  | "lane_grant_digest"
  | "contract_grant_id"
  | "contract_grant_version"
  | "contract_grant_digest"
  | "data_scope_id"
  | "data_scope_version"
  | "data_scope_digest"
  | "redaction_policy_id"
  | "redaction_policy_digest"
>;
const chainParts = (r: Chain): CanonicalPart[] => [
  r.lane_code,
  uuidPart(r.lane_grant_id),
  intPart(r.lane_grant_version),
  hexPart(r.lane_grant_digest),
  uuidPart(r.contract_grant_id),
  intPart(r.contract_grant_version),
  hexPart(r.contract_grant_digest),
  uuidPart(r.data_scope_id),
  intPart(r.data_scope_version),
  hexPart(r.data_scope_digest),
  uuidPart(r.redaction_policy_id),
  hexPart(r.redaction_policy_digest),
];

export function agentIntentRequestDigest(
  r: Unsigned<U7AgentIntentRequestV1>,
): Buffer {
  return canonicalDigest("freebyrd.u7.agent-intent|1|", [
    ...envelopeParts(r),
    ...chainParts(r),
    r.route_code,
    r.target_contract_name,
    r.target_contract_version,
    r.target_object_type,
    r.target_object_ref,
    r.intent_type,
    r.purpose_code,
    hexPart(r.payload_digest),
    hexPart(r.evidence_digest),
    hexPart(r.policy_claim_digest),
    uuidPart(r.target_idempotency_key),
    timestampPart(r.target_expires_at_utc),
  ]);
}

export function agentReadRequestDigest(
  r: Unsigned<U7AgentReadRequestV1>,
): Buffer {
  return canonicalDigest("freebyrd.u7.agent-read|1|", [
    ...envelopeParts(r),
    ...chainParts(r),
    r.route_code,
    r.read_contract_name,
    r.read_contract_version,
    r.target_object_type,
    r.target_object_ref,
    uuidPart(r.subscription_id),
    r.purpose_code,
    intPart(r.max_deliveries),
  ]);
}

export function exportGrantStatusRequestDigest(
  r: Unsigned<U7ExportGrantStatusRequestV1>,
): Buffer {
  return canonicalDigest("freebyrd.u7.export-grant-status|1|", [
    ...envelopeParts(r),
    uuidPart(r.agent_principal_id),
    uuidPart(r.contract_grant_id),
    hexPart(r.contract_grant_digest),
    uuidPart(r.data_scope_id),
    hexPart(r.data_scope_digest),
    r.export_definition_code,
    r.purpose_code,
    uuidPart(r.redaction_policy_id),
    hexPart(r.redaction_policy_digest),
    intPart(r.expected_grant_version),
  ]);
}

/** Ordered facts are one canonical field: each fact is its own ordered length-prefixed tuple, concatenated. */
export function sdrFactsText(facts: readonly U7SdrFactV1[]): string | null {
  if (facts.length === 0) return null;
  let text = "";
  for (const f of facts)
    for (const part of [
      String(f.fact_ordinal),
      f.source_label,
      f.fact_ref_type,
      uuidPart(f.fact_ref),
      hexPart(f.fact_digest),
      timestampPart(f.observed_at_utc),
      f.fact_classification,
    ])
      text +=
        part === null ? "-1:" : `${Buffer.byteLength(part, "utf8")}:${part}`;
  return text;
}

export function sdrCreateRequestDigest(
  r: Unsigned<U7SdrCreateRequestV1>,
): Buffer {
  return canonicalDigest("freebyrd.u7.sdr-create|1|", [
    ...envelopeParts(r),
    r.request_mode,
    uuidPart(r.sdr_id),
    intPart(r.expected_state_version),
    uuidPart(r.csa_lane_grant_id),
    intPart(r.csa_lane_grant_version),
    hexPart(r.csa_lane_grant_digest),
    uuidPart(r.csa_contract_grant_id),
    intPart(r.csa_contract_grant_version),
    hexPart(r.csa_contract_grant_digest),
    uuidPart(r.csa_data_scope_id),
    intPart(r.csa_data_scope_version),
    hexPart(r.csa_data_scope_digest),
    uuidPart(r.redaction_policy_id),
    hexPart(r.redaction_policy_digest),
    uuidPart(r.vgm_principal_id),
    uuidPart(r.vgm_lane_grant_id),
    uuidPart(r.vgm_contract_grant_id),
    uuidPart(r.interaction_owner_ref),
    r.customer_interaction_type,
    uuidPart(r.customer_interaction_ref),
    uuidPart(r.authority_boundary_ref),
    uuidPart(r.policy_ref),
    r.question_code,
    hexPart(r.options_digest),
    hexPart(r.proposed_action_digest),
    sdrFactsText(r.facts),
    timestampPart(r.expires_at_utc),
    timestampPart(r.response_deadline_utc),
  ]);
}

export function sdrResponseRequestDigest(
  r: Unsigned<U7SdrResponseRequestV1>,
): Buffer {
  return canonicalDigest("freebyrd.u7.sdr-response|1|", [
    ...envelopeParts(r),
    uuidPart(r.sdr_id),
    intPart(r.expected_state_version),
    uuidPart(r.vgm_lane_grant_id),
    intPart(r.vgm_lane_grant_version),
    hexPart(r.vgm_lane_grant_digest),
    uuidPart(r.vgm_contract_grant_id),
    intPart(r.vgm_contract_grant_version),
    hexPart(r.vgm_contract_grant_digest),
    uuidPart(r.vgm_data_scope_id),
    intPart(r.vgm_data_scope_version),
    hexPart(r.vgm_data_scope_digest),
    uuidPart(r.redaction_policy_id),
    hexPart(r.redaction_policy_digest),
    r.response_code,
    hexPart(r.basis_digest),
    hexPart(r.evidence_request_digest),
  ]);
}

export function subscriptionManageRequestDigest(
  r: Unsigned<U7SubscriptionManageRequestV1>,
): Buffer {
  return canonicalDigest("freebyrd.u7.subscription-manage|1|", [
    ...envelopeParts(r),
    r.operation,
    uuidPart(r.subscription_id),
    intPart(r.expected_state_version),
    ...chainParts(r),
    r.delivery_contract_name,
    r.delivery_contract_version,
    r.event_type_filter,
    r.purpose_code,
    uuidPart(r.source_delivery_id),
    hexPart(r.source_delivery_digest),
    timestampPart(r.expires_at_utc),
  ]);
}

export function agentGrantRevokeRequestDigest(
  r: Unsigned<U7AgentGrantRevokeRequestV1>,
): Buffer {
  return canonicalDigest("freebyrd.u7.agent-grant-revoke|1|", [
    ...envelopeParts(r),
    uuidPart(r.agent_principal_id),
    r.grant_kind,
    uuidPart(r.grant_id),
    intPart(r.expected_grant_version),
    r.reason_code,
    hexPart(r.evidence_digest),
    timestampPart(r.effective_at_utc),
  ]);
}
