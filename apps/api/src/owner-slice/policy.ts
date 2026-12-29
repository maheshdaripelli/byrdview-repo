import type {
  Choice,
  EventSource,
  NewProblem,
  OwnerSettings,
  Path,
  ProblemDef,
  Route,
  Wait,
} from "./types.js";
import { StoreError } from "./types.js";
import { openingLine } from "./dialogue.js";

export const SEED_PROBLEMS: readonly ProblemDef[] = [
  {
    code: "WILL_NOT_START",
    source: "MACHINE",
    title: "Machine will not start",
    summary: "A washer or dryer reports that a cycle did not start.",
    customerFacing: true,
    selfAction: "MARK_UNAVAILABLE",
    safety: false,
    wait: "NONE",
    system: true,
  },
  {
    code: "READER_FLICKER",
    source: "MACHINE",
    title: "Reader flicker",
    summary: "The card reader blips and recovers. One blip is noise.",
    customerFacing: false,
    selfAction: null,
    safety: false,
    wait: "SHORT",
    system: true,
  },
  {
    code: "CARD_NO_START",
    source: "MACHINE",
    title: "Card taken, cycle did not start",
    summary: "A card was accepted and the machine did not start.",
    customerFacing: true,
    selfAction: "MARK_UNAVAILABLE",
    safety: false,
    wait: "SHORT",
    system: true,
  },
  {
    code: "UNMATCHED_BAG",
    source: "POS",
    title: "Wash-and-fold bag with no order",
    summary: "A bag was dropped off and no order matches it yet.",
    customerFacing: true,
    selfAction: null,
    safety: false,
    wait: "LONG",
    system: true,
  },
  {
    code: "PERSON_PRESENT",
    source: "CAMERA",
    title: "Person on camera",
    summary: "Someone is visible in the store.",
    customerFacing: false,
    selfAction: null,
    safety: true,
    wait: "WHILE_OPEN",
    system: true,
  },
  {
    code: "BAD_ACTOR",
    source: "CAMERA",
    title: "Person who does not belong",
    summary: "The camera flagged someone who should not be inside.",
    customerFacing: false,
    selfAction: null,
    safety: true,
    wait: "NONE",
    system: true,
  },
  {
    code: "CAMERA_OFFLINE",
    source: "CAMERA",
    title: "Camera offline",
    summary: "A camera stopped reporting.",
    customerFacing: false,
    selfAction: null,
    safety: true,
    wait: "NONE",
    system: true,
  },
  {
    code: "WET_FLOOR",
    source: "CUSTOM",
    title: "Wet floor",
    summary:
      "A customer reported a wet floor. The report is not a verified cleanup.",
    customerFacing: true,
    selfAction: null,
    safety: true,
    wait: "NONE",
    system: true,
  },
  {
    code: "ACCESS_HELP",
    source: "CUSTOM",
    title: "Cannot get in",
    summary: "A customer could not get in. Entry was not restored.",
    customerFacing: true,
    selfAction: null,
    safety: true,
    wait: "NONE",
    system: true,
  },
];

export function defaultPath(code: string): Path {
  if (code === "WILL_NOT_START" || code === "CARD_NO_START") return "SELF";
  if (code === "WET_FLOOR" || code === "ACCESS_HELP") return "OWNER";
  if (code === "READER_FLICKER") return "SET_ASIDE";
  return "OWNER";
}

export function assertChoice(problem: ProblemDef, choice: Choice) {
  if (problem.safety) throw new StoreError("SAFETY_LOCKED");
  if (choice.path === "SELF" && problem.selfAction !== "MARK_UNAVAILABLE")
    throw new StoreError("BAD_SETTINGS");
  if (choice.path === "MANAGER" && !problem.customerFacing)
    throw new StoreError("BAD_SETTINGS");
  if (choice.path !== "SET_ASIDE" && !choice.enabled)
    throw new StoreError("BAD_SETTINGS");
}

