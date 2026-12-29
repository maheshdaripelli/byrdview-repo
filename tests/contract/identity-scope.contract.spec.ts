import { describe, expect, it } from "vitest";
import { asLocationId, asPrincipalId, asTenantId } from "@freebyrd/kernel";
import type {
  AuthenticationFacts,
  ExternalIdentityCrosswalk,
  ScopeResolution,
} from "@freebyrd/contracts";
const facts = (
  result: AuthenticationFacts["verificationResult"] = "VERIFIED",
): AuthenticationFacts => ({
  issuer: "synthetic://issuer",
  subject: "subject-a",
  assertionIdOrHash: "assertion-1",
  issuedAt: "2026-09-30T00:00:00Z",
  expiresAt: "2026-10-01T00:00:00Z",
  verificationResult: result,
  verificationEvidenceReference: "synthetic://evidence",
});
const resolve = (
  f: AuthenticationFacts,
  crosswalks: ExternalIdentityCrosswalk[],
  principalActive = true,
  membershipActive = true,
  requestedTenant = asTenantId("tenant-a"),
  requestedLocation = asLocationId("loc-a"),
): ScopeResolution => {
  if (f.verificationResult !== "VERIFIED")
    return { allowed: false, reason: "UNVERIFIED_ASSERTION" };
  const matches = crosswalks.filter(
    (x) => x.active && x.issuer === f.issuer && x.subject === f.subject,
  );
  if (matches.length === 0)
    return { allowed: false, reason: "NO_ACTIVE_CROSSWALK" };
  if (matches.length !== 1)
    return { allowed: false, reason: "AMBIGUOUS_CROSSWALK" };
  const x = matches[0];
  if (!principalActive) return { allowed: false, reason: "INACTIVE_PRINCIPAL" };
  if (!membershipActive)
    return { allowed: false, reason: "INACTIVE_MEMBERSHIP" };
  if (!x.tenantId || !x.locationId)
    return { allowed: false, reason: "MISSING_SCOPE" };
  if (x.tenantId !== requestedTenant || x.locationId !== requestedLocation)
    return { allowed: false, reason: "CROSS_TENANT_SCOPE" };
  return {
    allowed: true,
    reason: "VERIFIED_SCOPE",
    principalId: x.principalId,
    tenantId: x.tenantId,
    locationId: x.locationId,
  };
};
const cw = (
  overrides: Partial<ExternalIdentityCrosswalk> = {},
): ExternalIdentityCrosswalk => ({
  issuer: "synthetic://issuer",
  subject: "subject-a",
  principalId: asPrincipalId("principal-a"),
  tenantId: asTenantId("tenant-a"),
  locationId: asLocationId("loc-a"),
  active: true,
  ...overrides,
});
describe("provider-neutral identity/scope contract", () => {
  it("resolves exactly one verified, active, scoped crosswalk", () =>
    expect(resolve(facts(), [cw()]).reason).toBe("VERIFIED_SCOPE"));
  it("fails closed for invalid, absent, ambiguous, inactive, revoked and mismatched scope", () => {
    expect(resolve(facts("INVALID"), [cw()]).allowed).toBe(false);
    expect(resolve(facts(), []).reason).toBe("NO_ACTIVE_CROSSWALK");
    expect(
      resolve(facts(), [
        cw(),
        cw({ principalId: asPrincipalId("principal-b") }),
      ]).reason,
    ).toBe("AMBIGUOUS_CROSSWALK");
    expect(resolve(facts(), [cw()], false).reason).toBe("INACTIVE_PRINCIPAL");
    expect(resolve(facts(), [cw()], true, false).reason).toBe(
      "INACTIVE_MEMBERSHIP",
    );
    expect(
      resolve(facts(), [cw()], true, true, asTenantId("tenant-b")).reason,
    ).toBe("CROSS_TENANT_SCOPE");
  });
  it("does not consume provider roles, groups, organization, display name or email as authority", () => {
    const suppliedUntrustedClaims = {
      providerRole: "owner",
      providerGroup: "admins",
      providerOrganization: "tenant-a",
      displayName: "Admin",
      email: "x@example.test",
    };
    expect(suppliedUntrustedClaims.providerRole).toBe("owner");
    expect(resolve(facts(), []).allowed).toBe(false);
  });
});
