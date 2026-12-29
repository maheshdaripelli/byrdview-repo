export const SIMULATED_SEAMS = [
  "DOOR",
  "WDF_ENTRY",
  "WDF_ZONE",
  "WDF_RELEASE",
] as const;

export type SimulatedSeam = (typeof SIMULATED_SEAMS)[number];

export const SIMULATED_STATES = [
  "UNKNOWN",
  "SIMULATED_ALLOW",
  "SIMULATED_DENY",
] as const;

export type SimulatedState = (typeof SIMULATED_STATES)[number];

export type SeamUpdate = Readonly<{
  seam: SimulatedSeam;
  state: SimulatedState;
}>;

export function parseSeamUpdate(body: unknown): SeamUpdate | null {
  if (typeof body !== "object" || body === null) return null;
  const seam = "seam" in body ? body.seam : "";
  const state = "state" in body ? body.state : "";
  if (!SIMULATED_SEAMS.includes(seam as SimulatedSeam)) return null;
  if (!SIMULATED_STATES.includes(state as SimulatedState)) return null;
  return { seam: seam as SimulatedSeam, state: state as SimulatedState };
}

export function seamMeaning(seam: SimulatedSeam, state: SimulatedState): string {
  if (seam === "DOOR") {
    if (state === "SIMULATED_ALLOW")
      return "Simulated allow. The lock did not move, and entry is not verified.";
    if (state === "SIMULATED_DENY")
      return "Simulated deny. The lock did not move.";
    return "The door result is unknown. The lock did not move.";
  }
  if (seam === "WDF_ENTRY") {
    if (state === "SIMULATED_ALLOW")
      return "Simulated store entry only. The zone stays closed and no order was released.";
    if (state === "SIMULATED_DENY")
      return "Simulated entry deny. The zone and the order were not changed.";
    return "Store entry is unknown. The zone and the order were not changed.";
  }
  if (seam === "WDF_ZONE") {
    if (state === "SIMULATED_ALLOW")
      return "Simulated zone only. The store door and the order were not changed.";
    if (state === "SIMULATED_DENY")
      return "Simulated zone deny. No order was released.";
    return "The restricted zone is unknown. No order was released.";
  }
  if (state === "SIMULATED_ALLOW")
    return "Simulated release mark. No order was released, and the door did not open.";
  if (state === "SIMULATED_DENY")
    return "Simulated hold. The order stays unreleased.";
  return "Order release is unknown. Nothing was released.";
}
