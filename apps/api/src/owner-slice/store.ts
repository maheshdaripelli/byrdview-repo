import { randomBytes, randomUUID } from "node:crypto";
import { customerTurn } from "./dialogue.js";
import {
  cycleCents,
  decideRoute,
  defaultPath,
  doorsOpenAt,
  localMinute,
  planConfigured,
  SEED_PROBLEMS,
  assertChoice,
  normalizeProblem,
  waitMillis,
} from "./policy.js";
import {
  StoreError,
  type AcceptResult,
  type Choice,
  type EventSource,
  type IncomingEvent,
  type Machine,
  type MachineKind,
  type OwnerSettings,
  type ProblemDef,
  type ProblemView,
  type SetAside,
  type Situation,
  type StoreSnapshot,
  type TalkView,
} from "./types.js";

export {
  StoreError,
  type AcceptResult,
  type IncomingEvent,
  type Machine,
  type OwnerSettings,
  type ProblemView,
  type SetAside,
  type Situation,
  type StoreSnapshot,
  type TalkView,
};

const SEED: readonly Omit<Machine, "status">[] = [
  { id: "washer-1", name: "Washer 1", kind: "WASHER" },
  { id: "washer-2", name: "Washer 2", kind: "WASHER" },
  { id: "washer-3", name: "Washer 3", kind: "WASHER" },
  { id: "dryer-1", name: "Dryer 1", kind: "DRYER" },
  { id: "dryer-2", name: "Dryer 2", kind: "DRYER" },
];

const SYSTEM: Readonly<Record<string, readonly string[]>> = {
  MACHINE: ["WILL_NOT_START", "READER_FLICKER", "CARD_NO_START"],
  POS: ["UNMATCHED_BAG"],
  CAMERA: ["PERSON_PRESENT", "BAD_ACTOR", "CAMERA_OFFLINE"],
};

const DEFAULT_SETTINGS: OwnerSettings = {
  storeOpen: true,
  markUnavailableAllowed: true,
  creditLimitCents: null,
  hoursEnabled: false,
  openMinute: 6 * 60,
  closeMinute: 22 * 60,
  timezone: "America/Chicago",
  quietStartMinute: null,
  quietEndMinute: null,
  openedForBusiness: false,
};

type StoredProblem = ProblemDef &
  Readonly<{ id: string; addedBy: string | null }>;

type Selection = {
  enabled: boolean;
  path: Choice["path"];
  customized: boolean;
};

type Convo = {
  situationId: string;
  token: string;
  state: "AWAITING" | "CLARIFY" | "RESOLVED" | "ESCALATED" | "CLOSED";
  messages: { speaker: "MANAGER" | "CUSTOMER"; body: string; at: string }[];
};

type Location = {
  id: string;
  name: string;
  city: string;
  settings: OwnerSettings;
  machines: Map<string, Machine>;
  situations: Situation[];
  notices: SetAside[];
  selections: Map<string, Selection>;
  conversations: Map<string, Convo>;
};

export type Store = Readonly<{
  snapshot: () => StoreSnapshot;
  acceptEvent: (event: IncomingEvent) => AcceptResult;
  reportFault: (machineId: string) => {
    situation: Situation;
    created: boolean;
  };
  updateSettings: (next: Partial<OwnerSettings>) => OwnerSettings;
  closeSituation: (situationId: string) => Situation;
  problems: () => readonly ProblemView[];
  setProblem: (code: string, choice: Choice) => readonly ProblemView[];
  addProblem: (input: unknown) => { created: boolean; code: string };
  reply: (situationId: string, text: string) => TalkView;
  readTalk: (token: string) => TalkView;
  restoreMachine: (machineId: string) => Machine;
  releaseDue: () => number;
}>;

