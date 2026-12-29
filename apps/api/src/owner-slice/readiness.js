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

const rows = [
  ["Customer requirements", "Questions can be saved. Saving one does not open the store."],
  ["Providers", "The mock APIs are the providers for this build. A mock result is the provider result."],
  ["Door and money", "A door result can be requested. The lock does not move. A refund can be requested. No money is sent."],
  ["Virtual GM", "It proposes from those provider results. It does not refund, unlock, or close."],
];

function journeyBoard(snapshot, seams, decisions) {
  const notes = snapshot.questionNotes ?? {};
  const questions = Object.keys(notes).length;
  const openCases = (snapshot.situations ?? []).filter(
    (item) => item.status === "OPEN",
  );
  const needsOwner = openCases.filter(
    (item) => item.route === "OWNER" || item.packet?.state === "PENDING",
  );
  const seamLines = Array.isArray(seams?.seams) ? seams.seams : [];
  const wdf = seamLines.filter((item) => item.seam !== "DOOR");
  const formula = decisions?.hoursSavedFormula ?? "";
  const stages = [
    [
      "01 Start onboarding",
      `${snapshot.store.name} in ${snapshot.store.city} is recorded. This sign-up is not activation. A missing confirmation stays unconfirmed.`,
    ],
    [
      "02 Configure site",
      `${snapshot.machines.length} machines are listed. Connections are the mocks, so verification stays pending. An unverified connection does not count as installed.`,
    ],
    [
      "03 Set policy",
      questions > 0
        ? `${questions} answers are saved. A person who is not the account opener stays pending until you approve. Saving an answer does not activate the store.`
        : "Hours, guidance, escalation, and permissions are not saved yet. Nothing is active until you confirm it.",
    ],
    [
      "04 Verify and activate",
      snapshot.settings.openedForBusiness
        ? "You recorded the store open. Verification is still pending. Opening the store does not certify a camera, a lock, or a payment."
        : "Requirements, setup, verification, readiness, and activation stay separate. Verification is pending. The store is not activated.",
    ],
    [
      "05 Use ByrdView",
      "Home, Open Work, and Locations show the next step. A missing provider is shown as missing. This page load is the freshness.",
    ],
    [
      "06 Review exceptions",
      needsOwner.length > 0
        ? `${needsOwner.length} open item${needsOwner.length === 1 ? "" : "s"} need the owner. The Virtual GM proposes. Dispatch, purchase, disable, and reset stay approval actions.`
        : "No exception is waiting. The Virtual GM proposes when a live pattern exists. Dispatch, purchase, disable, and reset stay approval actions.",
    ],
    [
      "07 Operate wash-dry-fold",
      wdf.length > 0
        ? wdf.map((item) => item.meaning).join(" ")
        : "Store entry, the restricted zone, and order release are separate. Nothing is released. The operator's order system is not connected.",
    ],
    [
      "08 Review results",
      formula
        ? `A formula is saved. Hours saved is not calculated. Evidence, verification, and completeness stay separate.`
        : "No hours formula is saved. Hours saved is not calculated. Evidence, verification, and completeness stay separate.",
    ],
  ];
  const board = h("article", "card stack");
  board.append(h("div", "kicker", "Owner journey"));
  board.append(
    h(
      "div",
      "title",
      "Eight stages. A recorded stage is not a certified one.",
    ),
  );
  for (const [title, body] of stages) {
    board.append(h("p", "", `${title}. ${body}`));
  }
  return board;
}

function siteReview(snapshot, seams) {
  const board = h("article", "card stack");
  board.append(h("div", "kicker", "02 Configure site"));
  board.append(h("div", "title", "Unresolved items stay pending"));
  const machines = snapshot.machines ?? [];
  if (machines.length === 0) {
    board.append(h("p", "", "No equipment is listed. That review is not done."));
  }
  for (const machine of machines) {
    board.append(
      h(
        "p",
        "",
        `${machine.name}: listed. Status ${machine.status}. Not verified by a technician.`,
      ),
    );
  }
  const seamLines = Array.isArray(seams?.seams) ? seams.seams : [];
  const door = seamLines.find((item) => item.seam === "DOOR");
  board.append(
    h(
      "p",
      "",
      door
        ? `Door: ${door.meaning}`
        : "Door: not recorded. The lock has not moved.",
    ),
  );
  for (const item of seamLines.filter((row) => row.seam !== "DOOR")) {
    board.append(h("p", "", item.meaning));
  }
  board.append(
    h(
      "p",
      "",
      "Camera, cards, machines, phone, text, and payments are mocks. Each one is pending verification. A mock result is not an installed device.",
    ),
  );
  return board;
}