export function normalizeProblem(value: unknown): NewProblem {
  if (typeof value !== "object" || value === null)
    throw new StoreError("BAD_SETTINGS");
  const title = clean("title" in value ? value.title : undefined, 3, 80);
  const summary = clean("summary" in value ? value.summary : undefined, 3, 240);
  const source = "source" in value ? value.source : undefined;
  if (
    source !== "MACHINE" &&
    source !== "POS" &&
    source !== "CAMERA" &&
    source !== "CUSTOM"
  )
    throw new StoreError("BAD_SETTINGS");
  if (!("customerFacing" in value) || typeof value.customerFacing !== "boolean")
    throw new StoreError("BAD_SETTINGS");
  if (
    !("markUnavailable" in value) ||
    typeof value.markUnavailable !== "boolean"
  )
    throw new StoreError("BAD_SETTINGS");
  if (value.markUnavailable && source !== "MACHINE")
    throw new StoreError("BAD_SETTINGS");
  return {
    title,
    summary,
    source,
    customerFacing: value.customerFacing,
    selfAction: value.markUnavailable ? "MARK_UNAVAILABLE" : null,
  };
}

function clean(value: unknown, min: number, max: number) {
  if (typeof value !== "string") throw new StoreError("BAD_SETTINGS");
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length < min || text.length > max)
    throw new StoreError("BAD_SETTINGS");
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) <= 31) throw new StoreError("BAD_SETTINGS");
  }
  return text;
}

export type LegacyDecision = Readonly<{
  route: Route;
  title: string;
  reason: string;
  steps: readonly string[];
  action: "MARK_UNAVAILABLE" | "NONE";
}>;

/** Default store behavior. Repeats and timers are handled by the caller. */
export function decideRoute(
  event: { kind: string; subject: string },
  settings: OwnerSettings,
  alreadySetAside: boolean,
  label: string,
): LegacyDecision {
  if (event.kind === "WILL_NOT_START") {
    if (settings.markUnavailableAllowed)
      return {
        route: "SELF",
        title: `${label} will not start`,
        reason:
          "Marked unavailable so the next customer does not use it. This store allows that.",
        steps: [
          "The machine reported it will not start.",
          "Mark it unavailable so the next customer does not use it.",
          "A customer text stays with you until a credit limit is set.",
        ],
        action: "MARK_UNAVAILABLE",
      };
    return {
      route: "OWNER",
      title: `${label} will not start`,
      reason:
        "Marking a machine unavailable is off, so this waits for you. The machine was left as it is.",
      steps: [
        "The machine reported it will not start.",
        "Marking unavailable is off, so the machine stays as it is.",
        "You decide the next step.",
      ],
      action: "NONE",
    };
  }
  if (event.kind === "READER_FLICKER")
    return {
      route: "SET_ASIDE",
      title: `${label} reader flickered`,
      reason: "A reader flicker waits 2 minutes. This one is set aside.",
      steps: [
        "The reader flickered once.",
        "Wait 2 minutes before treating it as a fault.",
        "No one is called yet.",
      ],
      action: "NONE",
    };
  if (event.kind === "CARD_NO_START") {
    if (!alreadySetAside)
      return {
        route: "SET_ASIDE",
        title: `${label} took a card and did not start`,
        reason:
          "A card was used and the cycle did not start. This waits 2 minutes in case the reader flickered.",
        steps: [
          "A card was accepted and the cycle did not start.",
          "Wait 2 minutes. This may be a reader flicker.",
          "The machine stays available for now.",
        ],
        action: "NONE",
      };
    if (settings.markUnavailableAllowed)
      return {
        route: "SELF",
        title: `${label} took a card and did not start`,
        reason:
          "The same card event came back. The machine is marked unavailable.",
        steps: [
          "The same card event came back after the wait.",
          "Mark the machine unavailable so the next customer does not use it.",
          "A refund or text stays with you until a credit limit is set.",
        ],
        action: "MARK_UNAVAILABLE",
      };
    return {
      route: "OWNER",
      title: `${label} took a card and did not start`,
      reason:
        "The same card event came back. Marking unavailable is off, so this waits for you.",
      steps: [
        "The same card event came back after the wait.",
        "Marking unavailable is off, so the machine stays as it is.",
        "You decide the refund and the next step.",
      ],
      action: "NONE",
    };
  }
  if (event.kind === "UNMATCHED_BAG") {
    if (!alreadySetAside)
      return {
        route: "SET_ASIDE",
        title: `${label} has no order`,
        reason: "An unmatched bag waits 10 minutes before it needs you.",
        steps: [
          "A bag arrived with no matching order.",
          "Wait 10 minutes in case the order is still being written.",
          "No one is called yet.",
        ],
        action: "NONE",
      };
    return {
      route: "OWNER",
      title: `${label} still has no order`,
      reason: "The 10 minute wait passed and the bag is still unmatched.",
      steps: [
        "The bag is still unmatched after the wait.",
        "Do not guess the customer.",
        "You decide what happens to the bag.",
      ],
      action: "NONE",
    };
  }
  if (event.kind === "PERSON_PRESENT") {
    if (settings.storeOpen)
      return {
        route: "SET_ASIDE",
        title: label,
        reason: "The store is open. A person inside is expected.",
        steps: [
          "The camera saw a person.",
          "The store is open, so this is expected.",
          "No one is called.",
        ],
        action: "NONE",
      };
    return {
      route: "OWNER",
      title: label,
      reason: "The store is closed and a person is inside. This needs you.",
      steps: [
        "The camera saw a person.",
        "The store is closed.",
        "Shown on this desk only. No call or text was sent.",
      ],
      action: "NONE",
    };
  }
  if (event.kind === "BAD_ACTOR")
    return {
      route: "OWNER",
      title: "Someone who does not belong is inside",
      reason: "The camera marked this person as a threat. This needs you now.",
      steps: [
        "The camera flagged a person who does not belong.",
        "Do not text a customer and do not send staff alone.",
        "Shown on this desk only. No call or text was sent.",
      ],
      action: "NONE",
    };
  return {
    route: "OWNER",
    title: `${label} is offline`,
    reason:
      "A camera is offline. This needs you even when the store looks quiet.",
    steps: [
      "The camera stopped reporting.",
      "The store can no longer see that spot.",
      "Shown on this desk only. No call or text was sent.",
    ],
    action: "NONE",
  };
}

