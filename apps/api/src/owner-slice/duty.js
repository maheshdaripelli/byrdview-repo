/* global document, FormData */
import {
  api,
  bindSignOut,
  briefBlock,
  clear,
  currentScope,
  h,
  listen,
  workPanel,
} from "/web.js";

bindSignOut();
const status = document.querySelector("#status");
const urgent = document.querySelector("#urgent");
const machines = document.querySelector("#machines");
const machineCards = document.querySelector("#machine-cards");
const machineNames = document.querySelector("#machine-names");
const nameError = document.querySelector("#name-error");
const door = document.querySelector("#door");
const quiet = document.querySelector("#quiet");
const quietBody = document.querySelector("#quiet-body");
const quietSummary = document.querySelector("#quiet-summary");
let busy = false;
let last = "";
// Who is signed in, for the buttons on assigned work.
let me = { operator: false, principalId: null };

function clockTime(minute) {
  const hour24 = Math.floor(minute / 60);
  const min = String(minute % 60).padStart(2, "0");
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour = hour24 % 12 || 12;
  return `${hour}:${min} ${suffix}`;
}

function customerLine(situation) {
  if (!situation.customerName) return "";
  return situation.customerPhoneLast4
    ? `${situation.customerName} · number ending ${situation.customerPhoneLast4}`
    : situation.customerName;
}

function ago(iso) {
  const minutes = Math.max(
    0,
    Math.round((Date.now() - new Date(iso).getTime()) / 60000),
  );
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return `${Math.round(hours / 24)} days ago`;
}

function steps(list) {
  const ordered = h("ol", "steps");
  for (const step of list ?? []) ordered.append(h("li", "", step));
  return ordered;
}

async function act(run) {
  busy = true;
  try {
    await run();
    last = "";
  } finally {
    busy = false;
  }
  await load();
}

function vgmKicker(situation) {
  if (situation.vgm?.state === "AGREED")
    return "Action recorded · verification pending";
  if (situation.vgm?.state === "WATCHING")
    return "Keep watching · verification pending";
  if (situation.vgm?.state === "DECLINED")
    return "Declined · still open · not verified";
  return "Shadow · proposed · verification pending";
}

