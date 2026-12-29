import { createHash } from "node:crypto";

/**
 * Unit 5 synthetic test kit: deterministic identifiers/hashes, opaque LOCAL_SYNTHETIC evidence references and the
 * D3 fault-phase vocabulary. Local/synthetic only; no raw content, real identity, credential, endpoint or data.
 */
export {
  createDeterministicClock,
  createDeterministicUuid,
  installNoNetworkGuard,
} from "../unit4/index.js";

/** Deterministic 32-byte synthetic digest for a label. */
export const syntheticDigest = (label: string): Buffer =>
  createHash("sha256")
    .update(`freebyrd.u5.synthetic|${label}`, "utf8")
    .digest();

/** Opaque LOCAL_SYNTHETIC storage reference (never a URI, path, locator or raw content). */
export const syntheticOpaqueReference = (label: string): string =>
  `opaque:${syntheticDigest(`opaque|${label}`).toString("hex")}`;

/** A synthetic content digest and length standing in for evidence bytes that are never stored or returned. */
export const syntheticContent = (
  label: string,
): Readonly<{ sha256: Buffer; byteLength: number }> => ({
  sha256: syntheticDigest(`content|${label}`),
  byteLength: 64 + (syntheticDigest(label)[0] ?? 0),
});

export const U5_SYNTHETIC_SOURCE_SYSTEM = "LOCAL_SYNTHETIC_SOURCE" as const;
export const U5_SYNTHETIC_SOURCE_SCHEMA = "u5.synthetic.source/1" as const;
export const U5_SYNTHETIC_REDACTION_PROFILE =
  "U5_SYNTHETIC_REDACTION_V1" as const;
export const U5_SYNTHETIC_CANONICAL_CONTRACT = Object.freeze({
  name: "freebyrd.u5.synthetic-canonical-event",
  version: "1",
  eventType: "SYNTHETIC_OBSERVATION",
} as const);

/** D3 sealed publication fault phase (the only value the fixture table accepts). */
export const U5_PUBLICATION_FAULT_PHASE =
  "AFTER_DURABLE_PUBLICATION_BEFORE_ACK" as const;

/** Values that must never appear in a canonical envelope, delivery or disposition read. */
export const U5_LEAK_SENTINELS = Object.freeze([
  "opaque:",
  "://",
  "PRIVATE KEY",
  "Bearer ",
] as const);
