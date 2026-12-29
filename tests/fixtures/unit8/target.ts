/**
 * Unit 8 fixture-only LOCAL_SYNTHETIC target status (work order §2.2/§5.3). The disposable bootstrap administrator
 * seeds synthetic_rehearsal_target_status rows inside one fully scoped transaction; no Unit 8 port, runtime, recovery
 * authority or read consumer writes it, and it is entirely distinct from M603's migration-owner registry row.
 * Synthetic metadata and fixed digests only; no payload, locator, provider identifier or credential.
 */
import type { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { asFixtureAdministrator, type U5Scope } from "../unit5/session.js";
import { unit8 as u8 } from "../../../packages/modules/migration-readiness/src/index.js";
import { u8SyntheticDigest } from "./kit.js";

export const U8 = "freebyrd_migration_readiness" as const;

export type SeededTarget = Readonly<{
  fact: u8.U8TargetFact;
  factDigest: Buffer;
  ref: u8.U8TargetRehearsalEvidenceRefV1;
}>;

export type TargetSeedOptions = Partial<{
  status: u8.U8TargetFact["target_status"];
  verifiedAt: Date;
  /** Store a deliberately wrong fact digest (tamper case). */
  tamperFactDigest: boolean;
  sequence: number;
  mappingSetDigest: Buffer;
}>;

/** Seeds one fixture-only target status fact for a checkpoint position and returns the matching evidence locator. */
export async function seedTargetStatus(
  pool: Pool,
  scope: U5Scope,
  sequence: number,
  mappingSetDigest: Buffer,
  options: TargetSeedOptions = {},
): Promise<SeededTarget> {
  const id = randomUUID();
  const fact: u8.U8TargetFact = {
    target_response_id: id,
    target_contract_name: u8.U8_TARGET.contractName,
    target_contract_version: u8.U8_TARGET.contractVersion,
    tenant_id: scope.tenantId,
    location_id: scope.locationId,
    scope_kind: scope.scopeKind,
    source_sequence: options.sequence ?? sequence,
    mapping_set_digest: options.mappingSetDigest ?? mappingSetDigest,
    target_response_digest: u8SyntheticDigest(`target-response|${id}`),
    target_status: options.status ?? "CONFIRMED",
    verified_at_utc: options.verifiedAt ?? new Date(Date.now() - 60_000),
  };
  const factDigest = options.tamperFactDigest
    ? u8SyntheticDigest(`tampered|${id}`)
    : u8.targetFactDigest(fact);
  await asFixtureAdministrator(pool, scope, (c) =>
    c.query(
      `INSERT INTO ${U8}.synthetic_rehearsal_target_status(target_response_id, target_contract_name,
         target_contract_version, tenant_id, location_id, scope_kind, source_sequence, mapping_set_digest,
         target_response_digest, target_status, verified_at_utc, target_fact_digest, evidence_classification)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'LOCAL_SYNTHETIC')`,
      [
        id,
        fact.target_contract_name,
        fact.target_contract_version,
        fact.tenant_id,
        fact.location_id,
        fact.scope_kind,
        fact.source_sequence,
        fact.mapping_set_digest,
        fact.target_response_digest,
        fact.target_status,
        fact.verified_at_utc,
        factDigest,
      ],
    ),
  );
  return {
    fact,
    factDigest,
    ref: {
      target_contract_name: fact.target_contract_name,
      target_contract_version: fact.target_contract_version,
      target_response_id: id,
      target_response_digest: fact.target_response_digest as Buffer,
      source_sequence: sequence,
      tenant_id: scope.tenantId,
      location_id: scope.locationId,
      scope_kind: scope.scopeKind,
      mapping_set_digest: mappingSetDigest,
      verification_timestamp_utc: fact.verified_at_utc as Date,
    },
  };
}

/** A locator for a response id that was never seeded (absent target row). */
export function unseededRef(
  scope: U5Scope,
  sequence: number,
  mappingSetDigest: Buffer,
): u8.U8TargetRehearsalEvidenceRefV1 {
  const id = randomUUID();
  return {
    target_contract_name: u8.U8_TARGET.contractName,
    target_contract_version: u8.U8_TARGET.contractVersion,
    target_response_id: id,
    target_response_digest: u8SyntheticDigest(`target-response|${id}`),
    source_sequence: sequence,
    tenant_id: scope.tenantId,
    location_id: scope.locationId,
    scope_kind: scope.scopeKind,
    mapping_set_digest: mappingSetDigest,
    verification_timestamp_utc: new Date(Date.now() - 60_000),
  };
}
