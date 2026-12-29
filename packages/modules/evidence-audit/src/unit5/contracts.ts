/**
 * Unit 5 evidence-audit additive contracts. Field names mirror the PostgreSQL composite types in
 * db/migrations/unit5/202610010301_unit5_ingress_evidence_foundation.sql exactly.
 * LOCAL_SYNTHETIC only: an opaque reference is never raw bytes, JSON, a URI, a credential or an external ID.
 */
export const U5_EVIDENCE_CLAIM_CEILING = "LOCAL_SYNTHETIC" as const;

export const U5_EVIDENCE_CONTRACTS = Object.freeze({
  rawEvidenceReferenceWrite: {
    name: "freebyrd.u5.raw-evidence-reference-write",
    version: "1",
  },
  evidenceAccess: { name: "freebyrd.u5.evidence-access", version: "1" },
} as const);

/** U5 evidence-audit functions (D1 annex: the internal write is the tenth U5 function). */
export const U5_EVIDENCE_FUNCTIONS = Object.freeze({
  record_raw_evidence_reference_v1: {
    owner: "fb_evidence_audit_definer",
    grantees: ["fb_event_ingress_normalization_definer"],
    argType: "fb_u5_raw_evidence_reference_write_request_v1",
  },
  record_evidence_access_v1: {
    owner: "fb_evidence_audit_definer",
    grantees: [
      "fb_evidence_access_audit_runtime",
      "fb_event_ingress_normalization_definer",
    ],
    argType: "fb_u5_evidence_access_request_v1",
  },
} as const);

export const U5_OPAQUE_REFERENCE_CLASS =
  "LOCAL_SYNTHETIC_OPAQUE_REFERENCE" as const;
export const U5_OPAQUE_REFERENCE_PATTERN = /^opaque:[0-9a-f]{64}$/;
export const U5_SOURCE_KINDS = Object.freeze([
  "LOCAL_SYNTHETIC",
  "FUTURE_ADAPTER",
] as const);
export type U5SourceKind = (typeof U5_SOURCE_KINDS)[number];
export const U5_CLASSIFICATIONS = Object.freeze([
  "TBD",
  "PUBLIC",
  "INTERNAL",
  "CONFIDENTIAL",
  "RESTRICTED",
] as const);
export type U5Classification = (typeof U5_CLASSIFICATIONS)[number];
export const U5_ACCESS_PURPOSES = Object.freeze([
  "U5_SYNTHETIC_DISPOSITION_REVIEW",
  "U5_SYNTHETIC_EVIDENCE_AUDIT_TEST",
] as const);
export const U5_REQUESTED_DISCLOSURES = Object.freeze([
  "REDACTED_REFERENCE_ONLY",
  "RAW_CONTENT",
] as const);
export type U5RequestedDisclosure = (typeof U5_REQUESTED_DISCLOSURES)[number];

type Envelope = {
  contract_name: string;
  contract_version: string;
  request_id: string;
  idempotency_key: string;
  tenant_id: string;
  location_id: string | null;
  scope_kind: "TENANT" | "LOCATION";
  principal_ref: string;
  actor_ref: string | null;
  correlation_id: string;
  causation_id: string | null;
  request_digest: Buffer;
};

export type U5RawEvidenceReferenceWriteRequestV1 = Envelope & {
  provenance_digest: Buffer;
  classification: U5Classification;
  occurred_at_utc: Date | null;
  received_at_utc: Date | null;
  source_kind: U5SourceKind;
  source_system_code: string;
  source_delivery_key_hash: Buffer;
  opaque_reference_class: string;
  opaque_storage_reference: string;
  content_sha256: Buffer;
  content_byte_length: number;
  redaction_profile_version: string;
};

export type U5EvidenceAccessRequestV1 = Envelope & {
  evidence_reference_id: string;
  purpose_code: string;
  requested_redaction_profile_version: string;
  requested_disclosure: U5RequestedDisclosure;
  access_result: "RECORDED" | "DENIED";
  reason_code: string;
};

/** Composite field order (for ROW(...) construction and contract tests). */
export const U5_EVIDENCE_TYPE_FIELDS = Object.freeze({
  fb_u5_raw_evidence_reference_write_request_v1: [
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
    "request_digest",
    "provenance_digest",
    "classification",
    "occurred_at_utc",
    "received_at_utc",
    "source_kind",
    "source_system_code",
    "source_delivery_key_hash",
    "opaque_reference_class",
    "opaque_storage_reference",
    "content_sha256",
    "content_byte_length",
    "redaction_profile_version",
  ],
  fb_u5_evidence_access_request_v1: [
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
    "request_digest",
    "evidence_reference_id",
    "purpose_code",
    "requested_redaction_profile_version",
    "requested_disclosure",
    "access_result",
    "reason_code",
  ],
} as const);