export function parseEvent(value: unknown): IncomingEvent {
  if (typeof value !== "object" || value === null)
    throw new StoreError("UNKNOWN_EVENT");
  const source = "source" in value ? value.source : undefined;
  const kind = "kind" in value ? value.kind : undefined;
  const subject = "subject" in value ? value.subject : undefined;
  if (source !== "MACHINE" && source !== "POS" && source !== "CAMERA")
    throw new StoreError("UNKNOWN_EVENT");
  const allowed = SYSTEM[source];
  if (typeof kind !== "string" || !allowed?.includes(kind))
    throw new StoreError("UNKNOWN_EVENT");
  if (typeof subject !== "string" || subject.trim().length === 0)
    throw new StoreError("UNKNOWN_EVENT");
  return { source, kind, subject: subject.trim() };
}

export function parseSettings(value: unknown): Partial<OwnerSettings> {
  if (typeof value !== "object" || value === null)
    throw new StoreError("BAD_SETTINGS");
  const next: {
    storeOpen?: boolean;
    markUnavailableAllowed?: boolean;
    creditLimitCents?: number | null;
    hoursEnabled?: boolean;
    openMinute?: number | null;
    closeMinute?: number | null;
    timezone?: string;
    quietStartMinute?: number | null;
    quietEndMinute?: number | null;
  } = {};
  if ("storeOpen" in value) {
    if (typeof value.storeOpen !== "boolean")
      throw new StoreError("BAD_SETTINGS");
    next.storeOpen = value.storeOpen;
  }
  if ("markUnavailableAllowed" in value) {
    if (typeof value.markUnavailableAllowed !== "boolean")
      throw new StoreError("BAD_SETTINGS");
    next.markUnavailableAllowed = value.markUnavailableAllowed;
  }
  if ("creditLimitCents" in value) {
    const cents = value.creditLimitCents;
    if (
      cents !== null &&
      (typeof cents !== "number" || !Number.isInteger(cents))
    )
      throw new StoreError("BAD_SETTINGS");
    if (typeof cents === "number" && (cents < 0 || cents > 1000))
      throw new StoreError("BAD_SETTINGS");
    next.creditLimitCents = cents;
  }
  if ("hoursEnabled" in value) {
    if (typeof value.hoursEnabled !== "boolean")
      throw new StoreError("BAD_SETTINGS");
    next.hoursEnabled = value.hoursEnabled;
  }
  if ("openMinute" in value) next.openMinute = minuteOf(value.openMinute);
  if ("closeMinute" in value) next.closeMinute = minuteOf(value.closeMinute);
  if ("timezone" in value) next.timezone = timeZoneOf(value.timezone);
  if ("quietStartMinute" in value)
    next.quietStartMinute = minuteOf(value.quietStartMinute);
  if ("quietEndMinute" in value)
    next.quietEndMinute = minuteOf(value.quietEndMinute);
  if (
    next.storeOpen === undefined &&
    next.markUnavailableAllowed === undefined &&
    next.creditLimitCents === undefined &&
    next.hoursEnabled === undefined &&
    next.openMinute === undefined &&
    next.closeMinute === undefined &&
    next.timezone === undefined &&
    next.quietStartMinute === undefined &&
    next.quietEndMinute === undefined
  )
    throw new StoreError("BAD_SETTINGS");
  if (
    next.openMinute !== undefined &&
    next.closeMinute !== undefined &&
    next.openMinute !== null &&
    next.closeMinute !== null &&
    next.openMinute === next.closeMinute
  )
    throw new StoreError("BAD_SETTINGS");
  return next;
}

function seedProblems(): StoredProblem[] {
  return SEED_PROBLEMS.map((problem) => ({
    ...problem,
    id: problem.code,
    addedBy: null,
  }));
}

