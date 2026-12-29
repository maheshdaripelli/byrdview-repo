import { describe, expect, it } from "vitest";
import {
  acceptMinutes,
  answerQuestion,
  briefLine,
  composeBrief,
  judgeEvidence,
  type BriefFacts,
  type QuestionFacts,
} from "../../apps/api/src/owner-slice/vgm-follow.js";
import {
  DAY_MS,
  HISTORY_DAYS,
  eventsBetween,
  weakMachine,
} from "../../apps/api/src/owner-slice/mock-world.js";

const doneAt = Date.parse("2026-11-20T12:00:00.000Z");
const hour = 60 * 60 * 1000;

describe("evidence after work is marked done", () => {
  it("waits when nothing has been reported since", () => {
    const verdict = judgeEvidence({ doneAt, signals: [] });
    expect(verdict.state).toBe("WAITING");
    expect(verdict.note).toContain("No new report is not proof");
  });

  it("ignores everything from before the work was marked done", () => {
    const verdict = judgeEvidence({
      doneAt,
      signals: [
        { kind: "FAULT", source: "SIMULATED", at: doneAt - hour },
        { kind: "UP", source: "SIMULATED", at: doneAt - 2 * hour },
        { kind: "UP", source: "SIMULATED", at: doneAt - 3 * hour },
      ],
    });
    expect(verdict.state).toBe("WAITING");
    expect(verdict.clean).toBe(0);
  });

  it("does not count the owner marking a machine available as evidence", () => {
    const verdict = judgeEvidence({
      doneAt,
      signals: [
        { kind: "UP", source: "OWNER", at: doneAt + hour },
        { kind: "UP", source: "OWNER", at: doneAt + 2 * hour },
      ],
    });
    expect(verdict.state).toBe("WAITING");
  });

  it("passes on two completed cycles and says when they are simulated", () => {
    const verdict = judgeEvidence({
      doneAt,
      signals: [
        { kind: "UP", source: "SIMULATED", at: doneAt + hour },
        { kind: "UP", source: "SIMULATED", at: doneAt + 5 * hour },
      ],
    });
    expect(verdict.state).toBe("PASSED");
    expect(verdict.simulated).toBe(true);
    expect(verdict.note).toContain("simulated");
    expect(verdict.note).toContain("No real machine was checked");
    expect(verdict.note).not.toMatch(/verified repair|is fixed/i);
  });

  it("fails on any fault after the claim, even with clean cycles", () => {
    const verdict = judgeEvidence({
      doneAt,
      signals: [
        { kind: "UP", source: "SIMULATED", at: doneAt + hour },
        { kind: "UP", source: "SIMULATED", at: doneAt + 2 * hour },
        { kind: "DOWN", source: "CUSTOMER", at: doneAt + 3 * hour },
      ],
    });
    expect(verdict.state).toBe("FAILED");
    expect(verdict.note).toContain("Nothing is verified");
  });
});

describe("the simulated store after work is marked done", () => {
  const machines = [
    { id: "w1", name: "Washer 1" },
    { id: "w2", name: "Washer 2" },
    { id: "d1", name: "Dryer 1" },
  ];
  const now = Date.parse("2026-11-20T18:00:00.000Z");
  const startedAt = now - HISTORY_DAYS * DAY_MS;

  it("stops scripting faults on the failing machine and gives evidence", () => {
    const seed = 42;
    const weak = weakMachine(seed, machines);
    const events = eventsBetween({
      seed,
      startedAt,
      from: now,
      to: now + 2 * DAY_MS,
      machines,
      repairedAt: now,
    });
    const onWeak = events.filter(
      (event) => event.type === "SIGNAL" && event.machineId === weak?.id,
    );
    expect(onWeak.length).toBeGreaterThanOrEqual(2);
    expect(
      onWeak.every((event) => event.type === "SIGNAL" && event.kind === "UP"),
    ).toBe(true);
    const verdict = judgeEvidence({
      doneAt: now,
      signals: onWeak.map((event) => ({
        kind: event.type === "SIGNAL" ? event.kind : "UP",
        source: "SIMULATED",
        at: event.at,
      })),
    });
    expect(verdict.state).toBe("PASSED");
  });

  it("keeps failing when nobody marked the work done", () => {
    const seed = 42;
    const weak = weakMachine(seed, machines);
    const events = eventsBetween({
      seed,
      startedAt,
      from: now,
      to: now + 2 * DAY_MS,
      machines,
    });
    expect(
      events.some(
        (event) =>
          event.type === "SIGNAL" &&
          event.machineId === weak?.id &&
          event.kind !== "UP",
      ),
    ).toBe(true);
  });
});

function facts(patch: Partial<BriefFacts> = {}): BriefFacts {
  return {
    day: "2026-11-20",
    proposals: [],
    urgent: [],
    unaccepted: [],
    couldNotFix: [],
    evidenceFailed: [],
    readyToClose: [],
    actedFor: [],
    assignedByGm: [],
    closedByGm: [],
    answered: 0,
    newReports: 0,
    setAside: 0,
    unavailable: [],
    watching: [],
    accepted: [],
    evidenceWaiting: [],
    machines: 6,
    quiet: 5,
    stale: [],
    simulated: true,
    notSent: 0,
    ...patch,
  };
}

