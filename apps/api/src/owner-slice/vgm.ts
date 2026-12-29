export type MachineSignalKind = "DOWN" | "UP" | "FAULT";

export type MachineSignal = Readonly<{
  machineId: string;
  machineName: string;
  kind: MachineSignalKind;
  at: number;
}>;

export type StoreReport = Readonly<{
  kind: string;
  machineId: string | null;
  machineName: string | null;
  visitorId: string | null;
  at: number;
}>;

export type VgmScenario =
  | "MACHINE_RECURRING"
  | "MACHINE_RELAPSED"
  | "SAME_MACHINE"
  | "REFUND_WATCH"
  | "SAFETY_REPEAT"
  | "OPENING_CLOSING"
  | "PROVIDER_ANSWER";

export type VgmProposal = Readonly<{
  scenario: VgmScenario;
  dedupeKey: string;
  subject: string;
  title: string;
  reason: string;
  steps: readonly string[];
  machineId: string | null;
  machineName: string | null;
  agreeLabel: string;
  agreedLine: string;
  declinedLine: string;
}>;

const WEEK = 7 * 24 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const TWO_DAYS = 2 * 24 * 60 * 60 * 1000;
const MACHINE_REPORTS = new Set([
  "WILL_NOT_START",
  "CARD_NO_START",
  "READER_FLICKER",
]);

function times(count: number) {
  return count === 1 ? "1 time" : `${count} times`;
}

function between(at: number, start: number, end: number) {
  return at >= start && at < end;
}

function down(kind: MachineSignalKind) {
  return kind === "DOWN" || kind === "FAULT";
}

function machineProposals(
  now: number,
  signals: readonly MachineSignal[],
): VgmProposal[] {
  const byMachine = new Map<string, MachineSignal[]>();
  for (const signal of signals) {
    const rows = byMachine.get(signal.machineId) ?? [];
    rows.push(signal);
    byMachine.set(signal.machineId, rows);
  }
  const proposals: VgmProposal[] = [];
  for (const [machineId, rows] of byMachine) {
    const ordered = [...rows].sort((a, b) => a.at - b.at);
    const latest = ordered[ordered.length - 1];
    if (!latest || !down(latest.kind)) continue;
    const name = latest.machineName;
    const recent = ordered.filter(
      (row) => down(row.kind) && between(row.at, now - WEEK, now + 1),
    );
    const prior = ordered.filter(
      (row) => down(row.kind) && between(row.at, now - WEEK * 2, now - WEEK),
    );
    if (recent.length >= 3 && recent.length > prior.length) {
      proposals.push({
        scenario: "MACHINE_RECURRING",
        dedupeKey: `vgm:recurring:${machineId}`,
        subject: machineId,
        title: `${name} is failing more often`,
        reason: `${name} was down ${times(recent.length)} in the last 7 days, and ${times(prior.length)} the week before. The Virtual GM would ask a technician to come and would place a parts order. Nobody has been sent and nothing has been ordered. Nothing is verified.`,
        steps: [
          "Compare this week with the week before.",
          "The next human step is a technician visit and a parts order.",
          "Agreeing records that choice. It does not send anyone or place an order.",
        ],
        machineId,
        machineName: name,
        agreeLabel: "Agree: technician and parts order",
        agreedLine:
          "The owner agreed a technician should come and a parts order should be placed. Nobody has been sent and nothing has been ordered.",
        declinedLine:
          "The owner declined the technician visit and the parts order. The machine is unchanged.",
      });
      continue;
    }
    const lastUp = [...ordered].reverse().find((row) => row.kind === "UP");
    const downBeforeUp = ordered.some(
      (row) => down(row.kind) && lastUp && row.at < lastUp.at,
    );
    if (
      lastUp &&
      downBeforeUp &&
      latest.at - lastUp.at <= TWO_DAYS &&
      latest.at > lastUp.at
    ) {
      proposals.push({
        scenario: "MACHINE_RELAPSED",
        dedupeKey: `vgm:relapse:${machineId}`,
        subject: machineId,
        title: `${name} failed again after it was put back`,
        reason: `${name} was recorded available, then down again within 48 hours. The Virtual GM would not call it fixed. Nothing is verified.`,
        steps: [
          "An available mark is not a verified repair.",
          "The next human step is to look again before calling it fixed.",
          "Agreeing records that choice. It does not send anyone.",
        ],
        machineId,
        machineName: name,
        agreeLabel: "Agree: do not call it fixed",
        agreedLine:
          "The owner agreed not to treat this machine as fixed. No repair was verified.",
        declinedLine:
          "The owner declined that reading. The machine record is unchanged and nothing is verified.",
      });
    }
  }
  return proposals;
}

