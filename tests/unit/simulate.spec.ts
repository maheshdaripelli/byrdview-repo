import { describe, expect, it } from "vitest";
import {
  MOCK_CALLS,
  SOURCES,
  SOURCE_TITLES,
  isSource,
  simulate,
} from "../../apps/api/src/owner-slice/simulate.js";

describe("mock adapters", () => {
  it("accepts a refund request without sending money", () => {
    const reply = simulate("payments", "refund");
    expect(reply.result).toBe("REQUESTED");
    expect(reply.detail).toContain("No money was sent");
  });

  it("keeps a text as not sent", () => {
    const reply = simulate("text", "send", "NOT_SENT");
    expect(reply.result).toBe("NOT_SENT");
    expect(reply.detail).toContain("return code stays");
  });

  it("has no mock camera or mock door, because those are real", () => {
    expect(SOURCES).not.toContain("camera");
    expect(SOURCES).not.toContain("door");
    expect(isSource("camera")).toBe(false);
    expect(isSource("door")).toBe(false);
    expect(Object.keys(MOCK_CALLS)).not.toContain("camera");
    expect(Object.keys(MOCK_CALLS)).not.toContain("door");
    expect(Object.keys(SOURCE_TITLES)).not.toContain("camera");
    expect(Object.keys(SOURCE_TITLES)).not.toContain("door");
    for (const source of SOURCES) {
      expect(simulate(source, "status").detail).not.toMatch(/camera/i);
      expect(simulate(source, "status").detail).not.toMatch(/Mock door/i);
    }
  });

  it("answers every other mock without a live effect", () => {
    expect(simulate("cards", "read", "UNKNOWN").detail).toContain("no charge");
    expect(simulate("machines", "status", "UNKNOWN").detail).toContain(
      "not telemetry",
    );
    expect(simulate("wdf", "release", "UNKNOWN").detail).toContain(
      "released no order",
    );
    expect(simulate("phone", "call", "NOT_SENT").detail).toContain("no call");
  });
});
