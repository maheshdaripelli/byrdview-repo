/** Baseline 1 compileable boundary only; no product behavior. */
export const moduleBoundary = Object.freeze({
  name: "event-ingress-normalization",
  phase: "BASELINE_1_BOUNDARY_ONLY" as const,
});
/** Unit 5 additive named exports (raw-first capture, canonical event and U5-owned delivery contracts); Baseline 1 exports above are unchanged. */
export * as unit5 from "./unit5/index.js";
