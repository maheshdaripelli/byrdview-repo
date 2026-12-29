import {
  boolPart,
  canonicalDigest,
  hexPart,
  intPart,
  sha256Utf8,
  timestampPart,
  uuidPart,
  uuidsPart,
  type CanonicalPart,
} from "./canonical.js";
import {
  U8_EVIDENCE_REF_FIELDS,
  U8_FUNCTIONS,
  U8_REQUEST_FIELDS,
  U8_TARGET,
  U8_TARGET_RETURN,
  type U8CheckpointAdvanceRequestV1,
  type U8CompositeType,
  type U8FieldKind,
  type U8FieldMappingRequestV1,
  type U8ReadinessReadRequestV1,
  type U8ReconciliationRequestV1,
  type U8RecoveryPlanRequestV1,
  type U8RehearsalStartRequestV1,
  type U8SourceInventoryRequestV1,
  type U8TargetFact,
  type U8TargetStatusReadRequestV1,
} from "./contracts.js";

type Unsigned<T> = Omit<T, "request_digest">;
type Fields = readonly (readonly [string, U8FieldKind])[];

/** Encodes one composite field exactly as the SQL recomputation does (a nested ref flattens to its ten fields). */
function fieldParts(kind: U8FieldKind, value: unknown): CanonicalPart[] {
  const v = value === undefined ? null : value;
  switch (kind) {
    case "text":
      return [v === null ? null : String(v)];
    case "uuid":
      return [uuidPart(v as string | null)];
    case "uuids":
      return [uuidsPart(v as string[] | null)];
    case "bytea":
      return [hexPart(v as Buffer | null)];
    case "ts":
      return [timestampPart(v as Date | null)];
    case "int":
    case "bigint":
      return [intPart(v as number | null)];
    case "bool":
      return [boolPart(v as boolean | null)];
    case "ref": {
      const ref = v as Record<string, unknown> | null;
      return U8_EVIDENCE_REF_FIELDS.flatMap(([name, k]) =>
        fieldParts(k, ref === null ? null : ref[name]),
      );
    }
  }
}

/** Canonical components of a request composite in SQL field order, request_digest excluded. */
export function compositeParts(
  type: U8CompositeType,
  request: Record<string, unknown>,
): CanonicalPart[] {
  return (U8_REQUEST_FIELDS[type] as Fields)
    .filter(([name]) => name !== "request_digest")
    .flatMap(([name, kind]) => fieldParts(kind, request[name]));
}

const contractOf = (type: U8CompositeType): string => {
  const fn = Object.values(U8_FUNCTIONS).find((f) => f.argType === type);
  if (!fn) throw new Error(`FB_U8_NO_CONTRACT_FOR_TYPE:${type}`);
  return fn.contract;
};

/** sha256('<contract>|1|' || canonical(fields)) for any of the eight request composites. */
export function u8RequestDigest(
  type: U8CompositeType,
  request: Record<string, unknown>,
): Buffer {
  return canonicalDigest(
    `${contractOf(type)}|1|`,
    compositeParts(type, request),
  );
}

export const sourceInventoryRequestDigest = (
  r: Unsigned<U8SourceInventoryRequestV1>,
): Buffer => u8RequestDigest("fb_u8_source_inventory_request_v1", r);
export const fieldMappingRequestDigest = (
  r: Unsigned<U8FieldMappingRequestV1>,
): Buffer => u8RequestDigest("fb_u8_field_mapping_request_v1", r);
export const rehearsalStartRequestDigest = (
  r: Unsigned<U8RehearsalStartRequestV1>,
): Buffer => u8RequestDigest("fb_u8_rehearsal_start_request_v1", r);
export const checkpointAdvanceRequestDigest = (
  r: Unsigned<U8CheckpointAdvanceRequestV1>,
): Buffer => u8RequestDigest("fb_u8_checkpoint_advance_request_v1", r);
export const reconciliationRequestDigest = (
  r: Unsigned<U8ReconciliationRequestV1>,
): Buffer => u8RequestDigest("fb_u8_reconciliation_request_v1", r);
export const recoveryPlanRequestDigest = (
  r: Unsigned<U8RecoveryPlanRequestV1>,
): Buffer => u8RequestDigest("fb_u8_recovery_plan_request_v1", r);
export const readinessReadRequestDigest = (
  r: Unsigned<U8ReadinessReadRequestV1>,
): Buffer => u8RequestDigest("fb_u8_readiness_read_request_v1", r);
export const targetStatusReadRequestDigest = (
  r: Unsigned<U8TargetStatusReadRequestV1>,
): Buffer =>
  u8RequestDigest("fb_u8_synthetic_rehearsal_target_status_read_request_v1", r);

/** Mapping revision-set digest recomputed by start_synthetic_rehearsal_v1: ids ascending, each with its mapping digest. */
export function mappingSetDigest(
  mappings: readonly Readonly<{ id: string; mappingDigest: Buffer }>[],
): Buffer {
  const sorted = [...mappings].sort((a, b) =>
    a.id.toLowerCase() < b.id.toLowerCase()
      ? -1
      : a.id.toLowerCase() > b.id.toLowerCase()
        ? 1
        : 0,
  );
  return canonicalDigest(
    "freebyrd.u8.mapping-set|1|",
    sorted.flatMap((m) => [uuidPart(m.id), hexPart(m.mappingDigest)]),
  );
}

/** Target fact digest recomputed by both the sealed reader and advance_rehearsal_checkpoint_v1. */
export function targetFactDigest(fact: U8TargetFact): Buffer {
  return canonicalDigest("freebyrd.u8.synthetic-rehearsal-target-fact|1|", [
    uuidPart(fact.target_response_id),
    fact.target_contract_name,
    fact.target_contract_version,
    uuidPart(fact.tenant_id),
    uuidPart(fact.location_id),
    fact.scope_kind,
    intPart(fact.source_sequence),
    hexPart(fact.mapping_set_digest),
    hexPart(fact.target_response_digest),
    fact.target_status,
    timestampPart(fact.verified_at_utc),
  ]);
}

/** Literal request/return contract string bound by the registry row. */
export const targetRequestReturnContract = (): string =>
  `${U8_TARGET.contractName}/${U8_TARGET.contractVersion}|request:${U8_REQUEST_FIELDS[
    "fb_u8_synthetic_rehearsal_target_status_read_request_v1"
  ]
    .map(([name]) => name)
    .join(",")}|return:${U8_TARGET_RETURN.join(",")}`;

/** The registry row's three fixed digests. */
export const targetRegistryDigests = () =>
  Object.freeze({
    functionIdentity: sha256Utf8(U8_TARGET.functionIdentity),
    requestReturnContract: sha256Utf8(targetRequestReturnContract()),
    registry: sha256Utf8(
      `freebyrd.u8.rehearsal-target-registry|1|${U8_TARGET.registryCode}|${U8_TARGET.contractName}/${U8_TARGET.contractVersion}|${U8_TARGET.functionIdentity}|${U8_TARGET.ownerRole}|${U8_TARGET.evidenceClassification}|read_only|${U8_TARGET.availabilityPosture}`,
    ),
  });
