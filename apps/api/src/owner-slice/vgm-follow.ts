/**
 * What the Virtual GM does after a proposal: judge the evidence on a finished
 * assignment, write the daily brief, and answer a question from Customer
 * Service. Pure: the same facts always give the same words. Nothing here
 * sends a text, moves a lock, sends money or verifies a repair.
 */

export type EvidenceSignal = Readonly<{
  kind: "UP" | "DOWN" | "FAULT";
  source: string;
  at: number;
}>;

export type EvidenceState = "WAITING" | "PASSED" | "FAILED";

/** Completed cycles needed after the work was marked done. */
export const CLEAN_CYCLES_NEEDED = 2;

/**
 * Evidence after an assignee says the work is done. A fault after that time
 * fails the check. An owner marking the machine available is not evidence.
 */
export function judgeEvidence(input: {
  doneAt: number;
  signals: readonly EvidenceSignal[];
}): { state: EvidenceState; clean: number; simulated: boolean; note: string } {
  const after = input.signals.filter((signal) => signal.at > input.doneAt);
  const bad = after.filter((signal) => signal.kind !== "UP");
  const clean = after.filter(
    (signal) =>
      signal.kind === "UP" &&
      (signal.source === "SIMULATED" || signal.source === "MACHINE_HOOK"),
  );
  const simulated = clean.some((signal) => signal.source === "SIMULATED");
  if (bad.length > 0) {
    return {
      state: "FAILED",
      clean: clean.length,
      simulated,
      note: "A fault was reported after the work was marked done. The work is open again. Nothing is verified.",
    };
  }
  if (clean.length >= CLEAN_CYCLES_NEEDED) {
    return {
      state: "PASSED",
      clean: clean.length,
      simulated,
      note: `Evidence on record: ${clean.length} completed cycles after the work was marked done, and no fault. ${
        simulated
          ? "The evidence is simulated. No real machine was checked."
          : "The evidence is a machine signal. No technician confirmed it."
      }`,
    };
  }
  return {
    state: "WAITING",
    clean: clean.length,
    simulated,
    note: `Not enough evidence yet: ${clean.length} of ${CLEAN_CYCLES_NEEDED} completed cycles after the work was marked done. No new report is not proof.`,
  };
}

export type BriefFacts = Readonly<{
  day: string;
  proposals: readonly string[];
  urgent: readonly { title: string; priority: string }[];
  unaccepted: readonly { title: string; assignedTo: string }[];
  couldNotFix: readonly string[];
  evidenceFailed: readonly string[];
  readyToClose: readonly string[];
  actedFor: readonly string[];
  assignedByGm: readonly { title: string; assignedTo: string }[];
  closedByGm: readonly string[];
  answered: number;
  newReports: number;
  setAside: number;
  unavailable: readonly string[];
  watching: readonly string[];
  accepted: readonly { title: string; by: string }[];
  evidenceWaiting: readonly string[];
  machines: number;
  quiet: number;
  stale: readonly string[];
  simulated: boolean;
  notSent: number;
}>;

export type Brief = Readonly<{
  day: string;
  needsYou: readonly string[];
  handled: readonly string[];
  shouldKnow: readonly string[];
  watching: readonly string[];
  normal: readonly string[];
  footer: string;
}>;

function few(list: readonly string[], max = 6) {
  if (list.length <= max) return [...list];
  return [...list.slice(0, max), `And ${list.length - max} more on Open work.`];
}

/** The daily brief, in the five buckets the owner reads in order. */
export function composeBrief(facts: BriefFacts): Brief {
  const needsYou = few([
    ...facts.urgent.map((item) =>
      item.priority
        ? `${item.priority}: ${item.title}. It is still open.`
        : `Waiting on you: ${item.title}. It is still open.`,
    ),
    ...facts.proposals.map(
      (title) => `Proposal waiting for your decision: ${title}.`,
    ),
    ...facts.unaccepted.map(
      (item) =>
        `Nobody accepted: ${item.title}. It was assigned to ${item.assignedTo}. Nobody was sent.`,
    ),
    ...facts.couldNotFix.map(
      (title) => `The assignee could not fix it: ${title}.`,
    ),
    ...facts.evidenceFailed.map(
      (title) => `It failed again after the work was marked done: ${title}.`,
    ),
    ...facts.readyToClose.map(
      (title) =>
        `The evidence check passed: ${title}. Closing it is your decision.`,
    ),
  ]);
  const handled = few([
    ...facts.actedFor.map(
      (title) =>
        `Acted under your permission: ${title}. Nobody was sent and nothing is verified.`,
    ),
    ...facts.assignedByGm.map(
      (item) => `Assigned to ${item.assignedTo}: ${item.title}.`,
    ),
    ...facts.closedByGm.map(
      (title) => `Closed on the evidence on record: ${title}.`,
    ),
    ...(facts.answered > 0
      ? [
          `Answered Customer Service ${facts.answered} ${facts.answered === 1 ? "time" : "times"} from the record. No refund was posted.`,
        ]
      : []),
  ]);
  const shouldKnow = few([
    ...(facts.newReports > 0
      ? [`New reports since yesterday: ${facts.newReports}.`]
      : []),
    ...(facts.setAside > 0
      ? [`Set aside as noise, still on record: ${facts.setAside}.`]
      : []),
    ...(facts.unavailable.length > 0
      ? [`Marked unavailable to customers: ${facts.unavailable.join(", ")}.`]
      : []),
    ...(facts.stale.length > 0
      ? [
          `No signal in the last day: ${facts.stale.join(", ")}. That is not healthy and not broken.`,
        ]
      : []),
    ...(facts.notSent > 0
      ? [
          `Texts and emails written but not sent: ${facts.notSent}. No provider is connected.`,
        ]
      : []),
  ]);
  const watching = few([
    ...facts.watching.map((title) => `Watching: ${title}.`),
    ...facts.accepted.map(
      (item) =>
        `Accepted by ${item.by}, not done yet: ${item.title}. Accepting is not a repair.`,
    ),
    ...facts.evidenceWaiting.map(
      (title) => `Marked done, waiting for evidence: ${title}.`,
    ),
  ]);
  const normal =
    facts.machines === 0
      ? ["No machine is on record for this store."]
      : [
          `Machines with a completed cycle in the last day and no open report: ${facts.quiet} of ${facts.machines}.${
            facts.simulated
              ? " The signals are simulated."
              : " The signals are a mock or a hand entry."
          } That is not a verified healthy machine.`,
        ];
  return {
    day: facts.day,
    needsYou,
    handled,
    shouldKnow,
    watching,
    normal,
    footer:
      "Camera, cards, machines, phone, text and payments are mocks. A short brief is not a calm store. This brief was not sent as a text.",
  };
}

