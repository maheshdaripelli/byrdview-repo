import { createHash } from "node:crypto";

/**
 * U6-foundation synthetic test kit: the two static adapter identities, synthetic provider-family/configuration
 * inputs and mapping fixture digests. Local/synthetic only; no credential, endpoint, SDK or real provider.
 */
export const U6_FIXTURE_ADAPTERS = Object.freeze({
  NULL_READ_ADAPTER: "b6000000-0000-4000-8000-000000000001",
  LOCAL_SYNTHETIC_READ_ADAPTER: "b6000000-0000-4000-8000-000000000002",
} as const);

export const U6_SYNTHETIC_PROVIDER_FAMILY = "LOCAL_SYNTHETIC_FAMILY" as const;
export const U6_SYNTHETIC_ENTITY_TYPE = "SYNTHETIC_ENTITY" as const;
export const U6_SYNTHETIC_CANONICAL_OBJECT_TYPE = "SYNTHETIC_OBJECT" as const;

/** Deterministic 32-byte synthetic digest for a label. */
export const u6SyntheticDigest = (label: string): Buffer =>
  createHash("sha256")
    .update(`freebyrd.u6.synthetic|${label}`, "utf8")
    .digest();

/** Hash of a synthetic external key (the external key itself is never stored). */
export const syntheticExternalKeyHash = (label: string): Buffer =>
  u6SyntheticDigest(`external-key|${label}`);

/** U6 M403 synthetic cursor partition and lease-token hash (the lease token itself is never stored). */
export const U6_M403_CURSOR_PARTITION = "SYNTHETIC_PARTITION" as const;
export const syntheticLeaseTokenHash = (label: string): Buffer =>
  u6SyntheticDigest(`lease-token|${label}`);
export const U6_M403_READBACK_CONTRACT = Object.freeze({
  name: "freebyrd.u6.synthetic-readback",
  version: "1",
} as const);