function sameMachine(
  now: number,
  reports: readonly StoreReport[],
  recurring: ReadonlySet<string>,
): VgmProposal[] {
  const grouped = new Map<string, StoreReport[]>();
  for (const report of reports) {
    if (!report.machineId || !report.visitorId) continue;
    if (!MACHINE_REPORTS.has(report.kind)) continue;
    if (report.at < now - WEEK) continue;
    if (recurring.has(report.machineId)) continue;
    const rows = grouped.get(report.machineId) ?? [];
    rows.push(report);
    grouped.set(report.machineId, rows);
  }
  const proposals: VgmProposal[] = [];
  for (const [machineId, rows] of grouped) {
    const people = new Set(rows.map((row) => row.visitorId));
    if (people.size < 2) continue;
    const name = rows[0]?.machineName ?? "This machine";
    proposals.push({
      scenario: "SAME_MACHINE",
      dedupeKey: `vgm:same-machine:${machineId}`,
      subject: machineId,
      title: `${name} was reported by more than one customer`,
      reason: `${people.size} customers reported ${name} in 7 days. Each report stays its own thread. The Virtual GM would treat the machine as suspected and have someone look. That is not a verified failure.`,
      steps: [
        "Keep each customer's thread separate.",
        "The next human step is to look at the machine.",
        "Agreeing does not send anyone and does not verify a failure.",
      ],
      machineId,
      machineName: name,
      agreeLabel: "Agree: treat it as suspected",
      agreedLine:
        "The owner agreed to treat this machine as suspected. Nothing was verified and no one was sent.",
      declinedLine:
        "The owner declined that reading. The customer threads stay as they are.",
    });
  }
  return proposals;
}

function refundWatch(
  now: number,
  reports: readonly StoreReport[],
): VgmProposal[] {
  const recent = reports.filter(
    (report) => report.kind === "CARD_NO_START" && report.at >= now - WEEK,
  );
  const proposals: VgmProposal[] = [];
  const byMachine = new Map<string, StoreReport[]>();
  const byVisitor = new Map<string, StoreReport[]>();
  for (const report of recent) {
    if (report.machineId) {
      const rows = byMachine.get(report.machineId) ?? [];
      rows.push(report);
      byMachine.set(report.machineId, rows);
    }
    if (report.visitorId) {
      const rows = byVisitor.get(report.visitorId) ?? [];
      rows.push(report);
      byVisitor.set(report.visitorId, rows);
    }
  }
  for (const [machineId, rows] of byMachine) {
    if (rows.length < 3) continue;
    const name = rows[0]?.machineName ?? "This machine";
    proposals.push({
      scenario: "REFUND_WATCH",
      dedupeKey: `vgm:refund:${machineId}`,
      subject: machineId,
      title: `Refund talk is repeating on ${name}`,
      reason: `${name} has ${rows.length} card reports in 7 days. The Virtual GM would have the owner look before another refund is discussed. No refund was requested by the Virtual GM and no money was sent. Customer Service still owns a refund.`,
      steps: [
        "A card report is not a verified charge.",
        "The next human step is for the owner to look before another refund is discussed.",
        "Agreeing does not send money.",
      ],
      machineId,
      machineName: name,
      agreeLabel: "Agree: look before another refund",
      agreedLine:
        "The owner will look before another refund is discussed. No money was sent.",
      declinedLine:
        "The owner declined that reading. No money was sent.",
    });
  }
  for (const [visitorId, rows] of byVisitor) {
    if (rows.length < 2) continue;
    proposals.push({
      scenario: "REFUND_WATCH",
      dedupeKey: `vgm:refund-visitor:${visitorId}`,
      subject: visitorId,
      title: "One customer is repeating a card report",
      reason: `The same customer has ${rows.length} card reports in 7 days. The Virtual GM would have the owner look before another refund is discussed. No refund was requested by the Virtual GM and no money was sent. Customer Service still owns a refund.`,
      steps: [
        "A card report is not a verified charge.",
        "The next human step is for the owner to look.",
        "Agreeing does not send money.",
      ],
      machineId: null,
      machineName: null,
      agreeLabel: "Agree: look before another refund",
      agreedLine:
        "The owner will look before another refund is discussed. No money was sent.",
      declinedLine: "The owner declined that reading. No money was sent.",
    });
  }
  return proposals;
}

