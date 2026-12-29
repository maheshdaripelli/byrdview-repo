import type { Turn } from "./dialogue.js";

export type AgentFacts = Readonly<{
  code: string;
  title: string;
  text: string;
  state: "AWAITING" | "CLARIFY";
  creditLimitCents: number | null;
  cycleCents: number;
  action: "MARK_UNAVAILABLE" | "NONE";
  label: string;
  history: readonly { speaker: "MANAGER" | "CUSTOMER"; body: string }[];
}>;

export type Completer = (facts: AgentFacts) => Promise<string | null>;

type Choice =
  | "clarify"
  | "escalate"
  | "no_credit"
  | "other_machine"
  | "hold_bag"
  | "save_note";

const CHOICES: readonly Choice[] = [
  "clarify",
  "escalate",
  "no_credit",
  "other_machine",
  "hold_bag",
  "save_note",
];

export function allowedChoices(facts: AgentFacts): Choice[] {
  const choices: Choice[] = ["clarify", "escalate"];
  if (facts.code === "CARD_NO_START") {
    choices.push("no_credit");
  } else if (facts.code === "WILL_NOT_START") {
    choices.push("other_machine");
  } else if (facts.code === "UNMATCHED_BAG") {
    choices.push("hold_bag");
  } else {
    choices.push("save_note");
  }
  return choices;
}

function binding(
  choice: Choice,
  facts: AgentFacts,
  name: string | null,
): string {
  if (choice === "no_credit")
    return facts.action === "MARK_UNAVAILABLE"
      ? `${facts.label} stays unavailable. No credit is recorded, because you were not charged.`
      : "No credit is recorded. The machine was left as it is.";
  if (choice === "other_machine")
    return "The broken machine stays unavailable until the owner puts it back in service.";
  if (choice === "hold_bag")
    return `I am holding ${facts.label} under the name ${name}. The owner can see that name on this conversation.`;
  if (choice === "save_note")
    return "I saved that for the store. Nothing else was changed.";
  if (choice === "escalate")
    return facts.code === "CARD_NO_START" || facts.code === "WILL_NOT_START"
      ? "Customer Service owns a charge. I did not record a refund, and this is not a verified outcome."
      : "I brought the owner into this conversation. They have what you said.";
  if (facts.code === "CARD_NO_START")
    return "Were you charged? I need a yes or a no.";
  if (facts.code === "WILL_NOT_START")
    return "Does another machine work for you? Reply yes, or say if you were charged.";
  if (facts.code === "UNMATCHED_BAG")
    return "Reply with the name on the order, or say that you do not know it.";
  return "Tell me what you need in one sentence.";
}

function note(
  choice: Choice,
  facts: AgentFacts,
  name: string | null,
): string | null {
  if (choice === "no_credit")
    return "No refund. The customer was not charged. Outcome unverified.";
  if (choice === "other_machine") return "The customer took another machine.";
  if (choice === "hold_bag") return `Hold the bag under the name ${name}.`;
  if (choice === "save_note") return `Customer said: ${facts.text}`;
  return null;
}

function cleanName(value: string | null | undefined) {
  if (!value) return null;
  const name = value.replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 80) return null;
  if (/^(yes|no|yeah|yep|nope|owner)$/i.test(name)) return null;
  if (/\b(refund|charged|charge|credit|card|money)\b/i.test(name)) return null;
  if (!/[a-z]/i.test(name)) return null;
  return name;
}

function mentionsOtherMoney(say: string, allowed: readonly string[]) {
  const found = say.match(/\$\d+(?:\.\d{2})?/g) ?? [];
  return found.some((amount) => !allowed.includes(amount));
}

function overclaims(say: string) {
  return /refunded your card|back on your card|I refunded|I sent|I charged|money is on its way|already refunded/i.test(
    say,
  );
}

function spoken(
  choice: Choice,
  facts: AgentFacts,
  name: string | null,
  say: string,
) {
  const bound = binding(choice, facts, name);
  const clean = say.replace(/\s+/g, " ").trim();
  if (clean.length < 1 || clean.length > 400) return bound;
  if (overclaims(clean)) return bound;
  if (mentionsOtherMoney(clean, [])) return bound;
  if (choice === "no_credit") {
    if (!/no credit/i.test(clean)) return bound;
  } else if (choice === "other_machine") {
    if (!/unavailable/i.test(clean)) return bound;
  } else if (choice === "hold_bag") {
    if (!name || !clean.includes(name)) return bound;
  } else if (choice === "save_note") {
    if (!/saved/i.test(clean)) return bound;
  } else if (choice === "escalate") {
    const charge =
      facts.code === "CARD_NO_START" || facts.code === "WILL_NOT_START";
    if (charge && !/Customer Service/i.test(clean)) return bound;
    if (!charge && !/owner/i.test(clean)) return bound;
    if (/I recorded|refunded/i.test(clean)) return bound;
  } else if (/I recorded|card network/i.test(clean)) {
    return bound;
  }
  return clean;
}

