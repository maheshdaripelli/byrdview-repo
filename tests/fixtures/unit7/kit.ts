import { createHash } from "node:crypto";

/**
 * Unit 7 synthetic test kit (fixture-local, work order §3.2): deterministic digests, synthetic purpose and the
 * allow-listed field codes matching the Unit 5 synthetic canonical facts. Local/synthetic only.
 */
export const u7SyntheticDigest = (label: string): Buffer =>
  createHash("sha256")
    .update(`freebyrd.u7.synthetic|${label}`, "utf8")
    .digest();

export const U7_SYNTHETIC_PURPOSE = "U7_SYNTHETIC_PURPOSE" as const;
/** Allows two of the four U5 synthetic fact fields; OBSERVED_AMOUNT/OBSERVED_LABEL are withheld by default. */
export const U7_SYNTHETIC_FIELD_CODES = Object.freeze([
  "OBSERVED_COUNT",
  "OBSERVED_FLAG",
] as const);
