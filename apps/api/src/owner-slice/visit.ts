export const VISIT_KINDS = [
  "WILL_NOT_START",
  "CARD_NO_START",
  "WET_FLOOR",
  "ACCESS_HELP",
] as const;

export type VisitKind = (typeof VISIT_KINDS)[number];

export type VisitLookup = Readonly<{
  when: string | null;
  paid: "Card" | "Cash" | "Store card" | "Not sure" | null;
  amount: string | null;
  last4: string | null;
}>;

export type VisitReport = Readonly<{
  machineId: string | null;
  kind: VisitKind;
  text: string;
  lookup: VisitLookup;
}>;

export type FollowActor = "OWNER" | "VIRTUAL_GM" | "CUSTOMER_SERVICE";
export type FollowKind =
  "ACKNOWLEDGED" | "REFUND_REQUESTED" | "NOTE" | "AUTHORIZED" | "DECLINED";

export const AUTHORIZE_LINE =
  "You authorized the next human step. No money was sent, the lock did not move, and nothing is verified. The report stays open.";

export const LOOK_LINE =
  "You will look. No money was sent, the lock did not move, and nothing is verified. The report stays open.";

export const CREDIT_LINE =
  "You will credit them in the payment system. No money was sent from here, the lock did not move, and nothing is verified. The report stays open.";

export const SERVICE_LINE =
  "You will have someone service the machine. No one was sent from here, the lock did not move, and nothing is verified. The report stays open.";

const AUTHORIZE_PATHS = {
  look: LOOK_LINE,
  credit: CREDIT_LINE,
  service: SERVICE_LINE,
} as const;

export function authorizePath(path: string | null) {
  if (path === "look" || path === "credit" || path === "service")
    return AUTHORIZE_PATHS[path];
  return null;
}

export const DECLINE_LINE =
  "You did not authorize the next step. No money was sent, the lock did not move, and nothing is verified. The report stays open.";

export const EVENT_CEILING_CENTS = 1000;

export const REFUND_REQUEST_LINE =
  "A refund was requested. A person still has to submit it in the laundry portal. This is not a refund and not a verified outcome.";

export const ACK_LINE = "Seen on the open list. The outcome is not verified.";

export function refundCustomerLine(amountCents: number) {
  return `You asked about a refund of $${(amountCents / 100).toFixed(2)}. No money has been sent. Nothing is verified.`;
}

export function refundDeskLine(amountCents: number, reason: string) {
  const reasonText = reason.replace(/\s+/g, " ").trim();
  return `Refund request of $${(amountCents / 100).toFixed(2)}. Reason: ${reasonText}. No money has been sent.`;
}

export function visitKey(
  visitorId: string,
  machineId: string | null,
  kind: string,
) {
  return machineId
    ? `visit:${visitorId}:${machineId}:${kind}`
    : `visit:${visitorId}:store:${kind}`;
}

const MACHINE_ID = /^[a-z]+-[0-9]+$/;
const PAID = ["Card", "Cash", "Store card", "Not sure"] as const;

function optionalText(value: unknown, max: number) {
  if (value == null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length === 0) return null;
  if (text.length > max) return undefined;
  return text;
}

function parseLookup(body: Record<string, unknown>): VisitLookup | null {
  const raw = "lookup" in body ? body.lookup : {};
  if (raw == null) return { when: null, paid: null, amount: null, last4: null };
  if (typeof raw !== "object") return null;
  const when = optionalText("when" in raw ? raw.when : "", 40);
  const amount = optionalText("amount" in raw ? raw.amount : "", 24);
  const last4 = optionalText("last4" in raw ? raw.last4 : "", 4);
  const paidRaw = "paid" in raw ? raw.paid : "";
  if (when === undefined || amount === undefined || last4 === undefined)
    return null;
  if (last4 !== null && !/^[0-9]{4}$/.test(last4)) return null;
  let paid: VisitLookup["paid"] = null;
  if (paidRaw != null && paidRaw !== "") {
    if (typeof paidRaw !== "string" || !PAID.includes(paidRaw as (typeof PAID)[number]))
      return null;
    paid = paidRaw as VisitLookup["paid"];
  }
  return { when, paid, amount, last4 };
}