function clock(minute) {
  const hour24 = Math.floor(minute / 60);
  const min = String(minute % 60).padStart(2, "0");
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour = hour24 % 12 || 12;
  return `${hour}:${min} ${suffix}`;
}

function policySummary(snapshot, decisions, seams) {
  const settings = snapshot.settings ?? {};
  const hours =
    settings.hoursEnabled &&
    typeof settings.openMinute === "number" &&
    typeof settings.closeMinute === "number"
      ? `${clock(settings.openMinute)}–${clock(settings.closeMinute)}`
      : "Hours are not confirmed.";
  const cents = settings.creditLimitCents;
  const ceiling =
    typeof cents === "number" ? `$${(cents / 100).toFixed(2)}` : "Not set";
  const ack = decisions?.ackMinutes;
  const fallback = decisions?.fallbackMinutes;
  const seamLines = Array.isArray(seams?.seams) ? seams.seams : [];
  const wdf = seamLines.filter((item) => item.seam !== "DOOR");
  const wdfSet = wdf.some((item) => item.state && item.state !== "UNKNOWN");
  const board = h("article", "card stack");
  board.append(h("div", "kicker", "03 Set policy"));
  board.append(
    h("div", "title", "Written summary. Confirming it does not activate the store."),
  );
  board.append(h("p", "", `Hours: ${hours}. This is a setting, not a connected lock.`));
  board.append(
    h("p", "", `Refund ceiling: ${ceiling}. No money is sent from a saved ceiling.`),
  );
  board.append(
    h(
      "p",
      "",
      typeof ack === "number" && typeof fallback === "number"
        ? `Escalation: acknowledge within ${ack} minutes, fallback within ${fallback} minutes. No text is sent when a timer passes.`
        : "Escalation timers are not saved.",
    ),
  );
  board.append(
    h(
      "p",
      "",
      "Permissions: approve and decline stay with the person who opened the store, unless a backup approver email is saved on Decisions.",
    ),
  );
  board.append(
    h(
      "p",
      "",
      wdfSet
        ? "Wash-dry-fold terms: the three results are recorded separately. An order is not released from this summary."
        : "Wash-dry-fold terms: not set up. Nothing is released.",
    ),
  );
  return board;
}

function paint(snapshot, seams, decisions) {
  const open = snapshot.settings.openedForBusiness === true;
  document.querySelector("#lede").textContent = open
    ? "You opened this store. The providers are the mocks. A lock has not moved and no money has been sent."
    : "This store is not open. Opening it is your decision. A provider result cannot open it.";
  list.replaceChildren();
  list.append(journeyBoard(snapshot, seams, decisions));
  list.append(siteReview(snapshot, seams));
  list.append(policySummary(snapshot, decisions, seams));
  const stages = Array.isArray(snapshot.readiness) ? snapshot.readiness : [];
  if (stages.length > 0) {
    const board = h("article", "card stack");
    board.append(h("div", "kicker", "Five stages, in order"));
    board.append(h("div", "title", "Recorded is not certified"));
    for (const stage of stages) {
      board.append(
        h(
          "p",
          "",
          `${stage.order}. ${stage.stage}: ${stage.recorded ? "Recorded" : "Not recorded"}. ${stage.detail}`,
        ),
      );
    }
    list.append(board);
  }
  for (const [title, body] of rows) {
    const block = h("article", "card");
    block.append(h("div", "kicker", open ? "Open" : "Not open"));
    block.append(h("div", "title", title));
    block.append(h("p", "", body));
    list.append(block);
  }
  const decision = h("article", "card stack");
  decision.append(h("div", "kicker", "Your decision"));
  decision.append(h("div", "title", open ? "This store is open" : "Open this store"));
  decision.append(
    h(
      "p",
      "",
      "Only the person who opened the account can record this. It does not move a lock, send money, or certify a camera.",
    ),
  );
  const button = h("button", "primary", open ? "Close the store" : "Open the store");
  button.type = "button";
  const status = h("p", "fine", "");
  status.setAttribute("role", "status");
  button.addEventListener("click", () => {
    status.textContent = "";
    void api("/api/store/business", {
      method: "POST",
      body: JSON.stringify({ open: !open }),
    })
      .then(() => load())
      .catch((caught) => {
        status.textContent =
          caught.message === "NOT_OPERATOR"
            ? "Only the person who opened the account can open or close the store."
            : "That decision was not saved.";
      });
  });
  decision.append(button, status);
  list.append(decision);
}

async function load() {
  const [snapshot, seams, decisions] = await Promise.all([
    api("/api/store"),
    api("/api/seams"),
    api("/api/decisions"),
  ]);
  document.querySelector("#store-name").textContent = snapshot.store.name;
  paint(snapshot, seams, decisions);
}

void load();
