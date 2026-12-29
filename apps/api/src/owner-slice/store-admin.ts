/**
 * Store administration helpers with no database in them: machine ids, the
 * plain-language audit line, and the audit export.
 *
 * The audit trail is a record of what was clicked or recorded in this app.
 * It is not proof that anything happened in the store.
 */

export type MachineKindName = "WASHER" | "DRYER";

export const MAX_MACHINES = 60;

/** The next free id for a kind, counting retired machines so an id is never reused. */
export function nextMachineId(
  kind: MachineKindName,
  existing: readonly string[],
) {
  const prefix = `${kind.toLowerCase()}-`;
  let highest = 0;
  for (const id of existing) {
    if (!id.startsWith(prefix)) continue;
    const number = Number(id.slice(prefix.length));
    if (Number.isInteger(number) && number > highest) highest = number;
  }
  return `${prefix}${highest + 1}`;
}

/** A reason typed by a person: one line, 3 to 200 characters, or null. */
export function cleanReason(value: unknown) {
  if (typeof value !== "string") return null;
  const reason = value.replace(/\s+/g, " ").trim();
  if (reason.length < 3 || reason.length > 200) return null;
  return reason;
}

export type AuditRow = Readonly<{
  at: Date;
  actor: string;
  action: string;
  detail: Readonly<Record<string, unknown>>;
  /** Title of the report the row is about, when it names one. */
  subject: string | null;
}>;

export type AuditLine = Readonly<{
  at: string;
  who: string;
  action: string;
  what: string;
  subject: string | null;
}>;

const WHO: Readonly<Record<string, string>> = {
  OWNER: "Owner",
  VIRTUAL_GM: "Virtual GM",
  CUSTOMER: "Customer",
  CUSTOMER_SERVICE: "Customer Service",
  MANAGER: "Scripted reply",
  SIMULATOR: "Simulated store",
  SYSTEM: "System",
};

function text(detail: AuditRow["detail"], key: string) {
  const value = detail[key];
  return typeof value === "string" || typeof value === "number"
    ? String(value).replace(/\s+/g, " ").trim().slice(0, 200)
    : "";
}

function flag(detail: AuditRow["detail"], key: string) {
  return detail[key] === true;
}

const DESK_NAMES: Readonly<Record<string, string>> = {
  OWNER: "Owner",
  MANAGER: "Virtual GM",
  SERVICE: "Customer Service",
};

function desks(detail: AuditRow["detail"]) {
  const value = detail.desks;
  if (!Array.isArray(value)) return "none";
  const names = value
    .filter((desk): desk is string => typeof desk === "string")
    .map((desk) => DESK_NAMES[desk] ?? desk);
  return names.length > 0 ? names.join(", ") : "none";
}

/** Who did it. A staff member's click is not shown as the owner's. */
export function auditWho(row: Pick<AuditRow, "actor" | "detail">) {
  if (row.actor === "OWNER" && row.detail.by === "STAFF") return "Staff";
  return WHO[row.actor] ?? "System";
}

