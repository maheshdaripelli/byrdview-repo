import type { TalkState } from "./types.js";

export type Turn = Readonly<{
  state: TalkState;
  lines: readonly string[];
  resolutionNote: string | null;
}>;

export function openingLine(input: {
  code: string;
  title: string;
  summary: string;
  label: string;
  subject: string;
  action: "MARK_UNAVAILABLE" | "NONE";
  creditLimitCents: number | null;
  cycleCents: number;
  alternateMachines: readonly string[];
}): string {
  const marked =
    input.action === "MARK_UNAVAILABLE"
      ? `I marked ${input.label} unavailable so the next customer does not use it.`
      : `I left the machine as it is, because this store does not let me take it out of service.`;
  const credit =
    "If you were charged, Customer Service owns that question. I will not record a refund, and I have not verified the outcome.";

  if (input.code === "CARD_NO_START")
    return `${input.label} took a card and did not start. ${marked} ${credit} Were you charged?`;
  if (input.code === "WILL_NOT_START") {
    const others =
      input.alternateMachines.length > 0
        ? `${input.alternateMachines.join(" and ")} ${input.alternateMachines.length === 1 ? "is" : "are"} available.`
        : "No other machine is free right now.";
    return `${input.label} will not start. ${marked} ${others} Does another machine work for you?`;
  }
  if (input.code === "UNMATCHED_BAG")
    return `${input.label} has no matching order. Reply with the name on the order and I will hold the bag under that name. If you do not know it, say so and I will bring the owner in.`;
  return `${input.title}. ${input.summary} Tell me what you need in one sentence. If this needs money or someone on site, I will bring the owner in.`;
}

export function customerTurn(input: {
  code: string;
  text: string;
  state: "AWAITING" | "CLARIFY";
  creditLimitCents: number | null;
  cycleCents: number;
  action: "MARK_UNAVAILABLE" | "NONE";
  label: string;
}): Turn {
  const text = input.text.replace(/\s+/g, " ").trim();
  if (text.length < 1 || text.length > 500) throw new Error("BAD_REPLY");
  const intent = classify(text);

  if (input.code === "UNMATCHED_BAG") return bagTurn(input, intent, text);
  if (input.code === "WILL_NOT_START") return startTurn(input, intent);
  if (input.code === "CARD_NO_START") return cardTurn(input, intent);
  if (input.code === "WET_FLOOR") return wetTurn(intent);
  if (input.code === "ACCESS_HELP") return accessTurn(intent);
  return customTurn(input, intent, text);
}

function accessTurn(intent: Intent): Turn {
  if (intent === "MONEY")
    return escalate(
      "Customer Service owns a charge. I did not record a refund. Entry was not restored.",
    );
  return {
    state: "AWAITING",
    lines: [
      "Entry was not restored. The door is not connected from here. This stays with the store.",
    ],
    resolutionNote: null,
  };
}

function wetTurn(intent: Intent): Turn {
  if (intent === "OWNER")
    return escalate(
      "You asked for the owner. This stays on their desk. Nobody has been sent.",
    );
  if (intent === "MONEY")
    return escalate(
      "Customer Service owns a charge. I did not record a refund. The floor report stays open. This is not a verified outcome.",
    );
  return {
    state: "AWAITING",
    lines: [
      "Added to the report. Please stay clear and watch your footing. This does not promise cleanup or a person on the way.",
    ],
    resolutionNote: null,
  };
}

function cardTurn(
  input: {
    state: "AWAITING" | "CLARIFY";
    creditLimitCents: number | null;
    cycleCents: number;
    action: "MARK_UNAVAILABLE" | "NONE";
    label: string;
  },
  intent: Intent,
): Turn {
  if (intent === "OWNER")
    return escalate("You asked for the owner, so they have this conversation.");
  if (intent === "UNCLEAR" || intent === "NAME")
    return clarify(input.state, "I need a yes or a no. Were you charged?");
  if (intent === "NO")
    return resolve(
      "No refund is recorded, because you were not charged. This issue stays open. The machine was not verified from here.",
      "No refund. The customer was not charged. The issue stays open.",
    );
  return escalate(
    `Customer Service owns this charge. I did not record a refund. ${
      input.action === "MARK_UNAVAILABLE"
        ? `${input.label} stays unavailable.`
        : "The machine was left as it is."
    } This is not a verified outcome.`,
  );
}

