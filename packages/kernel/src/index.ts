import { randomUUID } from "node:crypto";

export type TenantId = string & { readonly __brand: "TenantId" };
export type LocationId = string & { readonly __brand: "LocationId" };
export type PrincipalId = string & { readonly __brand: "PrincipalId" };
export type CorrelationId = string & { readonly __brand: "CorrelationId" };

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const parseUuidV4 = (value: string, field: string): string => {
  if (!UUID_V4.test(value)) throw new Error(`FB_IDENTIFIER_INVALID_${field}`);
  return value.toLowerCase();
};
export const asTenantId = (value: string): TenantId => value as TenantId;
export const asLocationId = (value: string): LocationId => value as LocationId;
export const asPrincipalId = (value: string): PrincipalId =>
  value as PrincipalId;
export const asCorrelationId = (value: string): CorrelationId =>
  value as CorrelationId;
export const newTenantId = (): TenantId => asTenantId(randomUUID());
export const newLocationId = (): LocationId => asLocationId(randomUUID());
export const newPrincipalId = (): PrincipalId => asPrincipalId(randomUUID());
export const newCorrelationId = (): CorrelationId =>
  asCorrelationId(randomUUID());
export const parseTenantId = (value: string): TenantId =>
  asTenantId(parseUuidV4(value, "TENANT_ID"));
export const parseLocationId = (value: string): LocationId =>
  asLocationId(parseUuidV4(value, "LOCATION_ID"));
export const parsePrincipalId = (value: string): PrincipalId =>
  asPrincipalId(parseUuidV4(value, "PRINCIPAL_ID"));
export const parseCorrelationId = (value: string): CorrelationId =>
  asCorrelationId(parseUuidV4(value, "CORRELATION_ID"));

export type ScopeKind = "TENANT" | "LOCATION";
export type Unit2Scope = Readonly<{
  tenantId: TenantId;
  locationId?: LocationId;
  principalId: PrincipalId;
  correlationId: CorrelationId;
  scopeKind: ScopeKind;
}>;
export function validateUnit2Scope(scope: Unit2Scope): Unit2Scope {
  parseTenantId(scope.tenantId);
  parsePrincipalId(scope.principalId);
  parseCorrelationId(scope.correlationId);
  if (scope.scopeKind === "TENANT" && scope.locationId !== undefined)
    throw new Error("FB_SCOPE_LOCATION_PRESENT_FOR_TENANT");
  if (scope.scopeKind === "LOCATION" && scope.locationId === undefined)
    throw new Error("FB_SCOPE_LOCATION_REQUIRED");
  if (scope.locationId !== undefined) parseLocationId(scope.locationId);
  return scope;
}