export type Planned = LegacyDecision &
  Readonly<{ opening: string | null; waited: boolean }>;

export function planConfigured(input: {
  event: { kind: string; subject: string };
  problem: ProblemDef;
  choice: Choice;
  settings: OwnerSettings;
  alreadySetAside: boolean;
  label: string;
  alternateMachines: readonly string[];
  cycleCents: number;
}): Planned {
  const { problem, choice, settings, label } = input;
  if (!choice.enabled)
    return {
      route: "SET_ASIDE",
      title: label,
      reason: "This store has not selected this problem for a resolution.",
      steps: [
        "An alert came in.",
        "This store left it off the resolution list.",
        "No one is called.",
      ],
      action: "NONE",
      opening: null,
      waited: false,
    };

  const hold = shouldHold(
    problem.wait,
    settings.storeOpen,
    input.alreadySetAside,
  );
  if (hold)
    return {
      route: "SET_ASIDE",
      title: holdTitle(problem, label),
      reason: holdReason(problem),
      steps: holdSteps(problem),
      action: "NONE",
      opening: null,
      waited: false,
    };

  if (choice.path === "SET_ASIDE")
    return {
      route: "SET_ASIDE",
      title: holdTitle(problem, label),
      reason: "This store keeps this problem set aside.",
      steps: [
        "An alert came in.",
        "This store asked to set this kind of problem aside.",
        "No one is called.",
      ],
      action: "NONE",
      opening: null,
      waited: input.alreadySetAside,
    };

  const waited = input.alreadySetAside && problem.wait !== "NONE";
  if (choice.path === "SELF") {
    if (
      problem.selfAction === "MARK_UNAVAILABLE" &&
      settings.markUnavailableAllowed
    )
      return {
        route: "SELF",
        title: `${label} needs a machine taken out of service`,
        reason: waited
          ? "The wait passed. This store fixes it by marking the machine unavailable."
          : "This store fixes it by marking the machine unavailable.",
        steps: [
          "The alert is one this store selected.",
          "Mark the machine unavailable so the next customer does not use it.",
          "A credit stays inside the limit set for this store.",
        ],
        action: "MARK_UNAVAILABLE",
        opening: null,
        waited,
      };
    return ownerPlan(
      label,
      waited,
      "Marking a machine unavailable is not allowed here, so this comes to you.",
    );
  }

  if (choice.path === "MANAGER" && problem.customerFacing) {
    const action =
      problem.selfAction === "MARK_UNAVAILABLE" &&
      settings.markUnavailableAllowed
        ? "MARK_UNAVAILABLE"
        : "NONE";
    const opening = openingLine({
      code: problem.code,
      title: problem.title,
      summary: problem.summary,
      label,
      subject: input.event.subject,
      action,
      creditLimitCents: settings.creditLimitCents,
      cycleCents: input.cycleCents,
      alternateMachines: input.alternateMachines,
    });
    return {
      route: "MANAGER",
      title: `${label} is with the virtual manager`,
      reason: opening,
      steps: [
        "The alert is one this store selected for a customer conversation.",
        "The virtual manager talks with the customer inside what this store allowed.",
        "Money above the store limit, or an unclear reply, comes to you.",
      ],
      action,
      opening,
      waited,
    };
  }

  return ownerPlan(
    label,
    waited,
    waited
      ? "The wait passed. This store asked for you on this problem."
      : "This store asked for you on this problem.",
  );
}

