import { canonicalDigest, hexPart, intPart, uuidPart } from "./canonical.js";
import type {
  U5EvidenceAccessRequestV1,
  U5RawEvidenceReferenceWriteRequestV1,
} from "./contracts.js";

type Unsigned<T> = Omit<T, "request_digest">;

/** Mirrors record_raw_evidence_reference_v1's request-digest recomputation (M301). */
export function rawEvidenceReferenceWriteDigest(
  r: Unsigned<U5RawEvidenceReferenceWriteRequestV1>,
): Buffer {
  return canonicalDigest("freebyrd.u5.raw-evidence-reference-write/1|", [
    uuidPart(r.tenant_id),
    uuidPart(r.location_id),
    r.scope_kind,
    uuidPart(r.principal_ref),
    uuidPart(r.actor_ref),
    hexPart(r.provenance_digest),
    r.classification,
    r.source_kind,
    r.source_system_code,
    hexPart(r.source_delivery_key_hash),
    r.opaque_reference_class,
    r.opaque_storage_reference,
    hexPart(r.content_sha256),
    intPart(r.content_byte_length),
    r.redaction_profile_version,
  ]);
}

/** Mirrors the server-assigned evidence_reference_digest (M301). */
export function evidenceReferenceDigest(
  evidenceReferenceId: string,
  r: Pick<
    U5RawEvidenceReferenceWriteRequestV1,
    | "source_kind"
    | "source_system_code"
    | "opaque_reference_class"
    | "opaque_storage_reference"
    | "content_sha256"
    | "content_byte_length"
    | "classification"
    | "redaction_profile_version"
  >,
): Buffer {
  return canonicalDigest("freebyrd.u5.evidence-reference/1|", [
    uuidPart(evidenceReferenceId),
    r.source_kind,
    r.source_system_code,
    r.opaque_reference_class,
    r.opaque_storage_reference,
    hexPart(r.content_sha256),
    intPart(r.content_byte_length),
    r.classification,
    r.redaction_profile_version,
  ]);
}

/** Mirrors record_evidence_access_v1's request-digest recomputation (M301). */
export function evidenceAccessDigest(
  r: Unsigned<U5EvidenceAccessRequestV1>,
): Buffer {
  return canonicalDigest("freebyrd.u5.evidence-access/1|", [
    uuidPart(r.tenant_id),
    uuidPart(r.location_id),
    r.scope_kind,
    uuidPart(r.principal_ref),
    uuidPart(r.actor_ref),
    uuidPart(r.evidence_reference_id),
    r.purpose_code,
    r.requested_redaction_profile_version,
    r.requested_disclosure,
    r.access_result,
    r.reason_code,
  ]);
}
