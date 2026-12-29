/** Unit 2 tenant/location boundary: canonical scope records only; no policy behavior. */
export const moduleBoundary = Object.freeze({
  name: "tenant-location",
  phase: "UNIT_2_CONTROL_PLANE" as const,
});
export const ownedTables = Object.freeze([
  "freebyrd_tenant_location.tenant",
  "freebyrd_tenant_location.location",
] as const);
