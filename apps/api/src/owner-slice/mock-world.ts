/**
 * The simulated store. It scripts what machines, card readers and the
 * wash-dry-fold desk would report, so a store has history without anyone
 * clicking. Every event is synthetic: no machine, reader or bag exists.
 * It never scripts a camera. Camera events come only from the real camera.
 * The same seed and the same clock always give the same events.
 */

export type MockMachine = Readonly<{ id: string; name: string }>;

export type MockSignal = Readonly<{
  type: "SIGNAL";
  at: number;
  machineId: string;
  kind: "DOWN" | "UP" | "FAULT";
  detail: string;
}>;

export type MockIncident = Readonly<{
  type: "INCIDENT";
  at: number;
  source: "MACHINE" | "POS";
  kind: "READER_FLICKER" | "CARD_NO_START" | "UNMATCHED_BAG";
  subject: string;
  detail: string;
}>;

export type MockEvent = MockSignal | MockIncident;

export const MOCK_LABEL = "Simulated.";
export const DAY_MS = 24 * 60 * 60 * 1000;
export const HISTORY_DAYS = 14;
/** Camera events are never scripted. They come only from the real camera. */
export const NEVER_SCRIPTED = [
  "PERSON_PRESENT",
  "BAD_ACTOR",
  "CAMERA_OFFLINE",
] as const;