/** One plain sentence for an audit row. It never claims an outcome. */
export function auditWhat(row: Pick<AuditRow, "action" | "detail">): string {
  const d = row.detail;
  switch (row.action) {
    case "store_created":
      return "The store was created.";
    case "visitor_register":
      return "A customer registered on the store page. The lock did not move.";
    case "door_recognition": {
      const unlock = text(d, "unlock");
      if (unlock === "ACCEPTED")
        return "A customer asked to be recognised at the door. Rhombus accepted the unlock command. That is not proof the lock moved.";
      if (unlock === "REFUSED")
        return "A customer asked to be recognised at the door. Rhombus did not accept the unlock. The lock did not move.";
      return "A customer asked to be recognised at the door. Nothing was verified and the lock did not move.";
    }
    case "door_request":
      return "The Virtual GM requested the door. The lock was not claimed to have moved.";
    case "return_code":
      return "A customer entered a return code. The lock did not move.";
    case "event":
      return `A report was recorded: ${text(d, "kind") || "unknown kind"}. It went to ${text(d, "route") || "a desk"}.`;
    case "reply":
      return "A scripted reply was added to a customer thread. No text was sent.";
    case "service_message":
      return "Customer Service wrote on a customer thread. No text was sent and no refund was posted.";
    case "follow_through":
      return `A follow-up was recorded: ${text(d, "kind") || "note"}. Nothing is verified and no refund was posted.`;
    case "repeat_handling":
      return "The Virtual GM repeated a handling the store was taught. Nothing is verified.";
    case "situation_reopened":
      return "A closed report was reopened.";
    case "decisions":
      return "Decisions were saved.";
    case "settings":
      return "Store settings were saved.";
    case "selection":
      return `A rule was changed: ${text(d, "code") || "unknown rule"}.`;
    case "problem_added":
      return `A problem type was added: ${text(d, "title") || "untitled"}.`;
    case "question":
      return "A question note was saved.";
    case "machine_added":
      return `A machine was added: ${text(d, "name")}. It is not connected to anything.`;
    case "machine_renamed":
      return `A machine was renamed to ${text(d, "name")}.`;
    case "machine_retyped":
      return `A machine's type was changed to ${text(d, "kind").toLowerCase()}.`;
    case "machine_held":
      return `A machine was taken out of service on this desk: ${text(d, "reason")}. No real machine was switched off.`;
    case "machine_restored":
      return "A machine was marked available. That is not a verified repair.";
    case "machine_retired":
      return `A machine was retired: ${text(d, "reason")}. Its history is kept.`;
    case "person_added":
      return `${text(d, "email") || "A person"} was added with these desks: ${desks(d)}. No email was sent.`;
    case "person_desks_changed":
      return `The desks for ${text(d, "email") || "a person"} were changed to: ${desks(d)}.`;
    case "person_removed": {
      const returned = Number(d.workReturned) || 0;
      return `${text(d, "email") || "A person"} was removed from this store.${returned > 0 ? ` Unfinished work went back to the owner: ${returned}.` : ""}`;
    }
    case "mock_call":
      return `A mock was called: ${text(d, "source")}. Result: ${text(d, "result") || "unknown"}. Simulated. The lock did not move and no money was sent.`;
    case "mock_world_switch":
      return flag(d, "on")
        ? "The simulated store was turned on."
        : "The simulated store was turned off.";
    case "mock_world_event":
      return `A scripted event played: ${text(d, "kind") || "event"}. No real device reported it.`;
    case "vgm_proposed":
      return "The Virtual GM made a proposal. Nobody was sent and nothing is verified.";
    case "vgm_acted":
      return "The Virtual GM acted under the owner's permission. A request was recorded. Nobody was sent and nothing is verified.";
    case "vgm_decided":
      return `A Virtual GM proposal was answered: ${text(d, "choice").toLowerCase() || "unknown"}. Nobody was sent.`;
    case "vgm_stop_line":
      return "Permission for the Virtual GM to act was turned off, because a closing reason claimed a verified outcome.";
    case "vgm_answered":
      return "The Virtual GM answered Customer Service from the record. No refund was posted.";
    case "work_assigned":
      return `Work was assigned to ${text(d, "to") === "STAFF" ? "a staff member" : "the owner"}. Nobody was sent.`;
    case "work_accepted":
      return "Assigned work was accepted. Accepting is not a repair.";
    case "work_reported":
      return text(d, "outcome") === "COULD_NOT_FIX"
        ? "The assignee said they could not fix it."
        : "The assignee marked the work done. That is a claim, not a verified repair.";
    case "evidence_passed":
      return flag(d, "closed")
        ? `The evidence check passed and the Virtual GM closed the report under the owner's permission.${flag(d, "simulated") ? " The evidence is simulated." : ""}`
        : `The evidence check passed. The report stayed open for the owner.${flag(d, "simulated") ? " The evidence is simulated." : ""}`;
    case "evidence_failed":
      return "The evidence check failed: a fault came after the work was marked done.";
    case "brief_written":
      return "The daily brief was written. It was not sent as a text.";
    default:
      return `Recorded: ${row.action.replace(/_/g, " ")}.`;
  }
}

export function auditLine(row: AuditRow): AuditLine {
  return {
    at: row.at.toISOString(),
    who: auditWho(row),
    action: row.action,
    what: auditWhat(row),
    subject: row.subject,
  };
}

/** A spreadsheet must not run a cell as a formula. */
function cell(value: string) {
  const guarded = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${guarded.replace(/"/g, '""')}"`;
}

export const AUDIT_CSV_NOTE =
  "This is a record of what was clicked or recorded in this app. Devices and messages are simulated. It is not proof of what happened in the store.";

export function auditCsv(lines: readonly AuditLine[]) {
  const rows = [
    ["When (UTC)", "Who", "Action", "What was recorded", "Report"]
      .map(cell)
      .join(","),
    ...lines.map((line) =>
      [line.at, line.who, line.action, line.what, line.subject ?? ""]
        .map(cell)
        .join(","),
    ),
    cell(AUDIT_CSV_NOTE),
  ];
  return `${rows.join("\r\n")}\r\n`;
}

/** Calendar days in the store's own time zone, both included. */
export type AuditRange = Readonly<{ from: string; to: string }>;

const DAY = 24 * 60 * 60 * 1000;
export const AUDIT_MAX_DAYS = 92;

function dayNumber(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  // 2026-02-31 parses in some engines; it must round-trip to count.
  if (!Number.isFinite(parsed)) return NaN;
  return new Date(parsed).toISOString().slice(0, 10) === value ? parsed : NaN;
}

/**
 * A date range from two YYYY-MM-DD values. `today` is the store's local date.
 * Missing values mean the last 7 days up to today. Null when not usable.
 */
export function auditRange(
  from: string | null,
  to: string | null,
  today: string,
): AuditRange | null {
  const end = dayNumber(to ?? today);
  if (!Number.isFinite(end)) return null;
  const start = from ? dayNumber(from) : end - 6 * DAY;
  if (!Number.isFinite(start)) return null;
  if (end < start || end - start > (AUDIT_MAX_DAYS - 1) * DAY) return null;
  return {
    from: new Date(start).toISOString().slice(0, 10),
    to: new Date(end).toISOString().slice(0, 10),
  };
}
