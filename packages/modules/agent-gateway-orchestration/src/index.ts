/** Baseline 1 compileable boundary only; no product behavior. */
export const moduleBoundary = Object.freeze({
  name: "agent-gateway-orchestration",
  phase: "BASELINE_1_BOUNDARY_ONLY" as const,
});
/** Unit 7 additive named exports (closed gateway/SDR/subscription contracts and digests); Baseline 1 exports above are unchanged. */
export * as unit7 from "./unit7/index.js";
