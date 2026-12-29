/** Unit 2 action-ledger-delivery boundary: reservation and PENDING outbox persistence only; no effect execution. */
export const moduleBoundary = Object.freeze({
  name: "action-ledger-delivery",
  phase: "UNIT_2_CONTROL_PLANE" as const,
});
export const ownedTables = Object.freeze([
  "freebyrd_action_ledger_delivery.normalized_consequence",
  "freebyrd_action_ledger_delivery.action_reservation",
  "freebyrd_action_ledger_delivery.canonical_event_outbox",
] as const);
export const reservationStates = Object.freeze([
  "RESERVED",
  "CANCELLED",
  "EXPIRED",
] as const);
export const outboxPersistenceStates = Object.freeze(["PENDING"] as const);
/** Unit 4 additive named exports (closed contracts and canonical digest); Unit 2 exports above are unchanged. */
export * as unit4 from "./unit4/index.js";
