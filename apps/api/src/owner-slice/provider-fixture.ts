/**
 * Rhombus-shaped sample bodies. Only the unit tests read them, to check how a
 * delivery is mapped. The app does not play them: it has no simulated camera.
 */

export const RHOMBUS_SCENARIOS = [
  "person",
  "person-later",
  "safety",
  "offline",
  "vehicle",
  "online",
] as const;

export type RhombusScenario = (typeof RHOMBUS_SCENARIOS)[number];

export function isRhombusScenario(value: unknown): value is RhombusScenario {
  return (
    typeof value === "string" &&
    (RHOMBUS_SCENARIOS as readonly string[]).includes(value)
  );
}

/** Stable bytes. `person` and `person-later` share a device and differ as deliveries. */
export function rhombusFixture(scenario: RhombusScenario): string {
  switch (scenario) {
    case "person":
      return JSON.stringify({
        uuid: "sim-person-floor-camera",
        deviceUuid: "floor-camera",
        activityTrigger: "MOTION_HUMAN",
        summary: "Human Motion at Round Rock",
      });
    case "person-later":
      return JSON.stringify({
        uuid: "sim-person-floor-camera-later",
        deviceUuid: "floor-camera",
        activityTrigger: "MOTION_HUMAN",
        summary: "Human Motion at Round Rock",
      });
    case "safety":
      return JSON.stringify({
        uuid: "sim-safety-floor-camera",
        deviceUuid: "floor-camera",
        summary: "Tamper detected at Round Rock",
      });
    case "offline":
      return JSON.stringify({
        uuid: "sim-offline-floor-camera",
        deviceUuid: "floor-camera",
        diagnosticTrigger: "CAMERA_STATUS",
        summary: "Camera Offline: Floor camera at Round Rock is offline",
      });
    case "vehicle":
      return JSON.stringify({
        uuid: "sim-vehicle-lot-camera",
        deviceUuid: "lot-camera",
        activityTrigger: "MOTION_CAR",
        summary: "Motion detected at Round Rock",
      });
    case "online":
      return JSON.stringify({
        uuid: "sim-online-floor-camera",
        deviceUuid: "floor-camera",
        summary: "Floor camera at Round Rock is now online",
      });
  }
}
