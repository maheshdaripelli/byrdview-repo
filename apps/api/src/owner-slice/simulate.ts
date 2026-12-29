/**
 * Each source is a simulated adapter. A real client replaces this function for one source at a time.
 * The camera and the door are not here: they are real. Camera deliveries arrive over the webhook.
 * An authorized door check calls Rhombus remote unlock when it is configured.
 */
export const SOURCES = [
  "cards",
  "machines",
  "wdf",
  "phone",
  "text",
  "payments",
] as const;

export type Source = (typeof SOURCES)[number];

export type SimResult =
  | "UNKNOWN"
  | "REQUESTED"
  | "NOT_SENT"
  | "SIMULATED_ALLOW"
  | "SIMULATED_DENY";

export type Simulation = Readonly<{
  source: Source;
  action: string;
  result: SimResult;
  detail: string;
}>;

export const MOCK_CALLS: Readonly<
  Record<Source, { action: string; result: SimResult }>
> = {
  cards: { action: "read", result: "UNKNOWN" },
  machines: { action: "status", result: "UNKNOWN" },
  wdf: { action: "release", result: "UNKNOWN" },
  phone: { action: "call", result: "NOT_SENT" },
  text: { action: "send", result: "NOT_SENT" },
  payments: { action: "refund", result: "REQUESTED" },
};

export function isSource(value: string): value is Source {
  return (SOURCES as readonly string[]).includes(value);
}

export const SOURCE_TITLES: Readonly<Record<Source, string>> = {
  cards: "Card readers",
  machines: "Machines",
  wdf: "Wash-dry-fold",
  phone: "Phone",
  text: "Text and email",
  payments: "Payments",
};

const RESULTS = new Set<SimResult>([
  "UNKNOWN",
  "REQUESTED",
  "NOT_SENT",
  "SIMULATED_ALLOW",
  "SIMULATED_DENY",
]);

function detailFor(source: Source, result: SimResult) {
  if (source === "payments") {
    return result === "REQUESTED"
      ? "Mock refund API accepted the request. No money was sent."
      : "No refund has been requested from the mock refund API. No money is sent.";
  }
  if (source === "text") {
    return "Mock text API did not send a message. The return code stays on the customer page.";
  }
  if (source === "phone") {
    return "Mock phone API placed no call.";
  }
  if (source === "wdf") {
    return "Mock wash-dry-fold API released no order.";
  }
  if (source === "cards") {
    return "Mock card API returned no charge. A report is not a card read.";
  }
  return "Mock machine API returned no cycle. A name is not telemetry and nothing was repaired.";
}

function idleResult(source: Source): SimResult {
  if (source === "text" || source === "phone") return "NOT_SENT";
  if (source === "payments") return "NOT_SENT";
  return "UNKNOWN";
}

export function simulate(
  source: Source,
  action: string,
  chosen?: SimResult,
): Simulation {
  const trimmed = action.replace(/\s+/g, " ").trim();
  const name = trimmed.length > 0 ? trimmed.slice(0, 80) : "status";
  const result =
    chosen && RESULTS.has(chosen)
      ? chosen
      : name === "refund" && source === "payments"
        ? "REQUESTED"
        : idleResult(source);
  return {
    source,
    action: name,
    result,
    detail: detailFor(source, result),
  };
}
