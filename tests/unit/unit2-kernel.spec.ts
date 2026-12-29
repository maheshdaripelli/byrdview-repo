import { describe, expect, it } from "vitest";
import {
  newCorrelationId,
  newLocationId,
  newPrincipalId,
  newTenantId,
  parseTenantId,
  validateUnit2Scope,
} from "@freebyrd/kernel";
describe("Unit 2 canonical identifiers and scope shape", () => {
  it("generates UUIDv4 identifiers without a provider identifier dependency", () => {
    for (const value of [
      newTenantId(),
      newLocationId(),
      newPrincipalId(),
      newCorrelationId(),
    ])
      expect(value).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
  });
  it("rejects malformed canonical identifiers before SQL", () => {
    expect(() => parseTenantId("provider-account-7")).toThrow(
      "FB_IDENTIFIER_INVALID_TENANT_ID",
    );
  });
  it("requires an exact location only for LOCATION scope", () => {
    const base = {
      tenantId: newTenantId(),
      principalId: newPrincipalId(),
      correlationId: newCorrelationId(),
    };
    expect(() =>
      validateUnit2Scope({
        ...base,
        scopeKind: "TENANT",
        locationId: newLocationId(),
      }),
    ).toThrow("FB_SCOPE_LOCATION_PRESENT_FOR_TENANT");
    expect(() =>
      validateUnit2Scope({ ...base, scopeKind: "LOCATION" }),
    ).toThrow("FB_SCOPE_LOCATION_REQUIRED");
    expect(
      validateUnit2Scope({
        ...base,
        scopeKind: "LOCATION",
        locationId: newLocationId(),
      }).scopeKind,
    ).toBe("LOCATION");
  });
});
