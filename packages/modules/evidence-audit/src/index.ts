/** Unit 2 evidence-audit boundary: append-only integrity primitives only. */
export const moduleBoundary = Object.freeze({
  name: "evidence-audit",
  phase: "UNIT_2_CONTROL_PLANE" as const,
});
export const ownedTables = Object.freeze([
  "freebyrd_evidence_audit.audit_head",
  "freebyrd_evidence_audit.audit_event",
] as const);
export const integrityHashVersion = 1 as const;
/** Unit 5 additive named exports (opaque evidence reference and access-audit contracts); Unit 2 exports above are unchanged. */
export * as unit5 from "./unit5/index.js";
