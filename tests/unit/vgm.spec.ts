import { describe, expect, it } from "vitest";
import { readStore, type MachineSignal, type StoreReport } from "../../apps/api/src/owner-slice/vgm.js";

const WEEK = 7 * 24 * 60 * 60 * 1000;
const now = Date.parse("2026-11-17T18:00:00.000Z");

function down(day: number, kind: MachineSignal["kind"] = "DOWN"): MachineSignal {
  return {
    machineId: "w3",
    machineName: "Washer 3",
    kind,
    at: now - day * 24 * 60 * 60 * 1000,
  };
}

function report(kind: string, day: number, visitorId: string | null): StoreReport {
  return {
    kind,
    machineId: kind === "WET_FLOOR" || kind === "ACCESS_HELP" ? null : "w3",
    machineName: kind === "WET_FLOOR" || kind === "ACCESS_HELP" ? null : "Washer 3",
    visitorId,
    at: now - day * 24 * 60 * 60 * 1000,
  };
}

describe("Virtual GM", () => {
  it("proposes an hours check when the store is closed and a customer still reported", () => {
    const proposals = readStore({
      now,
      storeOpen: false,
      signals: [],
      reports: [report("WILL_NOT_START", 0, "a")],
    });
    const found = proposals.find((item) => item.scenario === "OPENING_CLOSING");
    expect(found?.title).toContain("Hours say closed");
    expect(found?.reason).toContain("Nobody has been sent");
    expect(found?.reason).toContain("door was not opened");
  });

  it("stays quiet on hours when the store is open", () => {
    const proposals = readStore({
      now,
      storeOpen: true,
      signals: [],
      reports: [report("WILL_NOT_START", 0, "a")],
    });
    expect(proposals.some((item) => item.scenario === "OPENING_CLOSING")).toBe(
      false,
    );
  });

  it("reads mock provider results as the store's providers", () => {
    const proposals = readStore({
      now,
      signals: [],
      reports: [],
      providers: [
        {
          source: "door",
          result: "REQUESTED",
          detail:
            "Rhombus accepted the unlock command. That is not proof the lock moved.",
        },
      ],
    });
    const found = proposals.find((item) => item.scenario === "PROVIDER_ANSWER");
    expect(found?.title).toBe("The providers answered");
    expect(found?.reason).toContain("not proof the lock moved");
    expect(found?.reason).toContain("no money was sent");
    expect(found?.reason).toContain("incomplete evidence");
    expect(found?.reason).toContain("Silence after this line is not proof");
  });

  it("asks for a technician when a machine is down more often", () => {
    const proposals = readStore({
      now,
      signals: [down(10), down(6), down(2), down(1)],
      reports: [],
    });
    const found = proposals.find((item) => item.scenario === "MACHINE_RECURRING");
    expect(found?.title).toBe("Washer 3 is failing more often");
    expect(found?.reason).toContain("Nobody has been sent");
    expect(found?.reason).toContain("nothing has been ordered");
    expect(found?.agreedLine).toContain("Nobody has been sent");
  });

  it("stays quiet when the machine was put back", () => {
    const proposals = readStore({
      now,
      signals: [down(6), down(3), down(2), { ...down(0), kind: "UP" }],
      reports: [],
    });
    expect(proposals.some((item) => item.machineId === "w3")).toBe(false);
  });

  it("notices a machine that fails again soon after it was put back", () => {
    const proposals = readStore({
      now,
      signals: [down(3), { ...down(1), kind: "UP" }, down(0)],
      reports: [],
    });
    expect(proposals.map((item) => item.scenario)).toEqual(["MACHINE_RELAPSED"]);
    expect(proposals[0]?.reason).toContain("not call it fixed");
  });

  it("keeps two customers on one machine as separate threads", () => {
    const proposals = readStore({
      now,
      signals: [],
      reports: [
        report("WILL_NOT_START", 1, "a"),
        report("WILL_NOT_START", 0, "b"),
      ],
    });
    const found = proposals.find((item) => item.scenario === "SAME_MACHINE");
    expect(found?.reason).toContain("Each report stays its own thread");
    expect(found?.reason).toContain("not a verified failure");
  });

  it("does not treat one customer reporting twice as two customers", () => {
    const proposals = readStore({
      now,
      signals: [],
      reports: [
        report("WILL_NOT_START", 1, "a"),
        report("WILL_NOT_START", 0, "a"),
      ],
    });
    expect(proposals.some((item) => item.scenario === "SAME_MACHINE")).toBe(false);
  });

  it("asks the owner to look before another refund is discussed", () => {
    const proposals = readStore({
      now,
      signals: [],
      reports: [
        report("CARD_NO_START", 3, "a"),
        report("CARD_NO_START", 2, "a"),
        report("CARD_NO_START", 1, "b"),
      ],
    });
    const found = proposals.filter((item) => item.scenario === "REFUND_WATCH");
    expect(found.length).toBeGreaterThan(0);
    for (const item of found) {
      expect(item.reason).toContain("no money was sent");
      expect(item.reason).toContain("Customer Service still owns a refund");
    }
  });

  it("brings a repeated wet floor and a repeated lockout back to the owner", () => {
    const proposals = readStore({
      now,
      signals: [],
      reports: [
        report("WET_FLOOR", 2, null),
        report("WET_FLOOR", 1, null),
        report("ACCESS_HELP", 2, "a"),
        report("ACCESS_HELP", 0, "b"),
      ],
    });
    const wet = proposals.find((item) => item.dedupeKey === "vgm:safety:WET_FLOOR");
    const entry = proposals.find((item) => item.dedupeKey === "vgm:safety:ACCESS_HELP");
    expect(wet?.reason).toContain("cannot be set aside");
    expect(wet?.reason).toContain("Nobody is coming");
    expect(entry?.reason).toContain("does not call 911");
    expect(entry?.reason).toContain("door was not opened");
  });

  it("ignores its own earlier notes", () => {
    const proposals = readStore({
      now,
      signals: [],
      reports: [
        report("VGM_WATCH", 1, null),
        report("VGM_WATCH", 0, null),
      ],
    });
    expect(proposals).toEqual([]);
  });

  it("uses a week boundary", () => {
    expect(WEEK).toBeGreaterThan(0);
    const proposals = readStore({
      now,
      signals: [down(20), down(18), down(16)],
      reports: [],
    });
    expect(proposals).toEqual([]);
  });
});
