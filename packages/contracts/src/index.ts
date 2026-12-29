import type { LocationId, PrincipalId, TenantId } from "@freebyrd/kernel";
export type AuthenticationFacts = Readonly<{
  issuer: string;
  subject: string;
  assertionIdOrHash: string;
  issuedAt: string;
  expiresAt: string;
  authenticationMethodsOrContext?: readonly string[];
  verificationResult: "VERIFIED" | "INVALID" | "EXPIRED" | "ERROR";
  verificationEvidenceReference: string;
}>;
export interface IdentityProvider {
  verifySynthetic(assertion: string): Promise<AuthenticationFacts>;
}
export type ExternalIdentityCrosswalk = Readonly<{
  issuer: string;
  subject: string;
  principalId: PrincipalId;
  tenantId: TenantId;
  locationId: LocationId;
  active: boolean;
}>;
export type ScopeResolution = Readonly<{
  allowed: boolean;
  reason:
    | "VERIFIED_SCOPE"
    | "UNVERIFIED_ASSERTION"
    | "NO_ACTIVE_CROSSWALK"
    | "AMBIGUOUS_CROSSWALK"
    | "INACTIVE_PRINCIPAL"
    | "INACTIVE_MEMBERSHIP"
    | "MISSING_SCOPE"
    | "CROSS_TENANT_SCOPE"
    | "VERIFIER_ERROR";
  principalId?: PrincipalId;
  tenantId?: TenantId;
  locationId?: LocationId;
}>;
export type IdentityClaims = Readonly<{
  providerRole?: string;
  providerGroup?: string;
  providerOrganization?: string;
  email?: string;
  displayName?: string;
}>;
