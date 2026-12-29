/** Baseline 1 compileable boundary only; no product behavior. */
export const moduleBoundary = Object.freeze({
  name: "provider-capability-health",
  phase: "BASELINE_1_BOUNDARY_ONLY" as const,
});
/** U6-foundation additive named exports (connection, capability snapshot, revocation and N2 lifecycle-fact contracts); Baseline 1 exports above are unchanged. */
export * as unit6 from "./unit6/index.js";