function startTurn(
  input: {
    state: "AWAITING" | "CLARIFY";
    creditLimitCents: number | null;
    cycleCents: number;
    action: "MARK_UNAVAILABLE" | "NONE";
    label: string;
  },
  intent: Intent,
): Turn {
  if (intent === "YES")
    return resolve(
      input.action === "MARK_UNAVAILABLE"
        ? `${input.label} is marked unavailable on this desk. That is not a verified repair. This issue stays open, and no refund was sent.`
        : `This issue stays open. ${input.label} was not checked from here, and no refund was sent.`,
      "The customer said another machine works. The issue stays open.",
    );
  if (intent === "NAME" || intent === "UNCLEAR")
    return clarify(
      input.state,
      "Does another machine work for you? Reply yes, or say if you were charged.",
    );
  if (intent === "OWNER")
    return escalate("You asked for the owner, so they have this.");
  if (intent === "MONEY")
    return escalate(
      "Customer Service owns a charge. I did not record a refund. The machine stays as I left it. This is not a verified outcome.",
    );
  if (intent === "NO")
    return resolve(
      "No refund is recorded, because you were not charged. This issue stays open. The machine was not verified from here.",
      "No refund. The customer was not charged. The issue stays open.",
    );
  return clarify(
    input.state,
    "Does another machine work for you? Reply yes, or say if you were charged.",
  );
}

function bagTurn(
  input: { state: "AWAITING" | "CLARIFY"; label: string },
  intent: Intent,
  text: string,
): Turn {
  if (intent === "OWNER" || intent === "MONEY" || intent === "UNKNOWN_NAME")
    return escalate(
      "I am not going to guess who owns the bag. The owner has this.",
    );
  if (intent === "NAME")
    return resolve(
      `I am holding ${input.label} under the name ${text}. The owner can see that name on this conversation.`,
      `Hold the bag under the name ${text}.`,
    );
  return clarify(
    input.state,
    "Reply with the name on the order, or say that you do not know it.",
  );
}

function customTurn(
  input: { state: "AWAITING" | "CLARIFY" },
  intent: Intent,
  text: string,
): Turn {
  if (intent === "OWNER" || intent === "MONEY")
    return escalate(
      "Customer Service owns money. I did not record a refund, and this is not a verified outcome.",
    );
  if (intent === "UNCLEAR" || intent === "NO")
    return clarify(input.state, "Tell me what you need in one sentence.");
  return resolve(
    "I saved that for the store. This issue stays open. Nothing was verified, and no refund was sent.",
    `Customer said: ${text}`,
  );
}

function resolve(line: string, note: string): Turn {
  return { state: "RESOLVED", lines: [line], resolutionNote: note };
}

function escalate(line: string): Turn {
  return { state: "ESCALATED", lines: [line], resolutionNote: null };
}

function clarify(state: "AWAITING" | "CLARIFY", line: string): Turn {
  if (state === "CLARIFY")
    return escalate(
      "I could not tell what you needed, so the owner has this conversation.",
    );
  return { state: "CLARIFY", lines: [line], resolutionNote: null };
}

type Intent =
  "YES" | "NO" | "MONEY" | "OWNER" | "NAME" | "UNKNOWN_NAME" | "UNCLEAR";

function classify(text: string): Intent {
  const t = text.toLowerCase();
  if (/\b(don'?t know|do not know|no idea|not sure)\b/.test(t))
    return "UNKNOWN_NAME";
  if (/\b(refund|charged|charge|money|credit|my card)\b/.test(t))
    return "MONEY";
  if (/\b(owner|a person|someone|help me|call me|call the)\b/.test(t))
    return "OWNER";
  if (/^(yes|yeah|yep|sure|thanks|thank you)\b/.test(t)) return "YES";
  if (/^(no|nope|not really|wrong|still)\b/.test(t)) return "NO";
  if (/[a-z]/i.test(text) && text.length >= 2) return "NAME";
  return "UNCLEAR";
}