function blankLocation(id: string, name: string, city: string): Location {
  return {
    id,
    name,
    city,
    settings: { ...DEFAULT_SETTINGS },
    machines: new Map(
      SEED.map((machine) => [machine.id, { ...machine, status: "AVAILABLE" }]),
    ),
    situations: [],
    notices: [],
    selections: new Map(
      SEED_PROBLEMS.map((problem) => [
        problem.code,
        {
          enabled: true,
          path: defaultPath(problem.code),
          customized: false,
        },
      ]),
    ),
    conversations: new Map(),
  };
}

export function createNetwork(now: () => Date = () => new Date()) {
  const problems = seedProblems();
  const locations = new Map<string, Location>([
    ["round-rock", blankLocation("round-rock", "Round Rock", "Round Rock")],
    ["cedar-park", blankLocation("cedar-park", "Cedar Park", "Cedar Park")],
  ]);

  const view = (location: Location): ProblemView[] =>
    problems.map((problem) => {
      const selection = location.selections.get(problem.code);
      return {
        code: problem.code,
        source: problem.source,
        title: problem.title,
        summary: problem.summary,
        customerFacing: problem.customerFacing,
        selfAction: problem.selfAction,
        safety: problem.safety,
        wait: problem.wait,
        system: problem.system,
        addedBy: problem.addedBy
          ? (locations.get(problem.addedBy)?.name ?? null)
          : null,
        enabled: selection?.enabled ?? false,
        path: selection?.path ?? "OWNER",
        locked: problem.safety,
      };
    });

  const bind = (location: Location): Store => {
    let releasing = false;
    let releaseDue = () => 0;
    const snapshot = (): StoreSnapshot => {
      releaseDue();
      return {
        company: "FreeByrd",
        store: { id: location.id, name: location.name, city: location.city },
        settings: { ...location.settings },
        machines: [...location.machines.values()],
        situations: [...location.situations].sort((a, b) => {
          if (a.status !== b.status) return a.status === "OPEN" ? -1 : 1;
          return b.openedAt.localeCompare(a.openedAt);
        }),
        setAside: [...location.notices].sort((a, b) =>
          b.at.localeCompare(a.at),
        ),
      };
    };

    const labelFor = (event: IncomingEvent) => {
      if (event.source === "MACHINE") {
        const machine = location.machines.get(event.subject);
        if (!machine) throw new StoreError("UNKNOWN_MACHINE");
        return machine.name;
      }
      if (event.kind === "UNMATCHED_BAG") return `Bag ${event.subject}`;
      if (event.kind === "PERSON_PRESENT") return "A person on camera";
      if (event.kind === "BAD_ACTOR") return "Someone who does not belong";
      if (event.kind === "CAMERA_OFFLINE") return "A camera";
      const problem = problems.find((item) => item.code === event.kind);
      if (problem?.source === "MACHINE") {
        const machine = location.machines.get(event.subject);
        if (!machine) throw new StoreError("UNKNOWN_MACHINE");
        return machine.name;
      }
      if (problem?.source === "POS") return `Bag ${event.subject}`;
      return event.subject;
    };

    const openSituation = (
      event: IncomingEvent,
      key: string,
      decision: {
        route: "SELF" | "MANAGER" | "OWNER";
        title: string;
        reason: string;
        steps: readonly string[];
        action: "MARK_UNAVAILABLE" | "NONE";
        opening: string | null;
      },
    ): Situation => {
      const machine =
        event.source === "MACHINE" ||
        problems.find((item) => item.code === event.kind)?.source === "MACHINE"
          ? location.machines.get(event.subject)
          : undefined;
      if (decision.action === "MARK_UNAVAILABLE" && machine)
        location.machines.set(machine.id, {
          ...machine,
          status: "UNAVAILABLE",
        });
      const situation: Situation = {
        id: randomUUID(),
        key,
        source: event.source,
        kind: event.kind,
        subject: event.subject,
        title: decision.title,
        reason: decision.reason,
        steps: decision.steps,
        route: decision.route,
        status: "OPEN",
        machineId: machine?.id ?? null,
        machineName: machine?.name ?? null,
        fault: event.kind,
        action: decision.action,
        openedAt: now().toISOString(),
        closedAt: null,
        customerPath: null,
        customerName: null,
        customerPhoneLast4: null,
        resolutionNote: null,
      };
      if (decision.route === "MANAGER" && decision.opening) {
        const token = randomBytes(16).toString("hex");
        const withPath: Situation = {
          ...situation,
          customerPath: `/talk/${token}`,
        };
        location.situations.push(withPath);
        location.conversations.set(withPath.id, {
          situationId: withPath.id,
          token,
          state: "AWAITING",
          messages: [
            {
              speaker: "MANAGER",
              body: decision.opening,
              at: withPath.openedAt,
            },
          ],
        });
        return withPath;
      }
      location.situations.push(situation);
      return situation;
    };

    const acceptEvent = (event: IncomingEvent): AcceptResult => {
      if (!releasing) releaseDue();
      const problem = problems.find((item) => item.code === event.kind);
      if (!problem) throw new StoreError("UNKNOWN_EVENT");
      if (problem.source !== event.source)
        throw new StoreError("UNKNOWN_EVENT");
      if (
        typeof event.subject !== "string" ||
        event.subject.trim().length === 0
      )
        throw new StoreError("UNKNOWN_EVENT");
      const parsed: IncomingEvent = {
        source: event.source,
        kind: event.kind,
        subject: event.subject.trim(),
      };
      const key = `${parsed.source}:${parsed.kind}:${parsed.subject}`;
      const open = location.situations.find(
        (situation) => situation.status === "OPEN" && situation.key === key,
      );
      if (open)
        return {
          created: false,
          route: open.route,
          situation: open,
          notice: null,
        };

      const label = labelFor(parsed);
      const noticeIndex = location.notices.findIndex(
        (notice) => notice.key === key,
      );
      const selection = location.selections.get(problem.code);
      const legacy = problem.system && !selection?.customized;
      const decision = legacy
        ? {
            ...decideRoute(
              parsed,
              location.settings,
              noticeIndex !== -1,
              label,
            ),
            opening: null,
          }
        : planConfigured({
            event: parsed,
            problem,
            choice: selection ?? { enabled: false, path: "SET_ASIDE" },
            settings: location.settings,
            alreadySetAside: noticeIndex !== -1,
            label,
            alternateMachines: alternates(location, parsed.subject),
            cycleCents: cycleCents(machineKind(location, parsed)),
          });

      if (decision.route === "SET_ASIDE") {
        const existing =
          noticeIndex === -1 ? undefined : location.notices[noticeIndex];
        if (existing) {
          if (
            existing.promoteAt &&
            new Date(existing.promoteAt).getTime() <= now().getTime()
          ) {
            const cleared: SetAside = { ...existing, promoteAt: null };
            location.notices[noticeIndex] = cleared;
            return {
              created: false,
              route: "SET_ASIDE",
              situation: null,
              notice: cleared,
            };
          }
          return {
            created: false,
            route: "SET_ASIDE",
            situation: null,
            notice: existing,
          };
        }
        const millis = waitMillis(problem.wait);
        const notice: SetAside = {
          id: randomUUID(),
          key,
          source: parsed.source,
          kind: parsed.kind,
          subject: parsed.subject,
          title: decision.title,
          reason: decision.reason,
          steps: decision.steps,
          route: "SET_ASIDE",
          at: now().toISOString(),
          promoteAt:
            millis == null
              ? null
              : new Date(now().getTime() + millis).toISOString(),
        };
        location.notices.push(notice);
        return { created: true, route: "SET_ASIDE", situation: null, notice };
      }

      if (noticeIndex !== -1) location.notices.splice(noticeIndex, 1);
      const situation = openSituation(parsed, key, {
        route: decision.route,
        title: decision.title,
        reason: decision.reason,
        steps: decision.steps,
        action: decision.action,
        opening: decision.opening,
      });
      return { created: true, route: decision.route, situation, notice: null };
    };

    releaseDue = () => {
      if (releasing) return 0;
      releasing = true;
      try {
        const settings = location.settings;
        if (
          settings.hoursEnabled &&
          settings.openMinute != null &&
          settings.closeMinute != null
        ) {
          const open = doorsOpenAt(
            localMinute(now(), settings.timezone),
            settings.openMinute,
            settings.closeMinute,
          );
          if (open !== settings.storeOpen)
            location.settings = { ...settings, storeOpen: open };
        }
        const due = location.notices.filter((notice) => {
          if (
            notice.promoteAt &&
            new Date(notice.promoteAt).getTime() <= now().getTime()
          )
            return true;
          return (
            notice.kind === "PERSON_PRESENT" && !location.settings.storeOpen
          );
        });
        let promoted = 0;
        for (const notice of [...due]) {
          const result = acceptEvent({
            source: notice.source,
            kind: notice.kind,
            subject: notice.subject,
          });
          if (result.created && result.route !== "SET_ASIDE") promoted += 1;
        }
        return promoted;
      } finally {
        releasing = false;
      }
    };

    const reportFault = (machineId: string) => {
      const result = acceptEvent({
        source: "MACHINE",
        kind: "WILL_NOT_START",
        subject: machineId,
      });
      if (!result.situation) throw new StoreError("UNKNOWN_EVENT");
      return { situation: result.situation, created: result.created };
    };

    const updateSettings = (next: Partial<OwnerSettings>) => {
      const merged = { ...location.settings, ...next };
      if (
        merged.hoursEnabled &&
        (merged.openMinute == null ||
          merged.closeMinute == null ||
          merged.openMinute === merged.closeMinute)
      )
        throw new StoreError("BAD_SETTINGS");
      location.settings = merged;
      return { ...location.settings };
    };

    const closeSituation = (situationId: string) => {
      const index = location.situations.findIndex(
        (situation) => situation.id === situationId,
      );
      const current = index === -1 ? undefined : location.situations[index];
      if (!current) throw new StoreError("UNKNOWN_SITUATION");
      if (current.status === "CLOSED") return current;
      const closed: Situation = {
        ...current,
        status: "CLOSED",
        closedAt: now().toISOString(),
      };
      location.situations[index] = closed;
      if (current.action === "MARK_UNAVAILABLE" && current.machineId) {
        const machine = location.machines.get(current.machineId);
        if (machine)
          location.machines.set(machine.id, {
            ...machine,
            status: "AVAILABLE",
          });
      }
      const convo = location.conversations.get(current.id);
      if (convo && convo.state !== "RESOLVED" && convo.state !== "ESCALATED") {
        convo.state = "CLOSED";
        convo.messages.push({
          speaker: "MANAGER",
          body: "The owner closed this.",
          at: closed.closedAt ?? now().toISOString(),
        });
      }
      return closed;
    };

    const setProblem = (code: string, choice: Choice) => {
      const problem = problems.find((item) => item.code === code);
      if (!problem) throw new StoreError("UNKNOWN_EVENT");
      assertChoice(problem, choice);
      location.selections.set(code, { ...choice, customized: true });
      return view(location);
    };

    const addProblem = (input: unknown) => {
      const next = normalizeProblem(input);
      const existing = problems.find(
        (item) => item.title.toLowerCase() === next.title.toLowerCase(),
      );
      if (existing) {
        if (!existing.safety)
          location.selections.set(existing.code, {
            enabled: true,
            path: pathFor(existing.customerFacing, existing.selfAction),
            customized: true,
          });
        return { created: false, code: existing.code };
      }
      if (problems.length >= 80) throw new StoreError("BAD_SETTINGS");
      const code = `c${randomBytes(4).toString("hex")}`;
      problems.push({
        id: code,
        code,
        source: next.source,
        title: next.title,
        summary: next.summary,
        customerFacing: next.customerFacing,
        selfAction: next.selfAction,
        safety: false,
        wait: "NONE",
        system: false,
        addedBy: location.id,
      });
      const path = pathFor(next.customerFacing, next.selfAction);
      for (const [id, other] of locations) {
        other.selections.set(code, {
          enabled: id === location.id,
          path,
          customized: true,
        });
      }
      return { created: true, code };
    };

    const talkFor = (convo: Convo): TalkView => {
      const situation = location.situations.find(
        (item) => item.id === convo.situationId,
      );
      return {
        title: situation?.title ?? "Conversation",
        state: convo.state,
        messages: convo.messages.map((message) => ({ ...message })),
        closed:
          convo.state === "RESOLVED" ||
          convo.state === "ESCALATED" ||
          convo.state === "CLOSED",
      };
    };

    const reply = (situationId: string, text: string) => {
      const situation = location.situations.find(
        (item) => item.id === situationId,
      );
      const convo = location.conversations.get(situationId);
      if (!situation || !convo) throw new StoreError("UNKNOWN_SITUATION");
      if (convo.state !== "AWAITING" && convo.state !== "CLARIFY")
        throw new StoreError("BAD_REPLY");
      let turn;
      try {
        turn = customerTurn({
          code: situation.kind,
          text,
          state: convo.state,
          creditLimitCents: location.settings.creditLimitCents,
          cycleCents: cycleCents(kindOf(situation.machineId, location)),
          action: situation.action,
          label: situation.machineName ?? situation.title,
        });
      } catch {
        throw new StoreError("BAD_REPLY");
      }
      const at = now().toISOString();
      convo.messages.push({ speaker: "CUSTOMER", body: text.trim(), at });
      for (const line of turn.lines)
        convo.messages.push({ speaker: "MANAGER", body: line, at });
      convo.state =
        turn.state === "AWAITING" || turn.state === "CLARIFY"
          ? turn.state
          : turn.state === "RESOLVED"
            ? "RESOLVED"
            : turn.state === "ESCALATED"
              ? "ESCALATED"
              : "CLOSED";
      const index = location.situations.findIndex(
        (item) => item.id === situationId,
      );
      if (turn.state === "ESCALATED") {
        location.situations[index] = {
          ...situation,
          route: "OWNER",
          reason: turn.lines[0] ?? situation.reason,
          steps: [
            "The virtual manager was talking with the customer.",
            "The conversation left what this store allows.",
            "You have the transcript and the decision.",
          ],
        };
      }
      return talkFor(convo);
    };

    const readTalk = (token: string) => {
      const convo = [...location.conversations.values()].find(
        (item) => item.token === token,
      );
      if (!convo) throw new StoreError("UNKNOWN_SITUATION");
      return talkFor(convo);
    };

    const restoreMachine = (machineId: string) => {
      const machine = location.machines.get(machineId);
      if (!machine) throw new StoreError("UNKNOWN_MACHINE");
      location.machines.set(machineId, { ...machine, status: "AVAILABLE" });
      const at = now().toISOString();
      location.situations = location.situations.map((situation) =>
        situation.status === "OPEN" &&
        situation.machineId === machineId &&
        situation.action === "MARK_UNAVAILABLE"
          ? { ...situation, status: "CLOSED", closedAt: at }
          : situation,
      );
      return location.machines.get(machineId)!;
    };

    return {
      snapshot,
      acceptEvent,
      reportFault,
      updateSettings,
      closeSituation,
      problems: () => view(location),
      setProblem,
      addProblem,
      reply,
      readTalk,
      restoreMachine,
      releaseDue,
    };
  };

  return {
    location(id: string) {
      const location = locations.get(id);
      if (!location) throw new StoreError("UNKNOWN_SITUATION");
      return bind(location);
    },
  };
}