function ownerCard(situation, notes, operator) {
  const card = h("article", "urgent owner");
  const vgmWatch = situation.kind === "VGM_WATCH";
  const pending = situation.packet?.state === "PENDING";
  card.append(
    h(
      "div",
      "kicker",
      vgmWatch
        ? vgmKicker(situation)
        : pending
          ? `Needs you · ${situation.priority ?? "P3"} · pending decision`
          : `Needs you · ${situation.priority ?? "P3"}`,
    ),
  );
  card.append(h("div", "title", situation.title));
  const customer = customerLine(situation);
  if (customer) card.append(h("p", "detail", customer));
  if (vgmWatch) {
    const seen = situation.steps?.[0] ?? "The record above is what was already seen.";
    const recommend =
      situation.steps?.[1] ??
      situation.vgm?.agreeLabel ??
      "A person decides the next step.";
    card.append(h("p", "detail", `What happened: ${situation.title}`));
    card.append(h("p", "detail", `Why it matters: ${situation.reason}`));
    card.append(h("p", "detail", `Already seen: ${seen}`));
    card.append(h("p", "detail", `Recommendation: ${recommend}`));
    card.append(
      h(
        "p",
        "detail",
        situation.vgm?.state === "AGREED"
          ? "The decision on record is agree. The notes below say who made it. It did not send anyone, move a lock, send money, or verify a repair. No new report is not proof this is fixed."
          : situation.vgm?.state === "DECLINED"
            ? "The decision on record is decline. Nobody was sent and nothing is verified."
            : "Your decision: agree, keep watching, or decline. None of these sends anyone, moves a lock, sends money, or verifies a repair. No new report is not proof this is fixed.",
      ),
    );
    if (situation.machineName)
      card.append(
        h(
          "p",
          "detail",
          `${situation.machineName} stays one issue. A later fault on this machine stays on this card.`,
        ),
      );
    if (situation.vgm?.state === "WATCHING" && situation.vgm.watchUntil)
      card.append(
        h(
          "p",
          "detail",
          `Asked again after ${situation.vgm.watchUntil}, or if it happens again. Silence is not proof.`,
        ),
      );
  } else {
    card.append(h("p", "detail", situation.reason));
    if (situation.nextStep) card.append(h("p", "detail", situation.nextStep));
  }
  if (situation.priority === "P0" || situation.priority === "P1") {
    card.append(
      h(
        "p",
        "detail",
        "Urgent texts for this case name the store, what happened, and the case. They are recorded as not sent. Acknowledging stops the ladder. Quiet hours do not remove a P0 or P1 record.",
      ),
    );
  }
  const camera = situation.source === "CAMERA";
  if (!vgmWatch)
    card.append(
      h(
        "p",
        "detail",
        camera
          ? "Shown on this desk only. No call or text was sent. No money is sent and the lock does not move. I've seen this is not acceptance. No deadline is saved. Nothing is verified."
          : situation.packet
            ? `What happened: ${situation.packet.happened} Impact: ${situation.packet.impact} What FreeByrd did: ${situation.packet.did} Unknowns: ${situation.packet.unknowns} Options: ${situation.packet.options} Deadline: ${situation.packet.deadline}. If nobody responds: ${situation.packet.ifNoResponse} Decision status: ${situation.packet.state}.`
            : "What is known is this report. What is unknown is whether anything failed. If nobody approves, the report stays open. No money is sent and the lock does not move. I've seen this is not acceptance. No deadline is saved. Nothing is verified.",
      ),
    );
  card.append(workPanel(situation, me, act));
  if (situation.workOrder) {
    card.append(
      h(
        "p",
        "detail",
        situation.workOrder.assignedTo
          ? `${situation.workOrder.verifiedAt ? `A person recorded a check at ${situation.workOrder.verifiedAt}.` : "Nobody has recorded a check by hand."} An assignment does not complete this case.`
          : `Work order ${situation.workOrder.state}. ${situation.workOrder.detail} ${situation.workOrder.fallback ?? ""} ${situation.workOrder.verifiedAt ? `A check was recorded at ${situation.workOrder.verifiedAt}.` : "Nobody has recorded a check."} A work order does not complete this case.`,
      ),
    );
    if (operator) {
      const verify = h("button", "text-button", "Record a check");
      verify.type = "button";
      verify.addEventListener("click", () =>
        act(() =>
          api(`/api/situations/${situation.id}/verify`, { method: "POST" }),
        ),
      );
      card.append(verify);
    }
  }
  if (situation.journey) {
    card.append(
      h(
        "p",
        "detail",
        `Work order: ${situation.journey.unit}. The customer report is stored. The verified fact is empty. Result: unknown. Delivery was not sent.`,
      ),
    );
  }
  if (notes.some((note) => note.kind === "AUTHORIZED")) {
    card.append(
      h(
        "p",
        "detail",
        "This agreement is still open on this report. It is not a second issue. Nothing was sent and nothing is verified.",
      ),
    );
  }
  card.append(h("p", "when", ago(situation.openedAt)));
  card.append(steps(situation.steps));
  appendNotes(card, notes);
  const actions = h("div", "actions");
  const seen = h("button", "text-button", "I've seen this");
  seen.type = "button";
  seen.addEventListener("click", () =>
    act(() =>
      api(`/api/situations/${situation.id}/acknowledge`, { method: "POST" }),
    ),
  );
  const paths = camera
    ? [["look", "I will look"]]
    : [
        ["look", "I will look"],
        ["credit", "I will credit them in the payment system"],
        ["service", "I will have someone service the machine"],
      ];
  const pathButtons = paths.map(([path, label]) => {
    const button = h("button", "text-button", label);
    button.type = "button";
    button.addEventListener("click", () =>
      act(() =>
        api(`/api/situations/${situation.id}/decision`, {
          method: "POST",
          body: JSON.stringify({ decision: "approve", path }),
        }),
      ),
    );
    return button;
  });
  const watch = h("button", "text-button", "Keep watching");
  watch.type = "button";
  watch.addEventListener("click", () =>
    act(() =>
      api(`/api/situations/${situation.id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision: "watch" }),
      }),
    ),
  );
  const decline = h("button", "text-button", "Decline");
  decline.type = "button";
  decline.addEventListener("click", () =>
    act(() =>
      api(`/api/situations/${situation.id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision: "decline" }),
      }),
    ),
  );
  const agree = h(
    "button",
    "text-button",
    situation.vgm?.agreeLabel ?? "Agree",
  );
  agree.type = "button";
  agree.addEventListener("click", () =>
    act(() =>
      api(`/api/situations/${situation.id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision: "approve", path: "vgm" }),
      }),
    ),
  );
  const watchUntil = situation.vgm?.watchUntil
    ? new Date(situation.vgm.watchUntil).getTime()
    : 0;
  const askAgain =
    situation.vgm?.state === "PROPOSED" ||
    (situation.vgm?.state === "WATCHING" && watchUntil <= Date.now());
  if (!vgmWatch) actions.append(seen);
  if (operator && vgmWatch && askAgain)
    actions.append(agree, watch, decline);
  else if (operator && !vgmWatch) actions.append(...pathButtons, decline);
  actions.append(closeControl(situation.id, "primary"));
  if (situation.customerPath) actions.append(transcriptButton(situation.id));
  card.append(actions);
  if (operator) {
    card.append(correctionForm(situation.id));
    card.append(evidenceForm(situation.id));
  }
  card.append(
    h(
      "p",
      "detail",
      "Taking it off this desk does not verify a repair or a refund.",
    ),
  );
  return card;
}

function managerCard(situation, notes, linkedAbove) {
  const card = h("article", "urgent manager");
  card.append(h("div", "kicker", "Customer thread"));
  card.append(h("div", "title", situation.title));
  const customer = customerLine(situation);
  if (customer) card.append(h("p", "detail", customer));
  card.append(h("p", "detail", situation.reason));
  if (situation.nextStep) card.append(h("p", "detail", situation.nextStep));
  card.append(h("p", "when", ago(situation.openedAt)));
  appendNotes(card, notes);
  const actions = h("div", "actions");
  const seen = h("button", "text-button", "I've seen this");
  seen.type = "button";
  seen.addEventListener("click", () =>
    act(() =>
      api(`/api/situations/${situation.id}/acknowledge`, { method: "POST" }),
    ),
  );
  actions.append(seen);
  if (situation.customerPath && !linkedAbove) {
    const link = h("a", "hand", "Open the customer thread");
    link.href = situation.customerPath;
    actions.append(link, transcriptButton(situation.id));
  }
  actions.append(closeControl(situation.id, "text-button"));
  card.append(actions);
  return card;
}

function transcriptButton(situationId) {
  const read = h("button", "text-button", "Read the conversation");
  read.type = "button";
  const transcript = h("div");
  read.addEventListener("click", async () => {
    const talk = await api(`/api/desk/talk/${situationId}`);
    clear(transcript);
    for (const message of talk.messages) {
      const line = h("p", "detail");
      const who =
        message.speaker === "CUSTOMER"
          ? "Customer"
          : message.speaker === "OWNER"
            ? "Store"
            : message.speaker === "CUSTOMER_SERVICE"
              ? "Customer Service"
              : "Virtual manager";
      line.textContent = `${who}: ${message.body}`;
      transcript.append(line);
    }
  });
  const wrap = h("div");
  wrap.append(read, transcript);
  return wrap;
}

function correctionForm(situationId) {
  const form = document.createElement("form");
  form.className = "inline-note";
  const input = document.createElement("input");
  input.name = "text";
  input.required = true;
  input.maxLength = 400;
  input.placeholder = "What should be corrected";
  const label = document.createElement("label");
  label.append(document.createTextNode("Written correction"), input);
  const button = h("button", "text-button", "Save the correction");
  button.type = "submit";
  form.append(label, button);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = new FormData(form).get("text");
    if (typeof text !== "string" || !text.trim()) return;
    void act(() =>
      api(`/api/situations/${situationId}/correction`, {
        method: "POST",
        body: JSON.stringify({ text: text.trim() }),
      }),
    );
  });
  return form;
}

function evidenceForm(situationId) {
  const form = document.createElement("form");
  form.className = "inline-note";
  const select = document.createElement("select");
  select.name = "kind";
  for (const [value, label] of [
    ["photo", "Photo"],
    ["receipt", "Receipt"],
    ["video", "Short video"],
  ]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    select.append(option);
  }
  const label = document.createElement("label");
  label.append(document.createTextNode("Evidence note"), select);
  const button = h("button", "text-button", "Note it, not scanned");
  button.type = "submit";
  form.append(label, button);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const kind = new FormData(form).get("kind");
    if (typeof kind !== "string") return;
    void act(() =>
      api(`/api/situations/${situationId}/evidence`, {
        method: "POST",
        body: JSON.stringify({ kind }),
      }),
    );
  });
  return form;
}

function closeControl(situationId, buttonClass) {
  const form = document.createElement("form");
  form.className = "inline-note";
  const input = document.createElement("input");
  input.name = "reason";
  input.required = true;
  input.maxLength = 200;
  input.placeholder = "The customer will see this";
  const label = document.createElement("label");
  label.append(document.createTextNode("Why this is leaving the desk"), input);
  const button = h("button", buttonClass, "Take it off this desk");
  button.type = "submit";
  form.append(label, button);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const reason = new FormData(form).get("reason");
    if (typeof reason !== "string" || !reason.trim()) return;
    void act(() =>
      api(`/api/situations/${situationId}/close`, {
        method: "POST",
        body: JSON.stringify({ reason: reason.trim() }),
      }),
    );
  });
  return form;
}

function nameRow(machine) {
  const form = document.createElement("form");
  form.className = "name-row";
  const input = document.createElement("input");
  input.name = "name";
  input.required = true;
  input.minLength = 2;
  input.maxLength = 80;
  input.value = machine.name;
  input.setAttribute("aria-label", `Name for ${machine.name}`);
  const button = h("button", "text-button", "Save name");
  button.type = "submit";
  form.append(input, button);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const entered = new FormData(form).get("name");
    if (typeof entered !== "string" || entered.trim() === machine.name) return;
    void (async () => {
      try {
        await act(() =>
          api(`/api/machines/${machine.id}/name`, {
            method: "POST",
            body: JSON.stringify({ name: entered.trim() }),
          }),
        );
      } catch (caught) {
        if (!nameError) return;
        nameError.textContent =
          caught.message === "NAME_IN_USE"
            ? "That name is already on a machine here."
            : "That name was not saved. Use 2 to 80 characters.";
      }
    })();
  });
  return form;
}

function machineCard(machine, openReports) {
  const card = h("article", "card machine-card");
  card.append(h("div", "kicker", "Needs you · suspected"));
  card.append(h("div", "title", machine.name));
  const count = openReports.length;
  card.append(
    h("p", "detail", count === 1 ? "1 open report" : `${count} open reports`),
  );
  const week = machine.weekReports ?? count;
  card.append(
    h(
      "p",
      "detail",
      week === 1
        ? "1 open report in the last 7 days. Suspected, not a verified failure."
        : `${week} open reports in the last 7 days. Suspected, not a verified failure.`,
    ),
  );
  card.append(
    h(
      "p",
      "detail",
      "Suspected out of service — pending review. More than one customer reported this machine. Each report stays its own thread. That is not a verified failure.",
    ),
  );
  const links = h("div", "actions");
  for (const situation of openReports) {
    if (!situation.customerPath) continue;
    const who = customerLine(situation) || situation.title;
    const link = h("a", "hand", `Open thread · ${who}`);
    link.href = situation.customerPath;
    links.append(link);
  }
  card.append(links);
  return card;
}

function minuteField(minute) {
  if (typeof minute !== "number") return "";
  const hour = String(Math.floor(minute / 60)).padStart(2, "0");
  const min = String(minute % 60).padStart(2, "0");
  return `${hour}:${min}`;
}

function renderNotices(store) {
  const block = document.querySelector("#notices");
  if (!block) return;
  clear(block);
  block.append(h("h2", "", "Notices"));
  block.append(
    h(
      "p",
      "detail",
      "No text or email is sent. Delivery: not sent. Quiet hours are saved for when a message provider exists.",
    ),
  );
  const form = document.createElement("form");
  form.className = "name-row";
  const start = document.createElement("input");
  start.type = "time";
  start.name = "quietStart";
  start.required = true;
  start.value = minuteField(store.settings.quietStartMinute) || "22:00";
  start.setAttribute("aria-label", "Quiet hours start");
  const end = document.createElement("input");
  end.type = "time";
  end.name = "quietEnd";
  end.required = true;
  end.value = minuteField(store.settings.quietEndMinute) || "07:00";
  end.setAttribute("aria-label", "Quiet hours end");
  const save = h("button", "text-button", "Save quiet hours");
  save.type = "submit";
  form.append(start, end, save);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const [startHour, startMinute] = start.value.split(":").map(Number);
    const [endHour, endMinute] = end.value.split(":").map(Number);
    void act(() =>
      api("/api/settings", {
        method: "POST",
        body: JSON.stringify({
          quietStartMinute: startHour * 60 + startMinute,
          quietEndMinute: endHour * 60 + endMinute,
        }),
      }),
    );
  });
  block.append(form);
  if (
    typeof store.settings.quietStartMinute === "number" &&
    typeof store.settings.quietEndMinute === "number"
  ) {
    block.append(
      h(
        "p",
        "detail",
        `Quiet hours ${clockTime(store.settings.quietStartMinute)}–${clockTime(store.settings.quietEndMinute)}. No message is sent.`,
      ),
    );
  }
  const locked = document.createElement("ul");
  for (const line of [
    "Someone cannot get in. Locked on.",
    "A refund request. Locked on.",
    "A machine reported by more than one customer. Locked on.",
  ]) {
    const item = document.createElement("li");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = true;
    box.disabled = true;
    item.append(box, document.createTextNode(` ${line}`));
    locked.append(item);
  }
  block.append(locked);
}

function mini(title, body, when) {
  const card = h("article", "card mini");
  card.append(h("div", "title", title));
  if (body) card.append(h("p", "detail", body));
  if (when) card.append(h("p", "when", when));
  return card;
}

function appendNotes(card, notes) {
  for (const note of notes) {
    const line = h("p", "detail");
    const who =
      note.actor === "VIRTUAL_GM"
        ? "Virtual manager"
        : note.actor === "CUSTOMER_SERVICE"
          ? "Customer Service"
          : "Owner";
    line.textContent = `${who}: ${note.body}`;
    card.append(line);
  }
}

function paintBrief(store, daily, operator) {
  const brief = document.querySelector("#brief");
  if (!brief) return;
  const morning = store.morning;
  clear(brief);
  if (!morning) {
    brief.hidden = true;
    return;
  }
  brief.hidden = false;
  brief.append(briefBlock(daily, operator, act));
  brief.append(h("div", "kicker", "This morning"));
  brief.append(h("h2", "", "Exceptions"));
  brief.append(
    h(
      "p",
      "",
      `${morning.openIssues} open. ${morning.newSinceYesterday} opened since yesterday. ${morning.watching} on a watch.`,
    ),
  );
  brief.append(h("p", "detail", morning.signalNote));
  if (morning.staleMachines?.length)
    brief.append(
      h(
        "p",
        "detail",
        `No recent signal: ${morning.staleMachines.join(", ")}. That is not healthy and not broken.`,
      ),
    );
  brief.append(
    h(
      "p",
      "detail",
      "Camera, cards, machines, phone, text, and payments are mocks. A quiet page is not a calm store.",
    ),
  );
  if (morning.pulseDue)
    brief.append(
      h(
        "p",
        "detail",
        "A weekly question is waiting on the scorecard. It asks how often you checked. It is not a mental-load score.",
      ),
    );
}

function render(store, notes, operator, storeCount, daily) {
  document.querySelector("#store-name").textContent = store.store.name;
  paintBrief(store, daily, operator);
  document.title = `${store.store.name} — FreeByrd`;
  const open = store.situations.filter((item) => item.status === "OPEN");
  const rank = { P0: 0, P1: 1, P2: 2, P3: 3 };
  const needs = open
    .filter(
      (item) => item.route === "OWNER" || item.packet?.state === "PENDING",
    )
    .sort((a, b) => (rank[a.priority] ?? 9) - (rank[b.priority] ?? 9));
  const sharedMachines = new Set(
    store.machines
      .filter((machine) => (machine.reporters ?? 0) >= 2)
      .map((machine) => machine.id),
  );
  const talking = open.filter((item) => item.route === "MANAGER");
  const handled = open.filter((item) => item.route === "SELF");
  const closed = store.situations.filter((item) => item.status === "CLOSED");
  const down = store.machines.filter(
    (machine) => machine.status === "UNAVAILABLE",
  );

  clear(status);
  const help = document.querySelector("#help-line");
  clear(help);
  if (store.store.slug) {
    const link = h("a", "", "Customer help page");
    link.href = `/s/${store.store.publicId || store.store.slug}`;
    help.append(link);
    help.append(
      document.createTextNode(
        " · Card readers and refunds are simulated. The camera and door connect through Rhombus when configured.",
      ),
    );
  }
  for (const check of store.returnChecks ?? []) {
    help.append(
      h(
        "p",
        "detail",
        `No text was sent. Test code ${check.code} for a number ending ${check.phoneLast4}. The customer page shows the same code.`,
      ),
    );
  }
  status.className = "status unverified";
  if (needs.length) {
    status.className = "status now";
    status.append(h("div", "kicker", "Needs you"));
    status.append(
      h(
        "h1",
        "",
        needs.length === 1
          ? "One thing cannot wait."
          : `${needs.length} things cannot wait.`,
      ),
    );
    status.append(
      h(
        "p",
        "",
        "Safety, money above the limit, and anything you kept for yourself land here. Seeing it is not a verified outcome.",
      ),
    );
  } else if (talking.length) {
    status.className = "status talk";
    status.append(h("div", "kicker", "With a customer"));
    status.append(
      h(
        "h1",
        "",
        talking.length === 1
          ? "One customer thread is open."
          : `${talking.length} customer threads are open.`,
      ),
    );
    status.append(
      h("p", "", "A reply is not a fix. A refund request is not a refund."),
    );
  } else if (down.length || handled.length) {
    status.append(h("div", "kicker", "On this desk"));
    status.append(
      h(
        "h1",
        "",
        down.length
          ? "A machine is marked unavailable here."
          : "The desk recorded a step.",
      ),
    );
    status.append(
      h(
        "p",
        "",
        "That mark is not a verified repair, and the store is not proven quiet.",
      ),
    );
  } else {
    status.append(h("div", "kicker", "Desk"));
    status.append(
      h(
        "h1",
        "",
        "Nothing is waiting. Freshness is this page load. The providers are the mocks, so this is not a verified calm store.",
      ),
    );
  }
  const coverage = h(
    "p",
    "fine",
    store.settings.openedForBusiness
      ? "You opened this store. Coverage is partial because the providers are the mocks. The store is not calm. A lock has not moved and no money has been sent."
      : "This store is not open. Coverage is partial because the providers are the mocks. The store is not calm.",
  );
  coverage.id = "coverage";
  status.append(coverage);
  const nextStep = needs.length
    ? "Next step: you. The owner decides. Seeing the card is not the outcome."
    : talking.length
      ? "Next step: Customer Service holds the thread. A reply is not a fix."
      : "Next step: nobody. The Virtual GM can propose. It does not close the case.";
  status.append(h("p", "fine", nextStep));
  if (storeCount > 1) {
    const portfolio = h("p", "fine");
    portfolio.id = "portfolio";
    portfolio.append(
      `You can open ${storeCount} stores. Each one opens only when you record that decision. `,
    );
    const allStores = h("a", "", "All stores");
    allStores.href = "/stores";
    portfolio.append(allStores);
    status.append(portfolio);
  }
  clear(urgent);
  for (const situation of needs)
    urgent.append(
      ownerCard(situation, notesFor(notes, situation.id), operator),
    );
  for (const situation of talking)
    urgent.append(
      managerCard(
        situation,
        notesFor(notes, situation.id),
        sharedMachines.has(situation.machineId),
      ),
    );

  clear(machines);
  clear(machineCards);
  if (machineNames) clear(machineNames);
  if (nameError) nameError.textContent = "";
  const ordered = [...store.machines].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const machine of ordered) {
    const openReports = open.filter((item) => item.machineId === machine.id);
    const shared = (machine.reporters ?? 0) >= 2;
    if (shared) machineCards.append(machineCard(machine, openReports));
    if (machine.status === "AVAILABLE") {
      if (!shared) machines.append(h("span", "pill", machine.name));
    } else {
      const button = h("button", "pill down", `${machine.name} · out`);
      button.type = "button";
      button.addEventListener("click", () =>
        act(() =>
          api(`/api/machines/${machine.id}/restore`, { method: "POST" }),
        ),
      );
      machines.append(button);
    }
    machineNames?.append(nameRow(machine));
  }

  clear(door);
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = store.settings.storeOpen;
  if (store.settings.hoursEnabled) input.disabled = true;
  input.addEventListener("change", () =>
    act(() =>
      api("/api/settings", {
        method: "POST",
        body: JSON.stringify({ storeOpen: input.checked }),
      }),
    ),
  );
  const label = h("label", "switch");
  const hours = store.settings;
  const hoursText =
    typeof hours.openMinute === "number" &&
    typeof hours.closeMinute === "number"
      ? `Hours ${clockTime(hours.openMinute)}–${clockTime(hours.closeMinute)}`
      : "";
  label.append(
    input,
    document.createTextNode(
      hours.hoursEnabled
        ? hours.storeOpen
          ? `Open on the hours setting. ${hoursText}`
          : `Closed on the hours setting. ${hoursText}`
        : store.settings.storeOpen
          ? "Open all day until closing hours are set. The door lock is not connected."
          : "Hours setting: closed. The door lock is not connected.",
    ),
  );
  door.append(label);
  if (hoursText && !hours.hoursEnabled) {
    const follow = h("button", "text-button", "Follow store hours");
    follow.type = "button";
    follow.addEventListener("click", () =>
      act(() =>
        api("/api/settings", {
          method: "POST",
          body: JSON.stringify({ hoursEnabled: true }),
        }),
      ),
    );
    door.append(follow);
  }
  if (hours.hoursEnabled) {
    const stop = h("button", "text-button", "Stop following store hours");
    stop.type = "button";
    stop.addEventListener("click", () =>
      act(() =>
        api("/api/settings", {
          method: "POST",
          body: JSON.stringify({ hoursEnabled: false }),
        }),
      ),
    );
    door.append(stop);
    door.append(
      h(
        "p",
        "fine",
        "The open switch does not stop the schedule. Stop following store hours does.",
      ),
    );
  }
  renderNotices(store);

  const value = document.querySelector("#value");
  if (value) {
    clear(value);
    const refunds = notes.filter(
      (note) => note.kind === "REFUND_REQUESTED",
    ).length;
    value.append(h("h2", "", "This store"));
    value.append(
      h(
        "p",
        "detail",
        `${open.length} open. ${refunds} refund request${refunds === 1 ? "" : "s"} recorded, none sent. Hours saved are not shown, because no formula is approved.`,
      ),
    );
    value.append(
      h(
        "p",
        "detail",
        "Setup is recorded. Verification is pending. Activation is off. This build is a simulation, not a release.",
      ),
    );
  }

  const wasOpen = quiet.open;
  const extra = store.setAside.length + handled.length + closed.length;
  quietSummary.textContent = extra
    ? `Also on the floor · ${extra}`
    : "Nothing else is open";
  clear(quietBody);
  if (store.setAside.length) {
    quietBody.append(h("h2", "", "Waiting"));
    for (const notice of store.setAside)
      quietBody.append(mini(notice.title, notice.reason, ago(notice.at)));
  }
  if (handled.length) {
    quietBody.append(h("h2", "", "Handled here"));
    for (const situation of handled)
      quietBody.append(
        mini(situation.title, situation.reason, ago(situation.openedAt)),
      );
  }
  if (closed.length) {
    quietBody.append(h("h2", "", "Off this desk"));
    for (const situation of closed.slice(0, 8)) {
      const card = mini(
        situation.title,
        situation.resolutionNote || situation.reason,
        ago(situation.closedAt || situation.openedAt),
      );
      const back = h("button", "text-button", "Put it back on the desk");
      back.type = "button";
      back.addEventListener("click", () =>
        act(() =>
          api(`/api/situations/${situation.id}/reopen`, { method: "POST" }),
        ),
      );
      card.append(back);
      quietBody.append(card);
    }
    if (closed.length > 8 || (store.closedOlder ?? 0) > 0) {
      quietBody.append(
        h(
          "p",
          "detail",
          "Older closed reports stay in the record. This list shows the latest ones.",
        ),
      );
    }
  }
  quiet.open = wasOpen || needs.length === 0;
}

function notesFor(notes, situationId) {
  return notes.filter((note) => note.situationId === situationId);
}

async function load() {
  if (busy) return;
  const started = currentScope();
  let store;
  try {
    store = await api("/api/store");
  } catch (caught) {
    if (caught.message === "STALE") return;
    throw caught;
  }
  if (started !== currentScope()) return;
  let notes;
  try {
    notes = (await api("/api/follow")).items ?? [];
  } catch (error) {
    if (error.message === "STALE") return;
    notes = [];
    void error;
  }
  if (started !== currentScope()) return;
  let operator;
  try {
    const mine = await api("/api/session/desks");
    if (started !== currentScope()) return;
    operator = mine.accountKind === "OPERATOR";
    me = { operator, principalId: mine.principalId ?? null };
  } catch (caught) {
    if (caught.message === "STALE") return;
    operator = false;
    me = { operator: false, principalId: null };
  }
  let daily = null;
  try {
    daily = await api("/api/brief");
    if (started !== currentScope()) return;
  } catch (caught) {
    if (caught.message === "STALE") return;
    daily = null;
  }
  let storeCount = 1;
  try {
    const mine = await api("/api/stores/mine");
    if (started !== currentScope()) return;
    if (Array.isArray(mine.stores) && mine.stores.length > 0)
      storeCount = mine.stores.length;
  } catch (caught) {
    if (caught.message === "STALE") return;
  }
  const text = JSON.stringify({ store, notes, operator, storeCount, daily });
  if (text === last) return;
  last = text;
  render(store, notes, operator, storeCount, daily);
}

listen("/api/stream", () => {
  void load();
});
void load();