function mix(a: number, b: number) {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b >>> 0), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Small deterministic generator. Not for secrets. */
function rng(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function minute(day: number, at: number) {
  return day * DAY_MS + Math.floor(at) * 60 * 1000;
}

/** The machine this store's story is about: it fails more often as days pass. */
export function weakMachine(seed: number, machines: readonly MockMachine[]) {
  if (machines.length === 0) return null;
  const ordered = [...machines].sort((a, b) => a.id.localeCompare(b.id));
  return ordered[mix(seed, 7) % ordered.length] ?? null;
}

/**
 * Events for one calendar day (UTC day number since 1970).
 * `age` is whole days since the simulation started; the weak machine gets worse with age.
 */
export function eventsForDay(
  seed: number,
  day: number,
  startDay: number,
  machines: readonly MockMachine[],
  /** When a person marked the failing machine's work done. After that the script lets it run. */
  repairedAt: number | null = null,
  /**
   * The failing machine chosen when the simulation was switched on. Adding or
   * retiring a machine later must not move the story to a different machine.
   * If that machine is gone from the list, no machine is failing.
   */
  weakId: string | null = null,
): MockEvent[] {
  const events: MockEvent[] = [];
  if (machines.length === 0) return events;
  const next = rng(mix(seed, day));
  const ordered = [...machines].sort((a, b) => a.id.localeCompare(b.id));
  const weak =
    weakId === null
      ? weakMachine(seed, ordered)
      : (ordered.find((machine) => machine.id === weakId) ?? null);
  const age = Math.max(0, day - startDay);

  // One heartbeat per healthy machine per day, in the morning.
  for (const machine of ordered) {
    if (weak && machine.id === weak.id) continue;
    events.push({
      type: "SIGNAL",
      at: minute(day, 7 * 60 + next() * 90),
      machineId: machine.id,
      kind: "UP",
      detail: `${MOCK_LABEL} ${machine.name} reported a completed cycle. This is not real telemetry.`,
    });
  }

  if (weak) {
    // First week: a fault every third day. Second week on: daily, then twice a day.
    const faults =
      age < 7 ? (day % 3 === 0 ? 1 : 0) : age < 11 ? 1 : 2;
    for (let index = 0; index < faults; index += 1) {
      const at = 9 * 60 + next() * 9 * 60;
      if (repairedAt !== null && minute(day, at) > repairedAt) {
        // After the work was marked done the script reports cycles, not faults.
        // That is the script's story. No real machine was serviced.
        events.push({
          type: "SIGNAL",
          at: minute(day, at),
          machineId: weak.id,
          kind: "UP",
          detail: `${MOCK_LABEL} ${weak.name} reported a completed cycle after the work was marked done. This is not real telemetry.`,
        });
        continue;
      }
      events.push({
        type: "SIGNAL",
        at: minute(day, at),
        machineId: weak.id,
        kind: index === 0 ? "FAULT" : "DOWN",
        detail: `${MOCK_LABEL} ${weak.name} reported a drain fault and stopped mid-cycle. This is not real telemetry.`,
      });
      // In the first week it comes back on its own. That is not a repair.
      // After that it stays down, so the latest signal is a fault.
      if (age >= 7) continue;
      events.push({
        type: "SIGNAL",
        at: minute(day, at + 40 + next() * 50),
        machineId: weak.id,
        kind: "UP",
        detail: `${MOCK_LABEL} ${weak.name} reported running again. Nobody repaired it. This is not real telemetry.`,
      });
    }
    // A card taken with no cycle on the weak machine, about every fourth day.
    const cardAt = minute(day, 12 * 60 + next() * 6 * 60);
    if (
      mix(seed, day * 31 + 5) % 4 === 0 &&
      (repairedAt === null || cardAt <= repairedAt)
    ) {
      events.push({
        type: "INCIDENT",
        at: cardAt,
        source: "MACHINE",
        kind: "CARD_NO_START",
        subject: weak.id,
        detail: `${MOCK_LABEL} The card reader on ${weak.name} reported a charge with no cycle. No real card was read.`,
      });
    }
  }

  // A reader blip on some machine most days. One blip is noise.
  if (mix(seed, day * 17 + 3) % 3 !== 0) {
    const machine = ordered[mix(seed, day * 13 + 1) % ordered.length];
    if (machine) {
      events.push({
        type: "INCIDENT",
        at: minute(day, 10 * 60 + next() * 8 * 60),
        source: "MACHINE",
        kind: "READER_FLICKER",
        subject: machine.id,
        detail: `${MOCK_LABEL} The card reader on ${machine.name} blipped and recovered. No real reader exists.`,
      });
    }
  }

  // A wash-dry-fold bag with no matching order, about every third day.
  if (mix(seed, day * 23 + 9) % 3 === 0) {
    const bag = 100 + (mix(seed, day * 29 + 11) % 900);
    events.push({
      type: "INCIDENT",
      at: minute(day, 15 * 60 + next() * 3 * 60),
      source: "POS",
      kind: "UNMATCHED_BAG",
      subject: String(bag),
      detail: `${MOCK_LABEL} The wash-dry-fold desk reported bag ${bag} with no order. No real bag exists.`,
    });
  }

  return events.sort((a, b) => a.at - b.at);
}

/** Every scripted event after `from` and up to `to`, oldest first. */
export function eventsBetween(input: {
  seed: number;
  startedAt: number;
  from: number;
  to: number;
  machines: readonly MockMachine[];
  repairedAt?: number | null;
  weakId?: string | null;
}): MockEvent[] {
  if (input.to <= input.from) return [];
  const startDay = Math.floor(input.startedAt / DAY_MS);
  const firstDay = Math.floor(input.from / DAY_MS);
  const lastDay = Math.floor(input.to / DAY_MS);
  // A long gap (server asleep for weeks) replays at most the history window.
  const begin = Math.max(firstDay, lastDay - HISTORY_DAYS - 1);
  const events: MockEvent[] = [];
  for (let day = begin; day <= lastDay; day += 1) {
    for (const event of eventsForDay(
      input.seed,
      day,
      startDay,
      input.machines,
      input.repairedAt ?? null,
      input.weakId ?? null,
    )) {
      if (event.at > input.from && event.at <= input.to) events.push(event);
    }
  }
  return events;
}

/** One line for the Integrations page. */
export function worldLine(state: {
  on: boolean;
  signals: number;
  incidents: number;
  lastAt: string | null;
}) {
  if (!state.on)
    return "Nothing happens at this store until a person clicks. Turning this on plays two weeks of scripted machine history, then keeps going on the clock.";
  const last = state.lastAt ? "" : " No scripted event has been played yet.";
  return `Scripted machine signals on record: ${state.signals}. Scripted reports on record: ${state.incidents}.${last} None of them came from a real device.`;
}