export function lookupLine(
  lookup: VisitLookup,
  audience: "customer" | "desk",
) {
  const parts = [
    lookup.when ? `About when: ${lookup.when}` : "",
    lookup.paid ? `How you paid: ${lookup.paid}` : "",
    lookup.amount ? `About how much: ${lookup.amount}` : "",
    lookup.last4 ? `Last four: ${lookup.last4}` : "",
  ].filter((part) => part.length > 0);
  if (audience === "desk") {
    return parts.length === 0
      ? null
      : `${parts.join(". ").replaceAll("How you paid", "How they paid")}. This is what the customer said. It is not a verified charge.`;
  }
  const cash =
    lookup.paid === "Cash"
      ? " Cash and coin are handled by a person at the store. No money is sent from this page."
      : "";
  return parts.length === 0
    ? null
    : `${parts.join(". ")}. This is what you said. It is not a verified charge.${cash}`;
}

export function parseVisit(body: unknown): VisitReport | null {
  if (typeof body !== "object" || body === null) return null;
  const rawMachine =
    "machineId" in body && typeof body.machineId === "string"
      ? body.machineId
      : "";
  const machineId = rawMachine === "" ? null : rawMachine;
  const kind = "kind" in body ? body.kind : "";
  const text =
    "text" in body && typeof body.text === "string"
      ? body.text.replace(/\s+/g, " ").trim()
      : "";
  if (machineId !== null && !MACHINE_ID.test(machineId)) return null;
  if (
    kind !== "WILL_NOT_START" &&
    kind !== "CARD_NO_START" &&
    kind !== "WET_FLOOR" &&
    kind !== "ACCESS_HELP"
  )
    return null;
  if (kind !== "WET_FLOOR" && kind !== "ACCESS_HELP" && machineId === null)
    return null;
  if (text.length < 1 || text.length > 500) return null;
  const lookup = parseLookup(body as Record<string, unknown>);
  if (!lookup) return null;
  return { machineId, kind, text, lookup };
}

export function visitOpening(
  kind: VisitKind,
  machine: string,
  ceilingCents: number | null = null,
): string {
  if (kind === "CARD_NO_START") {
    const ceiling =
      ceilingCents == null
        ? "No refund has been sent."
        : `Any request is capped at $${(ceilingCents / 100).toFixed(2)}. No refund has been sent.`;
    return `You told us your card was charged and ${machine} did not start. We've recorded that. That is not a verified charge. ${ceiling}`;
  }
  if (kind === "WET_FLOOR") {
    return "You reported a wet floor. Please stay clear and watch your footing. No one is promised to come, and nothing is verified.";
  }
  if (kind === "ACCESS_HELP") {
    return "You reported that the door did not open. The lock is not connected from here. If you are in immediate danger, call 911 yourself. This is not a release.";
  }
  return `You told us ${machine} did not start. We've recorded that. Nothing here has been checked, and nothing is verified.`;
}

export function followBody(
  actor: FollowActor,
  kind: FollowKind,
  text: string,
): string | null {
  if (kind === "REFUND_REQUESTED") {
    if (actor !== "CUSTOMER_SERVICE") return null;
    const asked = text.replace(/\s+/g, " ").trim();
    if (asked.length < 1 || asked.length > 500) return null;
    return asked;
  }
  if (kind === "ACKNOWLEDGED") {
    return actor === "CUSTOMER_SERVICE" ? null : ACK_LINE;
  }
  if (kind === "AUTHORIZED") return actor === "OWNER" ? AUTHORIZE_LINE : null;
  if (kind === "DECLINED") return actor === "OWNER" ? DECLINE_LINE : null;
  if (actor === "CUSTOMER_SERVICE") return null;
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (trimmed.length < 1 || trimmed.length > 500) return null;
  return trimmed;
}

export function parseServiceLine(
  body: unknown,
): { situationId: string; text: string } | null {
  if (typeof body !== "object" || body === null) return null;
  const situationId =
    "situationId" in body && typeof body.situationId === "string"
      ? body.situationId
      : "";
  const text =
    "text" in body && typeof body.text === "string"
      ? body.text.replace(/\s+/g, " ").trim()
      : "";
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      situationId,
    )
  )
    return null;
  if (text.length < 1 || text.length > 500) return null;
  return { situationId, text };
}
