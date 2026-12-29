/**
 * Unit 4 verification-reconciliation typed contracts. These describe transition requests and
 * handoffs submitted through the U4 SECURITY DEFINER ports only; this module performs no ledger
 * write, provider call, simulator invocation or reissue, and cannot close or resolve a case.
 */
export const U4_RECONCILIATION_CONTRACT_VERSION =
  "freebyrd.u4.reconciliation-request/1" as const;
export const U4_VERIFICATION_HANDOFF_CONTRACT_VERSION =
  "freebyrd.u4.verification-handoff/1" as const;

export const U4_RECONCILIATION_REQUEST_KINDS = Object.freeze([
  "REQUEST",
  "DISPOSITION",
] as const);
export const U4_RECONCILIATION_DISPOSITIONS = Object.freeze([
  "HOLD_UNKNOWN",
  "EVIDENCE_PENDING",
  "FALLBACK_REQUESTED",
  "SYNTHETIC_CONFIRMED_NEGATIVE",
] as const);
export type U4ReconciliationDisposition =
  (typeof U4_RECONCILIATION_DISPOSITIONS)[number];

/** Disposition effect on the action state; no disposition returns an action to a dispatchable state. */
export const U4_DISPOSITION_STATE_EFFECT = Object.freeze({
  HOLD_UNKNOWN: "UNCHANGED",
  EVIDENCE_PENDING: "PENDING",
  FALLBACK_REQUESTED: "UNCHANGED",
  SYNTHETIC_CONFIRMED_NEGATIVE: "REJECTED",
} as const satisfies Record<U4ReconciliationDisposition, string>);

export const U4_HANDOFF_KINDS = Object.freeze([
  "SYNTHETIC_VERIFIED",
  "UNRESOLVED",
] as const);
export type U4HandoffKind = (typeof U4_HANDOFF_KINDS)[number];

type ScopedRequest = Readonly<{
  request_id: string;
  tenant_id: string;
  location_id: string | null;
  scope_kind: "TENANT" | "LOCATION";
  principal_id: string;
  correlation_id: string;
}>;

export type U4ReconciliationRequestV1 = ScopedRequest &
  Readonly<{
    contract_version: typeof U4_RECONCILIATION_CONTRACT_VERSION;
    action_id: string;
    request_kind: (typeof U4_RECONCILIATION_REQUEST_KINDS)[number];
    disposition_code: U4ReconciliationDisposition | null;
    evidence_reference_hash: string;
  }>;

export type U4VerificationHandoffV1 = ScopedRequest &
  Readonly<{
    contract_version: typeof U4_VERIFICATION_HANDOFF_CONTRACT_VERSION;
    action_id: string;
    handoff_kind: U4HandoffKind;
    evidence_origin: "LOCAL_SIMULATOR";
    evidence_result_id: string | null;
    evidence_digest: string;
  }>;

/** Handoff truth ceiling: synthetic, non-authoritative, never a case closure. */
export const U4_HANDOFF_TRUTH = Object.freeze({
  claimCeiling: "SIMULATOR_TEST_ONLY",
  authoritativeness: "NON_AUTHORITATIVE",
  closesCase: false,
} as const);

const HEX64 = /^[0-9a-f]{64}$/;

/** Builds a typed reconciliation request/disposition; validation mirrors the port's closed values. */
export function buildReconciliationRequest(
  scope: ScopedRequest,
  actionId: string,
  kind: (typeof U4_RECONCILIATION_REQUEST_KINDS)[number],
  evidenceReferenceHash: string,
  disposition: U4ReconciliationDisposition | null = null,
): U4ReconciliationRequestV1 {
  if (!HEX64.test(evidenceReferenceHash))
    throw new Error("FB_U4_RECONCILIATION_EVIDENCE_HASH_INVALID");
  if ((kind === "REQUEST") !== (disposition === null))
    throw new Error("FB_U4_RECONCILIATION_REQUEST_INVALID");
  return {
    contract_version: U4_RECONCILIATION_CONTRACT_VERSION,
    ...scope,
    action_id: actionId,
    request_kind: kind,
    disposition_code: disposition,
    evidence_reference_hash: evidenceReferenceHash,
  };
}

/** Builds a typed synthetic verification or unresolved handoff request. */
export function buildVerificationHandoff(
  scope: ScopedRequest,
  actionId: string,
  kind: U4HandoffKind,
  evidenceDigest: string,
  evidenceResultId: string | null,
): U4VerificationHandoffV1 {
  if (!HEX64.test(evidenceDigest))
    throw new Error("FB_U4_HANDOFF_EVIDENCE_DIGEST_INVALID");
  if (kind === "SYNTHETIC_VERIFIED" && evidenceResultId === null)
    throw new Error("FB_U4_HANDOFF_EVIDENCE_RESULT_REQUIRED");
  return {
    contract_version: U4_VERIFICATION_HANDOFF_CONTRACT_VERSION,
    ...scope,
    action_id: actionId,
    handoff_kind: kind,
    evidence_origin: "LOCAL_SIMULATOR",
    evidence_result_id: evidenceResultId,
    evidence_digest: evidenceDigest,
  };
}
