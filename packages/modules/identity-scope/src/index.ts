/** Unit 2 identity-scope boundary: canonical principal/membership shape only; no IdP or authorization claims. */
export const moduleBoundary = Object.freeze({
  name: "identity-scope",
  phase: "UNIT_2_CONTROL_PLANE" as const,
});
export const ownedTables = Object.freeze([
  "freebyrd_identity_scope.principal",
  "freebyrd_identity_scope.principal_scope",
] as const);
