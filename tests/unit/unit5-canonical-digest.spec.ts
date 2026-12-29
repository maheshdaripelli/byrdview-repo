import { describe, expect, it } from "vitest";
import * as ingress from "../../packages/modules/event-ingress-normalization/src/unit5/index.js";
import * as evidence from "../../packages/modules/evidence-audit/src/unit5/index.js";
import { unit5 as kit5 } from "../../packages/testkit/src/index.js";

const fact = (
  overrides: Partial<ingress.U5CanonicalFactInputV1>,
): ingress.U5CanonicalFactInputV1 => ({
  fact_ordinal: 1,
  field_code: "F",
  value_kind: "TEXT",
  text_value: null,
  integer_value: null,
  numeric_value: null,
  boolean_value: null,
  timestamp_value: null,
  uuid_value: null,
  digest_value: null,
  field_classification: "INTERNAL",
  ...overrides,
});

describe("U5 canonical digest mirrors the SQL serialization (known-answer vectors computed by PostgreSQL 17.11)", () => {
  it("numeric fact (numeric(20,6) text form)", () => {
    expect(
      ingress
        .canonicalFactDigest(
          fact({
            fact_ordinal: 3,
            field_code: "OBSERVED_AMOUNT",
            value_kind: "NUMERIC",
            numeric_value: "12.5",
            field_classification: "CONFIDENTIAL",
          }),
        )
        .toString("hex"),
    ).toBe("a4e233ba0a3cea85802454f429ea6d384e9f73f25e872946fa316c4e60d40196");
  });

  it("multi-byte UTF-8 text uses octet length, not character length", () => {
    expect(
      ingress
        .canonicalFactDigest(
          fact({
            fact_ordinal: 2,
            field_code: "OBSERVED_LABEL",
            text_value: "synthétique ✓",
          }),
        )
        .toString("hex"),
    ).toBe("d9a46da5cc14482138206fc20fc88d6841964363c9455f866e7ad0956b4ac737");
  });

  it("renders timestamps and numerics exactly as to_char/numeric(20,6)", () => {
    expect(
      ingress.factValueText(
        fact({
          value_kind: "TIMESTAMP",
          timestamp_value: new Date("2026-10-01T00:00:00.123Z"),
        }),
      ),
    ).toBe("2026-10-01T00:00:00.123000Z");
    expect(ingress.numericText("0")).toBe("0.000000");
    expect(ingress.numericText("-0.5")).toBe("-0.500000");
    expect(ingress.numericText("7")).toBe("7.000000");
    expect(() => ingress.numericText("1.1234567")).toThrow(
      /FB_U5_NUMERIC_FACT_FORMAT/,
    );
    expect(() => ingress.numericText("1e3")).toThrow(
      /FB_U5_NUMERIC_FACT_FORMAT/,
    );
  });

  it("NULL and empty string are distinct canonical components", () => {
    expect(
      ingress
        .canonicalDigest("p/1|", [null])
        .equals(ingress.canonicalDigest("p/1|", [""])),
    ).toBe(false);
    expect(
      ingress
        .canonicalDigest("p/1|", ["ab", "c"])
        .equals(ingress.canonicalDigest("p/1|", ["a", "bc"])),
    ).toBe(false);
  });

  it("payload digest is order-sensitive and event digest binds lineage, scope and content", () => {
    const a = fact({ fact_ordinal: 1, text_value: "a" });
    const b = fact({ fact_ordinal: 2, field_code: "G", text_value: "b" });
    expect(
      ingress
        .canonicalPayloadDigest([a, b])
        .equals(ingress.canonicalPayloadDigest([b, a])),
    ).toBe(false);
    const base = {
      tenant_id: "0f000000-0000-4000-8000-000000000001",
      location_id: null,
      scope_kind: "TENANT",
      canonical_contract_name: "c",
      canonical_contract_version: "1",
      canonical_event_type: "SYNTHETIC_OBSERVATION",
      canonical_object_type: "SYNTHETIC_OBJECT",
      canonical_object_id: "0f000000-0000-4000-8000-000000000002",
      lineage_id: "0f000000-0000-4000-8000-000000000003",
      source_system_code: "LOCAL_SYNTHETIC_SOURCE",
      parsed_source_reference_hash: kit5.syntheticDigest("r"),
      content_sha256: kit5.syntheticDigest("c"),
      classification: "INTERNAL",
      payload_digest: ingress.canonicalPayloadDigest([a]),
    };
    const digest = ingress.canonicalEventDigest(base);
    expect(
      ingress
        .canonicalEventDigest({
          ...base,
          lineage_id: "0f000000-0000-4000-8000-000000000004",
        })
        .equals(digest),
    ).toBe(false);
    expect(
      ingress
        .canonicalEventDigest({
          ...base,
          tenant_id: base.tenant_id.toUpperCase(),
        })
        .equals(digest),
    ).toBe(true);
    expect(ingress.publicationKey(base.tenant_id, digest)).toHaveLength(32);
  });

  it("capture digest covers every envelope field the server recomputes", () => {
    const envelope = {
      contract_name: "freebyrd.u5.raw-ingress-envelope",
      contract_version: "1",
      request_id: "0f000000-0000-4000-8000-000000000010",
      idempotency_key: "0f000000-0000-4000-8000-000000000011",
      tenant_id: "0f000000-0000-4000-8000-000000000012",
      location_id: null,
      scope_kind: "TENANT" as const,
      principal_ref: "0f000000-0000-4000-8000-000000000013",
      actor_ref: null,
      correlation_id: "0f000000-0000-4000-8000-000000000014",
      causation_id: null,
      provenance_digest: kit5.syntheticDigest("p"),
      classification: "INTERNAL" as const,
      occurred_at_utc: null,
      received_at_utc: null,
      source_kind: "LOCAL_SYNTHETIC" as const,
      source_system_code: kit5.U5_SYNTHETIC_SOURCE_SYSTEM,
      source_delivery_key_hash: kit5.syntheticDigest("d"),
      claimed_source_reference: null,
      claimed_source_schema: null,
      claimed_source_time_text: null,
      opaque_reference_class: evidence.U5_OPAQUE_REFERENCE_CLASS,
      opaque_storage_reference: kit5.syntheticOpaqueReference("x"),
      content_sha256: kit5.syntheticDigest("c"),
      content_byte_length: 10,
      redaction_profile_version: kit5.U5_SYNTHETIC_REDACTION_PROFILE,
    };
    const digest = ingress.rawIngressEnvelopeDigest(envelope);
    expect(
      ingress
        .rawIngressEnvelopeDigest({ ...envelope, content_byte_length: 11 })
        .equals(digest),
    ).toBe(false);
    // request_id / idempotency_key / correlation are transport identity, not digest content (mirrors SQL).
    expect(
      ingress
        .rawIngressEnvelopeDigest({
          ...envelope,
          request_id: envelope.idempotency_key,
        })
        .equals(digest),
    ).toBe(true);
    expect(
      evidence.U5_OPAQUE_REFERENCE_PATTERN.test(
        envelope.opaque_storage_reference,
      ),
    ).toBe(true);
  });
});