function safetyRepeat(
  now: number,
  reports: readonly StoreReport[],
): VgmProposal[] {
  const proposals: VgmProposal[] = [];
  const wet = reports.filter(
    (report) => report.kind === "WET_FLOOR" && report.at >= now - WEEK,
  );
  if (wet.length >= 2) {
    proposals.push({
      scenario: "SAFETY_REPEAT",
      dedupeKey: "vgm:safety:WET_FLOOR",
      subject: "WET_FLOOR",
      title: "A wet floor has been reported again",
      reason: `A wet floor was reported ${times(wet.length)} in 7 days. The Virtual GM would have the owner look at the floor. This cannot be set aside. Nobody is coming from this app.`,
      steps: [
        "A wet-floor report stays with the owner.",
        "The next human step is to look at the floor.",
        "Agreeing does not send anyone.",
      ],
      machineId: null,
      machineName: null,
      agreeLabel: "Agree: look at the floor",
      agreedLine:
        "The owner agreed to look at the floor. Nobody was sent.",
      declinedLine:
        "The owner declined that reading. The wet-floor reports stay open.",
    });
  }
  const entry = reports.filter(
    (report) => report.kind === "ACCESS_HELP" && report.at >= now - WEEK,
  );
  if (entry.length >= 2) {
    proposals.push({
      scenario: "SAFETY_REPEAT",
      dedupeKey: "vgm:safety:ACCESS_HELP",
      subject: "ACCESS_HELP",
      title: "People keep reporting they cannot get in",
      reason: `Customers reported they could not get in ${times(entry.length)} in 7 days. The Virtual GM would have the owner look at entry. The door was not opened. This app does not call 911 and does not send anyone.`,
      steps: [
        "An entry report stays with the owner.",
        "The next human step is to look at how people get in.",
        "Agreeing does not open the door and does not call anyone.",
      ],
      machineId: null,
      machineName: null,
      agreeLabel: "Agree: look at entry",
      agreedLine:
        "The owner agreed to look at entry. The door was not opened and no one was sent.",
      declinedLine:
        "The owner declined that reading. The door was not opened.",
    });
  }
  return proposals;
}

function hoursClosed(
  now: number,
  storeOpen: boolean | undefined,
  reports: readonly StoreReport[],
): VgmProposal[] {
  if (storeOpen !== false) return [];
  const recent = reports.filter(
    (report) => report.kind !== "VGM_WATCH" && report.at >= now - DAY,
  );
  if (recent.length === 0) return [];
  return [
    {
      scenario: "OPENING_CLOSING",
      dedupeKey: "vgm:hours:closed",
      subject: "HOURS",
      title: "Hours say closed and a customer still reported something",
      reason:
        "The hours setting says closed, and a customer report is still on the desk. The Virtual GM would have someone confirm whether the store should be open. Nobody has been sent. The door was not opened. Nothing is verified.",
      steps: [
        "A closed hours setting is not a verified lock.",
        "The next human step is to confirm whether the store should be open.",
        "Agreeing does not send anyone and does not open the door.",
      ],
      machineId: null,
      machineName: null,
      agreeLabel: "Agree: confirm the hours",
      agreedLine:
        "The owner agreed to confirm whether the store should be open. Nobody was sent and the door was not opened.",
      declinedLine:
        "The owner declined that reading. The hours setting is unchanged and the door was not opened.",
    },
  ];
}

export type ProviderAnswer = Readonly<{
  source: string;
  result: string;
  detail: string;
}>;

function providerAnswer(
  providers: readonly ProviderAnswer[] | undefined,
): VgmProposal[] {
  if (!providers || providers.length === 0) return [];
  const lines = providers.map(
    (item) => `${item.source}: ${item.result}. ${item.detail}`,
  );
  const incomplete = providers.some(
    (item) =>
      item.result === "UNKNOWN" ||
      item.result === "NOT_SENT" ||
      item.result === "REQUESTED",
  );
  const gap = incomplete
    ? " A request, an unknown, or a text that was not sent is incomplete evidence. This stays open. Silence after this line is not proof."
    : "";
  return [
    {
      scenario: "PROVIDER_ANSWER",
      dedupeKey: "vgm:providers",
      subject: "PROVIDERS",
      title: "The providers answered",
      reason: `${lines.join(" ")} These are the provider results for this store. No lock moved, no money was sent, and nothing is verified.${gap}`,
      steps: [
        "Each line is the provider's own result.",
        "The next human step is to read that result before treating it as done.",
        "Agreeing records that choice. It does not move a lock or send money.",
      ],
      machineId: null,
      machineName: null,
      agreeLabel: "Agree: treat these as the provider results",
      agreedLine:
        "The owner agreed these are the provider results. No lock moved and no money was sent.",
      declinedLine:
        "The owner declined that reading. The provider results stay on record.",
    },
  ];
}

export function readStore(input: {
  now: number;
  signals: readonly MachineSignal[];
  reports: readonly StoreReport[];
  storeOpen?: boolean;
  providers?: readonly ProviderAnswer[];
}): VgmProposal[] {
  const reports = input.reports.filter((report) => report.kind !== "VGM_WATCH");
  const machines = machineProposals(input.now, input.signals);
  const recurring = new Set(
    machines
      .filter((item) => item.scenario === "MACHINE_RECURRING")
      .map((item) => item.machineId)
      .filter((id): id is string => Boolean(id)),
  );
  return [
    ...safetyRepeat(input.now, reports),
    ...providerAnswer(input.providers),
    ...hoursClosed(input.now, input.storeOpen, reports),
    ...machines,
    ...sameMachine(input.now, reports, recurring),
    ...refundWatch(input.now, reports),
  ].slice(0, 6);
}
