/* global document, FormData, location */
import { api, bindDeskNav, bindOffline, bindStoreSwitcher } from "/web.js";

void bindStoreSwitcher();
void bindDeskNav();
bindOffline();

document.querySelector("#sign-out").addEventListener("click", async () => {
  await api("/api/session", { method: "DELETE" });
  location.href = "/sign-in";
});

function card(title, body) {
  const block = document.createElement("article");
  block.className = "card stack";
  const heading = document.createElement("h2");
  heading.textContent = title;
  const copy = document.createElement("p");
  copy.textContent = body;
  block.append(heading, copy);
  return block;
}

const cards = document.querySelector("#cards");
const [snapshot, insights, decisions] = await Promise.all([
  api("/api/store"),
  api("/api/insights"),
  api("/api/decisions"),
]);
document.querySelector("#store-name").textContent = snapshot.store.name;
const open = insights.openCount ?? insights.open?.length ?? 0;
document.querySelector("#lede").textContent =
  "A day with no recorded survey stays blank. Hours saved stays blank until a formula is saved, and a saved formula is not a calculated number.";
for (const day of [0, 30, 60, 90, 120]) {
  cards.append(
    card(
      `Day ${day}`,
      day === 0
        ? `Open reports right now: ${open}. Money sent: 0. Calls placed: 0. No survey is recorded.`
        : "Not recorded.",
    ),
  );
}
cards.append(
  card(
    "Evidence",
    "Day 0 counts open reports on this page load. A report is the customer's account. It is not evidence that a machine failed.",
  ),
);
cards.append(
  card(
    "Verification",
    "Money sent is 0. Calls placed are 0. No provider has verified a repair, a refund, or a call.",
  ),
);
cards.append(
  card(
    "Completeness",
    "Days 30, 60, 90, and 120 are not recorded. A missing day stays blank. It is not treated as zero hours.",
  ),
);
cards.append(
  card(
    "Hours saved",
    decisions.hoursSavedFormula
      ? `Formula saved: ${decisions.hoursSavedFormula}. Hours saved: not calculated.`
      : "No formula is saved. Hours saved: not calculated.",
  ),
);
cards.append(
  card(
    "Timers",
    `Acknowledge within ${decisions.ackMinutes} minutes. Fallback within ${decisions.fallbackMinutes} minutes. No text is sent when a timer passes.`,
  ),
);
cards.append(pulseCard(decisions));

function pulseCard(saved) {
  const block = document.createElement("article");
  block.className = "card stack";
  const heading = document.createElement("h2");
  heading.textContent = "Checking behind FreeByrd";
  const copy = document.createElement("p");
  copy.textContent =
    "How often you still checked in the last week. This is not a mental-load score and it is not hours saved.";
  block.append(heading, copy);
  const history = saved.supervisionPulse ?? [];
  if (history.length === 0) {
    const empty = document.createElement("p");
    empty.textContent = "No answer is recorded.";
    block.append(empty);
  }
  for (const entry of history) {
    const line = document.createElement("p");
    line.textContent = `${entry.at}: ${entry.answer}`;
    block.append(line);
  }
  const form = document.createElement("form");
  const select = document.createElement("select");
  select.name = "supervisionPulse";
  for (const [value, label] of [
    ["rarely", "Rarely"],
    ["occasionally", "Occasionally"],
    ["frequently", "Frequently"],
    ["constantly", "Constantly"],
  ]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    select.append(option);
  }
  const label = document.createElement("label");
  label.className = "field";
  label.append(
    document.createTextNode(
      "In the last week, how often did you check behind FreeByrd?",
    ),
    select,
  );
  const button = document.createElement("button");
  button.className = "primary";
  button.type = "submit";
  button.textContent = "Save this answer";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  form.append(label, button, status);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    status.textContent = "";
    const answer = new FormData(form).get("supervisionPulse");
    await api("/api/decisions", {
      method: "POST",
      body: JSON.stringify({ supervisionPulse: answer }),
    });
    status.textContent = "Saved. This is not a calculated burden.";
    location.reload();
  });
  block.append(form);
  return block;
}