function minuteOf(value: unknown) {
  if (value === null) return null;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > 1439
  )
    throw new StoreError("BAD_SETTINGS");
  return value;
}

function timeZoneOf(value: unknown) {
  if (typeof value !== "string" || value.length < 3 || value.length > 64)
    throw new StoreError("BAD_SETTINGS");
  try {
    Intl.DateTimeFormat("en-US", { timeZone: value });
  } catch {
    throw new StoreError("BAD_SETTINGS");
  }
  return value;
}

function textField(value: object, key: string, min: number, max: number) {
  const raw =
    key in value ? (value as Record<string, unknown>)[key] : undefined;
  if (typeof raw !== "string") throw new StoreError("BAD_SETTINGS");
  const text = raw.trim();
  if (text.length < min || text.length > max)
    throw new StoreError("BAD_SETTINGS");
  return text;
}

export type StoreDraft = Readonly<{
  name: string;
  slug: string;
  city: string;
  code: string;
  openMinute: number;
  closeMinute: number;
  timezone: string;
}>;

export function parseStoreDraft(value: unknown): StoreDraft {
  if (typeof value !== "object" || value === null)
    throw new StoreError("BAD_SETTINGS");
  const name = textField(value, "name", 2, 80);
  const city = textField(value, "city", 2, 80);
  const slug = textField(value, "slug", 2, 40);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))
    throw new StoreError("BAD_SETTINGS");
  const code = textField(value, "code", 8, 64);
  const openMinute = minuteOf(
    "openMinute" in value ? value.openMinute : undefined,
  );
  const closeMinute = minuteOf(
    "closeMinute" in value ? value.closeMinute : undefined,
  );
  if (openMinute == null || closeMinute == null || openMinute === closeMinute)
    throw new StoreError("BAD_SETTINGS");
  const timezone = timeZoneOf(
    "timezone" in value && value.timezone !== undefined
      ? value.timezone
      : "America/Chicago",
  );
  return { name, slug, city, code, openMinute, closeMinute, timezone };
}