/** One line for the simulated outbox. */
export function briefLine(brief: Brief) {
  return `Daily brief for ${brief.day}. Needs you: ${brief.needsYou.length}. Handled: ${brief.handled.length}. Watching: ${brief.watching.length}. Open the Now page to read it. This text was not sent.`;
}

export type QuestionFacts = Readonly<{
  kind: string;
  machineName: string | null;
  machineFaults7d: number;
  machineSimulated: boolean;
  customerReports30d: number;
  customerRefundRequests30d: number;
  refundRequestedHere: boolean;
  ceilingCents: number | null;
  work: null | {
    assignedTo: string;
    accepted: boolean;
    done: boolean;
    evidence: "NONE" | EvidenceState;
  };
}>;

export type QuestionAnswer = Readonly<{
  recommend: "REFUND_REQUEST" | "ASSIGN_WORK" | "OWNER" | "WAIT";
  answer: string;
}>;

function dollars(cents: number) {
  return `$${(cents / 100).toFixed(2).replace(/\.00$/, "")}`;
}

/** The Virtual GM's answer to Customer Service, from what is on record. */
export function answerQuestion(facts: QuestionFacts): QuestionAnswer {
  const lines: string[] = [];
  if (facts.machineName) {
    lines.push(
      facts.machineFaults7d > 0
        ? `${facts.machineName} has ${facts.machineFaults7d} fault ${facts.machineFaults7d === 1 ? "signal" : "signals"} in the last 7 days${facts.machineSimulated ? ", simulated" : ""}.`
        : `${facts.machineName} has no fault signal in the last 7 days. That is not proof it worked.`,
    );
  }
  lines.push(
    `This customer has ${facts.customerReports30d} ${facts.customerReports30d === 1 ? "report" : "reports"} and ${facts.customerRefundRequests30d} refund ${facts.customerRefundRequests30d === 1 ? "request" : "requests"} in the last 30 days.`,
  );
  if (facts.work) {
    lines.push(
      facts.work.evidence === "FAILED"
        ? `The work assigned to ${facts.work.assignedTo} was marked done and then failed again.`
        : facts.work.done
          ? `The work assigned to ${facts.work.assignedTo} is marked done. The evidence check is ${facts.work.evidence === "PASSED" ? "passed" : "not finished"}.`
          : facts.work.accepted
            ? `${facts.work.assignedTo} accepted the work. It is not done.`
            : `The work is assigned to ${facts.work.assignedTo}. Nobody has accepted it.`,
    );
  }
  let recommend: QuestionAnswer["recommend"] = "WAIT";
  if (facts.kind === "CARD_NO_START") {
    if (facts.refundRequestedHere) {
      lines.push(
        "A refund request is already recorded on this report. Do not record a second one.",
      );
      recommend = "WAIT";
    } else if (facts.ceilingCents === null || facts.ceilingCents <= 0) {
      lines.push(
        "The store has no refund ceiling on record, so this goes to the owner.",
      );
      recommend = "OWNER";
    } else {
      lines.push(
        `Recommendation: record a refund request of up to ${dollars(facts.ceilingCents)}, the store ceiling. The refund rule decides when you record it.`,
      );
      recommend = "REFUND_REQUEST";
    }
  } else if (facts.machineName && !facts.work) {
    lines.push(
      "Recommendation: tell the customer which other machine to use, and have the work assigned to a person.",
    );
    recommend = "ASSIGN_WORK";
  } else if (
    facts.kind === "WET_FLOOR" ||
    facts.kind === "PERSON_PRESENT" ||
    facts.kind === "BAD_ACTOR"
  ) {
    lines.push(
      "This is a safety report. It stays with the owner. The Virtual GM does not decide it.",
    );
    recommend = "OWNER";
  } else {
    lines.push(
      "Recommendation: keep the customer informed on the thread. Nothing here needs a new action.",
    );
  }
  lines.push("No refund was posted. Nobody was sent. Nothing is verified.");
  return { recommend, answer: lines.join(" ") };
}

/** Minutes an assignee has to accept. The owner sets both on Decisions. */
export function acceptMinutes(
  priority: string,
  saved: { ackMinutes: number; fallbackMinutes: number },
) {
  return priority === "P0" || priority === "P1"
    ? saved.ackMinutes
    : saved.fallbackMinutes;
}