export function turnFromChoice(
  facts: AgentFacts,
  action: string,
  say: string,
  name: string | null,
): Turn | null {
  if (!CHOICES.includes(action as Choice)) return null;
  const choice = action as Choice;
  if (!allowedChoices(facts).includes(choice)) return null;
  if (choice === "clarify" && facts.state === "CLARIFY") {
    return {
      state: "ESCALATED",
      lines: [
        "I could not tell what you needed, so the owner has this conversation.",
      ],
      resolutionNote: null,
    };
  }
  const held =
    choice === "hold_bag" ? (cleanName(name) ?? cleanName(facts.text)) : null;
  if (choice === "hold_bag" && !held) return null;
  const line = spoken(choice, facts, held, say);
  if (choice === "clarify")
    return { state: "CLARIFY", lines: [line], resolutionNote: null };
  if (choice === "escalate")
    return { state: "ESCALATED", lines: [line], resolutionNote: null };
  return {
    state: "RESOLVED",
    lines: [line],
    resolutionNote: note(choice, facts, held),
  };
}

function prompt(facts: AgentFacts) {
  const choices = allowedChoices(facts);
  const lines = choices.map((choice) => {
    const name = choice === "hold_bag" ? "the name they gave" : null;
    return `- ${choice}: if you choose this, say must include: ${binding(choice, facts, name)}`;
  });
  const limit =
    "You cannot record a refund or a credit. Customer Service owns money. A conversation is not a verified outcome.";
  const last =
    facts.state === "CLARIFY"
      ? "You already asked a follow-up. Do not choose clarify."
      : "Choose clarify only when one question would let you finish.";
  return [
    "You are the virtual manager of an unattended laundromat, talking with the customer about one open problem.",
    "Pick one allowed action. The store's code commits it. You cannot change the amount, call the card network, or put a machine back in service.",
    `Problem: ${facts.title}`,
    `Subject: ${facts.label}`,
    limit,
    "Allowed actions:",
    ...lines,
    last,
    'Reply with one JSON object and nothing else: {"action":"<allowed action>","say":"<what the customer reads, at most 400 characters>","name":"<the person name for hold_bag, otherwise empty>"}',
    "Never name a dollar amount other than the credit and the store limit above. Never say you refunded, sent, or charged a card.",
  ].join("\n");
}

function parseChoice(raw: string) {
  const cleaned = raw.replace(/```(?:json)?/gi, "").trim();
  try {
    const value = JSON.parse(cleaned) as {
      action?: unknown;
      say?: unknown;
      name?: unknown;
    };
    if (typeof value.action !== "string") return null;
    return {
      action: value.action,
      say: typeof value.say === "string" ? value.say : "",
      name: typeof value.name === "string" ? value.name : "",
    };
  } catch {
    return null;
  }
}

async function completeWithModel(facts: AgentFacts): Promise<string | null> {
  const key = process.env.BYRDVIEW_AGENT_KEY;
  if (!key) return null;
  const base = (
    process.env.BYRDVIEW_AGENT_BASE_URL ?? "https://api.openai.com/v1"
  ).replace(/\/$/, "");
  const model = process.env.BYRDVIEW_AGENT_MODEL ?? "gpt-4o-mini";
  const messages = [
    { role: "system", content: prompt(facts) },
    ...facts.history.slice(-12).map((message) => ({
      role: message.speaker === "MANAGER" ? "assistant" : "user",
      content: message.body,
    })),
    { role: "user", content: facts.text },
  ];
  const response = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 300,
      response_format: { type: "json_object" },
      messages,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    console.error(`Virtual manager agent HTTP ${response.status}`);
    return null;
  }
  const body = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  return body.choices?.[0]?.message?.content ?? null;
}

export function agentConfigured() {
  return Boolean(
    process.env.BYRDVIEW_AGENT_KEY &&
    process.env.BYRDVIEW_AGENT_KEY.length >= 16,
  );
}

/** The model picks an allowed action and the words. Null means use the store script. */
export async function agentReply(
  facts: AgentFacts,
  complete?: Completer,
): Promise<Turn | null> {
  const run = complete ?? (agentConfigured() ? completeWithModel : null);
  if (!run) return null;
  try {
    const raw = await run(facts);
    if (!raw) return null;
    const parsed = parseChoice(raw);
    if (!parsed) return null;
    return turnFromChoice(facts, parsed.action, parsed.say, parsed.name);
  } catch (error) {
    console.error(
      "Virtual manager agent unreachable",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}
