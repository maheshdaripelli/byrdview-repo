import { describe, expect, it } from "vitest";
import {
  DAY_MS,
  HISTORY_DAYS,
  NEVER_SCRIPTED,
  eventsBetween,
  eventsForDay,
  weakMachine,
  worldLine,
  type MockEvent,
} from "../../apps/api/src/owner-slice/mock-world.js";
import { readStore, type MachineSignal } from "../../apps/api/src/owner-slice/vgm.js";

const machines = [
  { id: "w1", name: "Washer 1" },
  { id: "w2", name: "Washer 2" },
  { id: "w3", name: "Washer 3" },
  { id: "d1", name: "Dryer 1" },
];
const now = Date.parse("2026-11-20T18:00:00.000Z");
const startedAt = now - HISTORY_DAYS * DAY_MS;

function history(seed: number): MockEvent[] {
  return eventsBetween({ seed, startedAt, from: startedAt, to: now, machines });
}

describe("the simulated store", () => {
  it("gives the same events for the same seed and clock", () => {
    expect(history(42)).toEqual(history(42));
    expect(history(42)).not.toEqual(history(43));
  });

  it("returns only events after the cursor and up to now, oldest first", () => {
    const events = history(42);
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) {
      expect(event.at).toBeGreaterThan(startedAt);
      expect(event.at).toBeLessThanOrEqual(now);
    }
    const sorted = [...events].sort((a, b) => a.at - b.at);
    expect(events.map((event) => event.at)).toEqual(
      sorted.map((event) => event.at),
    );
  });

  it("does not play an event twice when the clock moves on", () => {
    const middle = startedAt + 5 * DAY_MS + 1234;
    const first = eventsBetween({ seed: 7, startedAt, from: startedAt, to: middle, machines });
    const second = eventsBetween({ seed: 7, startedAt, from: middle, to: now, machines });
    expect([...first, ...second]).toEqual(history(7));
  });

  it("says every event is simulated", () => {
    for (const event of history(42)) {
      expect(event.detail.startsWith("Simulated.")).toBe(true);
    }
  });

  it("never scripts a person at the door or a safety problem", () => {
    const kinds = new Set(
      history(42)
        .filter((event) => event.type === "INCIDENT")
        .map((event) => (event.type === "INCIDENT" ? event.kind : "")),
    );
    for (const kind of NEVER_SCRIPTED) expect(kinds.has(kind as never)).toBe(false);
  });

  it("makes one machine fail more often in the second week", () => {
    for (const seed of [1, 42, 9001]) {
      const weak = weakMachine(seed, machines);
      expect(weak).not.toBeNull();
      const faults = history(seed).filter(
        (event) =>
          event.type === "SIGNAL" &&
          event.machineId === weak?.id &&
          event.kind !== "UP",
      );
      const recent = faults.filter((event) => event.at > now - 7 * DAY_MS);
      const prior = faults.filter((event) => event.at <= now - 7 * DAY_MS);
      expect(recent.length).toBeGreaterThanOrEqual(3);
      expect(recent.length).toBeGreaterThan(prior.length);
    }
  });

  it("gives the Virtual GM enough to propose on the failing machine", () => {
    const seed = 42;
    const names = new Map(machines.map((machine) => [machine.id, machine.name]));
    const signals: MachineSignal[] = history(seed)
      .filter((event) => event.type === "SIGNAL")
      .map((event) =>
        event.type === "SIGNAL"
          ? {
              machineId: event.machineId,
              machineName: names.get(event.machineId) ?? event.machineId,
              kind: event.kind,
              at: event.at,
            }
          : (undefined as never),
      );
    const proposals = readStore({
      now,
      signals,
      reports: [],
      storeOpen: true,
      providers: [],
    });
    const recurring = proposals.filter(
      (proposal) => proposal.scenario === "MACHINE_RECURRING",
    );
    expect(recurring.map((proposal) => proposal.machineId)).toEqual([
      weakMachine(seed, machines)?.id,
    ]);
  });

  it("caps a long gap to the history window", () => {
    const events = eventsBetween({
      seed: 42,
      startedAt: now - 400 * DAY_MS,
      from: now - 400 * DAY_MS,
      to: now,
      machines,
    });
    const oldest = Math.min(...events.map((event) => event.at));
    expect(oldest).toBeGreaterThan(now - (HISTORY_DAYS + 3) * DAY_MS);
  });

  it("has nothing to play without machines", () => {
    expect(eventsForDay(42, 20000, 20000, [])).toEqual([]);
  });

  it("does not call the script real", () => {
    expect(worldLine({ on: false, signals: 0, incidents: 0, lastAt: null })).toContain(
      "until a person clicks",
    );
    expect(
      worldLine({ on: true, signals: 12, incidents: 3, lastAt: "2026-11-20T10:00:00.000Z" }),
    ).toContain("None of them came from a real device");
  });
});