function ownerPlan(label: string, waited: boolean, reason: string): Planned {
  return {
    route: "OWNER",
    title: label,
    reason,
    steps: [
      "The alert is one this store selected.",
      "It is not on a self-fix or a customer conversation.",
      "You decide the next step.",
    ],
    action: "NONE",
    opening: null,
    waited,
  };
}

function shouldHold(wait: Wait, storeOpen: boolean, alreadySetAside: boolean) {
  if (wait === "WHILE_OPEN") return storeOpen;
  if (wait === "NONE") return false;
  return !alreadySetAside;
}

function holdTitle(problem: ProblemDef, label: string) {
  if (problem.code === "READER_FLICKER") return `${label} reader flickered`;
  if (problem.code === "CARD_NO_START")
    return `${label} took a card and did not start`;
  if (problem.code === "UNMATCHED_BAG") return `${label} has no order`;
  if (problem.code === "PERSON_PRESENT") return label;
  return label;
}

function holdReason(problem: ProblemDef) {
  if (problem.wait === "SHORT")
    return "This waits 2 minutes. The clock releases it then. A second alert also means the wait passed.";
  if (problem.wait === "LONG")
    return "This waits 10 minutes. The clock releases it then. A second alert also means the wait passed.";
  if (problem.wait === "WHILE_OPEN")
    return "The store is open. A person inside is expected.";
  return "This is set aside.";
}

function holdSteps(problem: ProblemDef): readonly string[] {
  if (problem.wait === "SHORT")
    return [
      "The first alert is noise until the wait passes.",
      "The clock releases it after 2 minutes. Sending it again also means the wait passed.",
      "No one is called yet.",
    ];
  if (problem.wait === "LONG")
    return [
      "The first alert may still be missing its match.",
      "The clock releases it after 10 minutes. Sending it again also means the wait passed.",
      "No one is called yet.",
    ];
  return [
    "The camera saw a person.",
    "The store is open, so this is expected.",
    "No one is called.",
  ];
}

export function waitMillis(wait: Wait) {
  if (wait === "SHORT") return 2 * 60 * 1000;
  if (wait === "LONG") return 10 * 60 * 1000;
  return null;
}

export function localMinute(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);
  return (hour === 24 ? 0 : hour) * 60 + minute;
}

export function doorsOpenAt(
  minute: number,
  openMinute: number,
  closeMinute: number,
) {
  if (openMinute < closeMinute)
    return minute >= openMinute && minute < closeMinute;
  return minute >= openMinute || minute < closeMinute;
}

export function cycleCents(kind: "WASHER" | "DRYER" | null) {
  if (kind === "WASHER") return 400;
  if (kind === "DRYER") return 250;
  return 0;
}

export function money(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

export function sourceOf(value: string): EventSource {
  if (
    value === "MACHINE" ||
    value === "POS" ||
    value === "CAMERA" ||
    value === "CUSTOM"
  )
    return value;
  throw new StoreError("UNKNOWN_EVENT");
}
