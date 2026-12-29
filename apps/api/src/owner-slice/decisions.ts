/** Store choices the owner or Connor can change later. Defaults are a starting point, not an approved policy. */

export const EMERGENCY_DEFAULT =
  "If you are in immediate danger, call 911 yourself. FreeByrd does not call 911 and does not send anyone.";

export const ACK_DEFAULT =
  "Store records may be kept for the life of the store and three years after. Replace this with the approved acknowledgement.";

export const DRILL_TITLES = [
  ["primary", "Primary contact answers"],
  ["fallback", "Fallback after the timer"],
  ["safety", "Safety report"],
  ["payment", "Payment record"],
  ["door", "Door request"],
  ["service", "Customer service takeover"],
  ["provider", "Provider degradation"],
  ["quiet", "Quiet hours"],
] as const;

export type MfaMethod = "off" | "authenticator";
export type TextPreference = "on-page" | "text-when-connected";

export type SupervisionAnswer =
  | "rarely"
  | "occasionally"
  | "frequently"
  | "constantly";

export type SupervisionPulse = Readonly<{
  at: string;
  answer: SupervisionAnswer;
}>;

export type DiaryEntry = Readonly<{ at: string; text: string }>;
export type DrillState = Readonly<{
  id: string;
  title: string;
  note: string;
  at: string | null;
}>;

export type StoreDecisions = Readonly<{
  backupApprover: string;
  /** Email of the person at this store who gets new work first. Empty means the owner. */
  workGoesTo: string;
  vgmMayRequest: boolean;
  ackMinutes: number;
  fallbackMinutes: number;
  hoursSavedFormula: string;
  recordsAcknowledgement: string;
  emergencyScript: string;
  mfaMethod: MfaMethod;
  textPreference: TextPreference;
  /** False when the owner chose a text: the code then goes only to the simulated outbox. */
  textCodeOnPage: boolean;
  escalationReviewed: boolean;
  vgmMayAct: boolean;
  supervisionPulse: readonly SupervisionPulse[];
  diary: readonly DiaryEntry[];
  drills: readonly DrillState[];
}>;

const PULSE_ANSWERS = new Set<SupervisionAnswer>([
  "rarely",
  "occasionally",
  "frequently",
  "constantly",
]);

function drillsFrom(value: unknown): DrillState[] {
  const saved = new Map<string, { note: string; at: string | null }>();
  if (Array.isArray(value)) {
    for (const row of value) {
      if (typeof row !== "object" || row === null) continue;
      const id = "id" in row && typeof row.id === "string" ? row.id : "";
      const note = "note" in row && typeof row.note === "string" ? row.note : "";
      const at = "at" in row && typeof row.at === "string" ? row.at : null;
      if (id) saved.set(id, { note: note.slice(0, 240), at });
    }
  }
  return DRILL_TITLES.map(([id, title]) => {
    const row = saved.get(id);
    return { id, title, note: row?.note ?? "", at: row?.at ?? null };
  });
}

function pulseFrom(value: unknown): SupervisionPulse[] {
  if (!Array.isArray(value)) return [];
  const entries: SupervisionPulse[] = [];
  for (const row of value) {
    if (typeof row !== "object" || row === null) continue;
    const answer =
      "answer" in row && typeof row.answer === "string" ? row.answer : "";
    const at = "at" in row && typeof row.at === "string" ? row.at : "";
    if (!PULSE_ANSWERS.has(answer as SupervisionAnswer) || !at) continue;
    entries.push({ at, answer: answer as SupervisionAnswer });
  }
  return entries.slice(-12);
}

function diaryFrom(value: unknown): DiaryEntry[] {
  if (!Array.isArray(value)) return [];
  const entries: DiaryEntry[] = [];
  for (const row of value) {
    if (typeof row !== "object" || row === null) continue;
    const text = "text" in row && typeof row.text === "string" ? row.text.trim() : "";
    const at = "at" in row && typeof row.at === "string" ? row.at : "";
    if (!text || !at) continue;
    entries.push({ at, text: text.slice(0, 500) });
  }
  return entries.slice(-30);
}

function minutes(value: unknown, fallback: number, max: number) {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(number) || number < 1 || number > max) return fallback;
  return number;
}

function text(value: unknown, fallback: string, max: number) {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, max);
}

export function defaultDecisions(): StoreDecisions {
  return {
    backupApprover: "",
    workGoesTo: "",
    vgmMayRequest: true,
    ackMinutes: 15,
    fallbackMinutes: 60,
    hoursSavedFormula: "",
    recordsAcknowledgement: ACK_DEFAULT,
    emergencyScript: EMERGENCY_DEFAULT,
    mfaMethod: "off",
    textPreference: "on-page",
    textCodeOnPage: true,
    escalationReviewed: false,
    vgmMayAct: false,
    supervisionPulse: [],
    diary: [],
    drills: drillsFrom([]),
  };
}

export function decisionsFrom(value: unknown): StoreDecisions {
  const base = defaultDecisions();
  if (typeof value !== "object" || value === null) return base;
  const row = value as Record<string, unknown>;
  const backup =
    typeof row.backupApprover === "string" ? row.backupApprover.trim().toLowerCase() : "";
  const email = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(backup) ? backup : "";
  const goesTo =
    typeof row.workGoesTo === "string" ? row.workGoesTo.trim().toLowerCase() : "";
  const workGoesTo = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(goesTo) ? goesTo : "";
  const mfa = row.mfaMethod === "authenticator" ? "authenticator" : "off";
  const textPreference =
    row.textPreference === "text-when-connected" ? "text-when-connected" : "on-page";
  return {
    backupApprover: email,
    workGoesTo,
    vgmMayRequest: row.vgmMayRequest === false ? false : true,
    ackMinutes: minutes(row.ackMinutes, base.ackMinutes, 240),
    fallbackMinutes: minutes(row.fallbackMinutes, base.fallbackMinutes, 1440),
    hoursSavedFormula: text(row.hoursSavedFormula, "", 240),
    recordsAcknowledgement: text(
      row.recordsAcknowledgement,
      base.recordsAcknowledgement,
      500,
    ),
    emergencyScript: text(row.emergencyScript, base.emergencyScript, 500),
    mfaMethod: mfa,
    textPreference,
    textCodeOnPage: textPreference === "on-page",
    escalationReviewed: row.escalationReviewed === true,
    vgmMayAct: row.vgmMayAct === true && row.escalationReviewed === true,
    supervisionPulse: pulseFrom(row.supervisionPulse),
    diary: diaryFrom(row.diary),
    drills: drillsFrom(row.drills),
  };
}

export function withPulse(
  current: StoreDecisions,
  answer: string,
): StoreDecisions {
  if (!PULSE_ANSWERS.has(answer as SupervisionAnswer)) return current;
  return decisionsFrom({
    ...current,
    supervisionPulse: [
      ...current.supervisionPulse,
      { at: new Date().toISOString(), answer },
    ],
  });
}

export function withDiary(current: StoreDecisions, entry: string): StoreDecisions {
  const textValue = entry.trim().slice(0, 500);
  if (!textValue) return current;
  return decisionsFrom({
    ...current,
    diary: [...current.diary, { at: new Date().toISOString(), text: textValue }],
  });
}

export function withDrill(
  current: StoreDecisions,
  id: string,
  note: string,
): StoreDecisions {
  const drills = current.drills.map((drill) =>
    drill.id === id
      ? {
          ...drill,
          note: note.trim().slice(0, 240),
          at: new Date().toISOString(),
        }
      : drill,
  );
  return decisionsFrom({ ...current, drills });
}
