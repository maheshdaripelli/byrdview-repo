export type RestrictivePolicyDecisionClass =
  "F0_ONLY" | "REQUIRE_F1" | "RED_ROUTE" | "DENY";
export type PolicyDecisionCommand = Readonly<{
  tenantId: string;
  locationId: string | null;
  correlationId: string;
  inputSnapshotHash: string;
  candidateDecisionClass: RestrictivePolicyDecisionClass;
}>;
export const moduleBoundary = Object.freeze({
  name: "policy-action",
  phase: "UNIT3_S3_RESTRICTIVE_NO_EFFECT" as const,
});