function pathFor(
  customerFacing: boolean,
  selfAction: "MARK_UNAVAILABLE" | null,
): Choice["path"] {
  if (customerFacing) return "MANAGER";
  if (selfAction) return "SELF";
  return "OWNER";
}

function machineKind(
  location: Location,
  event: IncomingEvent,
): MachineKind | null {
  if (event.source !== "MACHINE") return null;
  return location.machines.get(event.subject)?.kind ?? null;
}

function kindOf(
  machineId: string | null,
  location: Location,
): MachineKind | null {
  if (!machineId) return null;
  return location.machines.get(machineId)?.kind ?? null;
}

function alternates(location: Location, subject: string) {
  return [...location.machines.values()]
    .filter(
      (machine) => machine.id !== subject && machine.status === "AVAILABLE",
    )
    .map((machine) => machine.name);
}

export function createStore(now: () => Date = () => new Date()): Store {
  return createNetwork(now).location("round-rock");
}

export function parseLoose(
  value: unknown,
  known: (source: EventSource, kind: string) => boolean,
): IncomingEvent {
  if (typeof value !== "object" || value === null)
    throw new StoreError("UNKNOWN_EVENT");
  const source = "source" in value ? value.source : undefined;
  const kind = "kind" in value ? value.kind : undefined;
  const subject = "subject" in value ? value.subject : undefined;
  if (
    source !== "MACHINE" &&
    source !== "POS" &&
    source !== "CAMERA" &&
    source !== "CUSTOM"
  )
    throw new StoreError("UNKNOWN_EVENT");
  if (typeof kind !== "string" || typeof subject !== "string")
    throw new StoreError("UNKNOWN_EVENT");
  if (!known(source, kind)) return parseEvent(value);
  if (subject.trim().length === 0 || subject.trim().length > 80)
    throw new StoreError("UNKNOWN_EVENT");
  return { source, kind, subject: subject.trim() };
}
