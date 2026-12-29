import { createHash } from "node:crypto";
import type { U4AuthorizedActionIntentV1 } from "./contracts.js";

const sha256Hex = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

/** Sealed local-simulator profile (must match the literals in M107 and M205). */
export const U4_SEALED_PROFILE = Object.freeze({
  code: "U4_LOCAL_SIMULATOR_SEALED_V1" as const,
  capabilityProfileDigest: sha256Hex(
    "freebyrd.u4.local-simulator.capability-profile/1",
  ),
  recheckProfileDigest: sha256Hex(
    "freebyrd.u4.local-simulator.recheck-profile/1",
  ),
  healthyDigest: sha256Hex("freebyrd.u4.local-simulator.health/HEALTHY/1"),
});

const lowerOrNull = (value: string | null): string | null =>
  value === null ? null : value.toLowerCase();
const textOrNull = (value: number | string | boolean | null): string | null =>
  value === null ? null : String(value);

/**
 * Ordered canonical ActionIntentV1 components. Mirrors the server recomputation in
 * accept_authorized_action_intent_v1 (M205) element for element.
 */
export function canonicalIntentParts(
  intent: Omit<U4AuthorizedActionIntentV1, "intent_digest">,
): (string | null)[] {
  const parts: (string | null)[] = [
    intent.contract_version,
    lowerOrNull(intent.intent_id),
    lowerOrNull(intent.tenant_id),
    lowerOrNull(intent.location_id),
    intent.scope_kind,
    lowerOrNull(intent.actor_principal_id),
    lowerOrNull(intent.correlation_id),
    intent.case_reference_hash,
    intent.event_reference_hash,
    lowerOrNull(intent.causation_id),
    intent.action_code,
    intent.capability_code,
    intent.workflow_code,
    intent.purpose_code,
    intent.stable_action_key,
    intent.normalized_consequence_key,
    intent.decision_reference_hash,
    intent.restriction_reference_hash,
    lowerOrNull(intent.policy_decision_id),
    lowerOrNull(intent.configuration_revision_id),
    lowerOrNull(intent.configuration_state_event_id),
    lowerOrNull(intent.authority_assignment_id),
    intent.authority_reference_hash,
    intent.evidence_reference_hash,
    intent.synthetic_capability_reference_hash,
    intent.f_level,
    intent.result_classification,
    intent.approval_reference_hash,
    intent.cap_reference_hash,
    intent.recipient_reference_hash,
    intent.expected_outcome_code,
    intent.verification_mode,
    intent.stability_reference_hash,
    intent.fallback_reference_hash,
    intent.classification_reference_hash,
    intent.capability_profile_code,
    intent.capability_profile_digest,
    intent.recheck_profile_digest,
    lowerOrNull(intent.u6_capability_reference_id),
    intent.u6_capability_reference_digest,
    lowerOrNull(intent.normalized_consequence_id),
    lowerOrNull(intent.action_reservation_id),
    lowerOrNull(intent.reservation_audit_event_id),
    lowerOrNull(intent.canonical_event_id),
    "subjects",
    String(intent.subjects.length),
  ];
  for (const subject of intent.subjects)
    parts.push(
      String(subject.subject_ordinal),
      subject.subject_type,
      subject.subject_id.toLowerCase(),
      subject.subject_reference_hash,
    );
  parts.push("parameters", String(intent.parameters.length));
  for (const parameter of intent.parameters)
    parts.push(
      parameter.parameter_code,
      parameter.value_kind,
      parameter.text_value,
      lowerOrNull(parameter.uuid_value),
      textOrNull(parameter.integer_value),
      textOrNull(parameter.minor_amount_value),
      parameter.currency_code,
      textOrNull(parameter.duration_seconds),
      textOrNull(parameter.use_count),
      textOrNull(parameter.boolean_value),
    );
  return parts;
}

/** Length-prefixed (UTF-8 byte length) serialization; NULL encodes as "-1:". */
export function canonicalIntentSerialization(
  intent: Omit<U4AuthorizedActionIntentV1, "intent_digest">,
): string {
  let canonical = "freebyrd.u4.intent-digest/1";
  for (const part of canonicalIntentParts(intent))
    canonical +=
      "|" +
      (part === null ? "-1:" : `${Buffer.byteLength(part, "utf8")}:${part}`);
  return canonical;
}

/** SHA-256 hex of the canonical ActionIntentV1 serialization. */
export function computeIntentDigest(
  intent: Omit<U4AuthorizedActionIntentV1, "intent_digest">,
): string {
  return sha256Hex(canonicalIntentSerialization(intent));
}
