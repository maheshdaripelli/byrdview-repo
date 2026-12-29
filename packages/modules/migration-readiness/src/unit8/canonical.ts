import { createHash } from "node:crypto";

/** One canonical component: text, or NULL (encoded "-1:"). */
export type CanonicalPart = string | null;

/**
 * Mirrors the SQL canonical digest used by every Unit 8 port (identical to the Unit 5-7 canonical form):
 * sha256(prefix || concat(octet_length(part) || ':' || part, or '-1:' for NULL)), UTF-8.
 * The prefix already ends in "|1|"; components are concatenated without separators.
 */
export function canonicalDigest(
  prefix: string,
  parts: readonly CanonicalPart[],
): Buffer {
  let canonical = prefix;
  for (const part of parts)
    canonical +=
      part === null ? "-1:" : `${Buffer.byteLength(part, "utf8")}:${part}`;
  return createHash("sha256").update(canonical, "utf8").digest();
}

/** sha256 of a plain UTF-8 string (fixed-literal digests: registry identity, request/return contract). */
export const sha256Utf8 = (value: string): Buffer =>
  createHash("sha256").update(value, "utf8").digest();

/** uuid::text form (lowercase), or NULL. */
export const uuidPart = (value: string | null): CanonicalPart =>
  value === null ? null : value.toLowerCase();

/** array_to_string(uuid[], ',') form, or NULL. */
export const uuidsPart = (value: readonly string[] | null): CanonicalPart =>
  value === null ? null : value.map((id) => id.toLowerCase()).join(",");

/** encode(bytea,'hex') form (lowercase), or NULL. */
export const hexPart = (value: Buffer | null): CanonicalPart =>
  value === null ? null : value.toString("hex");

/** to_char(ts AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') for millisecond-precision instants. */
export const timestampPart = (value: Date | null): CanonicalPart =>
  value === null ? null : value.toISOString().replace(/Z$/, "000Z");

/** Integer/bigint ::text form, or NULL. */
export const intPart = (value: number | bigint | null): CanonicalPart =>
  value === null ? null : String(value);

/** boolean::text form ('true' | 'false'), or NULL. */
export const boolPart = (value: boolean | null): CanonicalPart =>
  value === null ? null : String(value);
