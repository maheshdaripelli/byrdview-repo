/**
 * Shared Unit 5 / U6-foundation test-session helpers: composite-port invocation, scope envelopes, and the disposable
 * bootstrap-administrator fixture session (complete SET LOCAL tenant/location/principal/correlation scope; D2 §3.2
 * rule 3). Local/synthetic only.
 */
import type { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";

export { expectFailure, finish, inScope, scoped } from "../unit4/harness.js";
export const IN = "freebyrd_event_ingress_normalization";
export const HE = "freebyrd_provider_capability_health";
export const AD = "freebyrd_provider_adapters";
export const EV = "freebyrd_evidence_audit";

/** JSON form accepted by jsonb_populate_record: bytea as \x-hex, timestamps ISO, bigint as text. */
export function toRecordJson(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (Buffer.isBuffer(value)) return `\\x${value.toString("hex")}`;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(toRecordJson);
  if (typeof value === "object")
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        toRecordJson(v),
      ]),
    );
  return value;
}

/** Calls one single-composite-argument port and returns its rows. */
export async function callPort(
  client: PoolClient,
  qualifiedFunction: string,
  qualifiedType: string,
  request: unknown,
): Promise<Record<string, unknown>[]> {
  return (
    await client.query(
      `SELECT * FROM ${qualifiedFunction}(jsonb_populate_record(NULL::${qualifiedType}, $1::jsonb))`,
      [JSON.stringify(toRecordJson(request))],
    )
  ).rows;
}

export type U5Scope = Readonly<{
  tenantId: string;
  locationId: string | null;
  scopeKind: "TENANT" | "LOCATION";
  principalId: string;
}>;

export const envelopeBase = (scope: U5Scope, correlationId: string) => ({
  request_id: randomUUID(),
  idempotency_key: randomUUID(),
  tenant_id: scope.tenantId,
  location_id: scope.locationId,
  scope_kind: scope.scopeKind,
  principal_ref: scope.principalId,
  correlation_id: correlationId,
  causation_id: null,
});

export const asScope = (s: U5Scope, correlationId?: string) => ({
  tenantId: s.tenantId,
  principalId: s.principalId,
  locationId: s.locationId,
  ...(correlationId ? { correlationId } : {}),
});

export type U6Connection = Readonly<{
  providerConnectionId: string;
  connectionDigest: Buffer;
  connectionVersion: number;
}>;
export type U5Mapping = Readonly<{
  ingressMappingId: string;
  ingressMappingDigest: Buffer;
  adapterMappingId: string;
  adapterMappingDigest: Buffer;
}>;

export type U5Crosswalk = Readonly<{
  externalKeyHash: Buffer;
  canonicalObjectId: string;
  canonicalObjectDigest: Buffer;
}>;

/**
 * D2 §3.2 rule 3 / D3 §4.1: the disposable bootstrap administrator seeds fixture-only facts inside one transaction
 * with a complete SET LOCAL scope. Test-fixture exception only: no product port, runtime grant or module import.
 */
export async function asFixtureAdministrator<T>(
  pool: Pool,
  scope: U5Scope,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT set_config('app.tenant_id',$1,true), set_config('app.principal_id',$2,true), set_config('app.correlation_id',$3,true), set_config('app.location_id',$4,true)",
      [scope.tenantId, scope.principalId, randomUUID(), scope.locationId ?? ""],
    );
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Superuser count helper (bypasses RLS; evidence observation only). */
export async function count(
  pool: Pool,
  sql: string,
  params: unknown[] = [],
): Promise<number> {
  return Number(
    (await pool.query(`SELECT count(*)::int AS n FROM (${sql}) q`, params))
      .rows[0].n,
  );
}
