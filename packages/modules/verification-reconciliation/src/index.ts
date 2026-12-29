/** Baseline 1 compileable boundary only; no product behavior. */
export const moduleBoundary = Object.freeze({
  name: "verification-reconciliation",
  phase: "BASELINE_1_BOUNDARY_ONLY" as const,
});
/** Unit 4 additive typed transition-request/handoff contracts; no ledger write, provider call or reissue. */
export * as unit4 from "./unit4/index.js";