describe("the daily brief", () => {
  it("never calls a quiet day a calm or verified store", () => {
    const brief = composeBrief(facts());
    expect(brief.needsYou).toEqual([]);
    expect(brief.handled).toEqual([]);
    const all = [...brief.normal, brief.footer].join(" ");
    expect(all).toContain("not a verified healthy machine");
    expect(all).toContain("not a calm store");
    expect(all).toContain("not sent");
    expect(all).toContain("simulated");
  });

  it("puts what needs the owner first, urgent before proposals", () => {
    const brief = composeBrief(
      facts({
        urgent: [{ title: "Wet floor by Washer 2", priority: "P1" }],
        proposals: ["Dryer 2 is failing more often"],
        unaccepted: [{ title: "Dryer 2 is failing more often", assignedTo: "sam@example.test" }],
        evidenceFailed: ["Washer 3 is failing more often"],
        readyToClose: ["Dryer 1 is failing more often"],
      }),
    );
    expect(brief.needsYou[0]).toContain("P1: Wet floor by Washer 2");
    expect(brief.needsYou[1]).toContain("Proposal waiting");
    expect(brief.needsYou.join(" ")).toContain("Nobody accepted");
    expect(brief.needsYou.join(" ")).toContain("failed again");
    expect(brief.needsYou.join(" ")).toContain("Closing it is your decision");
  });

  it("lists owner work that has no priority, so the brief matches the Now page", () => {
    const brief = composeBrief(
      facts({ urgent: [{ title: "A camera is offline", priority: "" }] }),
    );
    expect(brief.needsYou).toEqual([
      "Waiting on you: A camera is offline. It is still open.",
    ]);
  });

  it("says what was handled without claiming an outcome", () => {
    const brief = composeBrief(
      facts({
        actedFor: ["Dryer 2 is failing more often"],
        assignedByGm: [{ title: "Dryer 2 is failing more often", assignedTo: "the owner" }],
        answered: 2,
      }),
    );
    const handled = brief.handled.join(" ");
    expect(handled).toContain("Nobody was sent and nothing is verified");
    expect(handled).toContain("Assigned to the owner");
    expect(handled).toContain("2 times");
    expect(handled).toContain("No refund was posted");
  });

  it("keeps a long list short and points to Open work", () => {
    const brief = composeBrief(
      facts({ proposals: Array.from({ length: 9 }, (_, i) => `Proposal ${i + 1}`) }),
    );
    expect(brief.needsYou).toHaveLength(7);
    expect(brief.needsYou[6]).toBe("And 3 more on Open work.");
  });

  it("writes an outbox line that says it was not sent", () => {
    expect(briefLine(composeBrief(facts()))).toContain("This text was not sent");
  });
});

function question(patch: Partial<QuestionFacts> = {}): QuestionFacts {
  return {
    kind: "CARD_NO_START",
    machineName: "Dryer 2",
    machineFaults7d: 4,
    machineSimulated: true,
    customerReports30d: 1,
    customerRefundRequests30d: 0,
    refundRequestedHere: false,
    ceilingCents: 1000,
    work: null,
    ...patch,
  };
}

describe("the answer to Customer Service", () => {
  it("recommends a refund request up to the store ceiling on a card report", () => {
    const result = answerQuestion(question());
    expect(result.recommend).toBe("REFUND_REQUEST");
    expect(result.answer).toContain("up to $10");
    expect(result.answer).toContain("4 fault signals in the last 7 days, simulated");
    expect(result.answer).toContain("No refund was posted");
  });

  it("does not recommend a second refund request on the same report", () => {
    const result = answerQuestion(question({ refundRequestedHere: true }));
    expect(result.recommend).toBe("WAIT");
    expect(result.answer).toContain("Do not record a second one");
  });

  it("sends it to the owner when no ceiling is on record", () => {
    expect(answerQuestion(question({ ceilingCents: null })).recommend).toBe("OWNER");
    expect(answerQuestion(question({ ceilingCents: 0 })).recommend).toBe("OWNER");
  });

  it("never decides a safety report", () => {
    const result = answerQuestion(
      question({ kind: "WET_FLOOR", machineName: null, machineFaults7d: 0 }),
    );
    expect(result.recommend).toBe("OWNER");
    expect(result.answer).toContain("stays with the owner");
  });

  it("asks for work to be assigned on a machine report with none", () => {
    const result = answerQuestion(question({ kind: "WILL_NOT_START" }));
    expect(result.recommend).toBe("ASSIGN_WORK");
  });

  it("reports the state of the work when it exists", () => {
    const result = answerQuestion(
      question({
        kind: "WILL_NOT_START",
        work: { assignedTo: "sam@example.test", accepted: true, done: false, evidence: "NONE" },
      }),
    );
    expect(result.answer).toContain("sam@example.test accepted the work. It is not done.");
    expect(result.recommend).toBe("WAIT");
  });

  it("never says a refund was posted, anyone was sent, or anything is verified", () => {
    for (const kind of ["CARD_NO_START", "WILL_NOT_START", "WET_FLOOR", "ACCESS_HELP"]) {
      const { answer } = answerQuestion(question({ kind }));
      expect(answer).toContain("No refund was posted. Nobody was sent. Nothing is verified.");
    }
  });
});

describe("time to accept", () => {
  it("uses the owner's two Decisions numbers", () => {
    const saved = { ackMinutes: 10, fallbackMinutes: 90 };
    expect(acceptMinutes("P0", saved)).toBe(10);
    expect(acceptMinutes("P1", saved)).toBe(10);
    expect(acceptMinutes("P2", saved)).toBe(90);
    expect(acceptMinutes("P3", saved)).toBe(90);
  });
});
