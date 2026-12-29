/* global document, location */
import { api, bindDeskNav, bindOffline, bindStoreSwitcher, h } from "/web.js";

const list = document.querySelector("#list");
void bindStoreSwitcher();
void bindDeskNav();
bindOffline();

document.querySelector("#sign-out").addEventListener("click", async () => {
  await api("/api/session", { method: "DELETE" });
  location.href = "/sign-in";
});

const UNITS = [
  ["ACCESS", "Access", "Entry or a door problem. The lock did not move."],
  ["HELP", "Help", "An answered hours question is not a work order."],
  ["REPORT", "Report", "What the customer reported. That is not a verified equipment fact."],
  ["REMEDY", "Remedy", "A refund request stays pending. No money was sent."],
  ["FOLLOW", "Follow-through", "The Virtual GM may propose. Nobody has been sent."],
];

/** Who holds the next step, from the assignment on record. Nothing here is a repair. */
function acceptance(work) {
  if (!work?.assignedTo) return "Not assigned. Nobody has accepted this step.";
  const who = work.assignedTo;
  const doer = work.doneBy ?? who;
  const by = doer === "the owner" ? "The owner" : doer;
  if (work.outcome === "COULD_NOT_FIX")
    return `${by} could not fix this. It is back with the owner.`;
  if (work.outcome === "DONE_CLAIMED") {
    if (work.evidence === "FAILED")
      return `${by} marked this done, and it failed again. It is back with the owner.`;
    if (work.evidence === "PASSED")
      return `${by} marked this done, and the evidence check passed. That is not a technician's confirmation.`;
    return `${by} marked this done. That is a claim, not a verified repair.`;
  }
  if (work.acceptedAt)
    return `Accepted by ${work.acceptedBy ?? who}. Accepting is not a repair.`;
  if (work.fallback) return `Assigned to ${who}. ${work.fallback}`;
  return `Assigned to ${who}. Nobody has accepted this step.`;
}

function card(situation) {
  const block = h("article", "card");
  const journey = situation.journey;
  block.append(h("div", "title", situation.title));
  block.append(h("p", "", situation.nextStep || "Next step is not named."));
  block.append(h("p", "detail", acceptance(situation.workOrder)));
  block.append(
    h(
      "p",
      "detail",
      situation.packet?.deadline
        ? `Decision deadline: ${situation.packet.deadline}. Status: ${situation.packet.state}.`
        : "No deadline is saved.",
    ),
  );
  if (journey) {
    block.append(h("p", "detail", `Customer report: ${journey.customerReport}`));
    block.append(h("p", "detail", "Verified fact: none."));
    block.append(
      h(
        "p",
        "detail",
        journey.remedy === "PENDING"
          ? "Remedy: pending. No money was sent."
          : "Remedy: none. No money was sent.",
      ),
    );
    block.append(h("p", "detail", `Told the customer: ${journey.toldCustomer}`));
    block.append(h("p", "detail", "Delivery: not sent."));
    block.append(
      h(
        "p",
        "detail",
        journey.closure
          ? `Closure: ${journey.closure}. That is not a verified resolution.`
          : "Closure: not closed.",
      ),
    );
  } else {
    block.append(h("p", "detail", "Nothing is verified."));
  }
  if (situation.priority) {
    block.append(h("p", "detail", `Priority ${situation.priority}.`));
  }
  const explain = h("button", "text-button", "Explain this case");
  explain.type = "button";
  const explained = h("div", "");
  explain.addEventListener("click", () => {
    void api(`/api/situations/${situation.id}/explain`).then((body) => {
      explained.replaceChildren();
      for (const stage of body.stages ?? []) {
        explained.append(
          h(
            "p",
            "detail",
            `${stage.stage}: ${stage.detail} Rule version ${stage.ruleVersion}.`,
          ),
        );
      }
    });
  });
  block.append(explain, explained);
  if (
    typeof situation.customerPath === "string" &&
    situation.customerPath.startsWith("/desk/")
  ) {
    const link = h("a", "hand", "Open thread");
    link.href = situation.customerPath;
    block.append(link);
  }
  return block;
}

api("/api/store").then((snapshot) => {
  document.querySelector("#store-name").textContent = snapshot.store.name;
  const rank = { P0: 0, P1: 1, P2: 2, P3: 3 };
  const open = (snapshot.situations ?? [])
    .filter((situation) => situation.status === "OPEN")
    .sort((a, b) => (rank[a.priority] ?? 9) - (rank[b.priority] ?? 9));
  for (const [unit, title, meaning] of UNITS) {
    list.append(h("h2", "", title));
    list.append(h("p", "fine", meaning));
    const rows = open.filter((situation) => situation.journey?.unit === unit);
    if (rows.length === 0) {
      list.append(h("p", "", "No open work order."));
      continue;
    }
    for (const situation of rows) list.append(card(situation));
  }
  list.append(h("h2", "", "Wash-dry-fold"));
  list.append(
    h(
      "p",
      "fine",
      "No order is on this page. This app does not release a wash-dry-fold order.",
    ),
  );
  const ungrouped = open.filter((situation) => !situation.journey);
  if (ungrouped.length > 0) {
    list.append(h("h2", "", "Not yet on a journey record"));
    for (const situation of ungrouped) list.append(card(situation));
  }
});
