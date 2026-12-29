/* global FormData, document, location */
import {
  api,
  bindDeskNav,
  bindOffline,
  bindStoreSwitcher,
  currentScope,
  h,
  listen,
  workPanel,
} from "/web.js";

// Who is signed in, for the buttons on assigned work.
let me = { operator: false, principalId: null };

async function run(request) {
  await request();
  await load();
}

const list = document.querySelector("#list");
const facts = document.querySelector("#facts");
const error = document.querySelector("#error");
const done = document.querySelector("#done");
void bindStoreSwitcher();
void bindDeskNav();
bindOffline();

document.querySelector("#sign-out").addEventListener("click", async () => {
  await api("/api/session", { method: "DELETE" });
  location.href = "/sign-in";
});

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

function who(actor) {
  if (actor === "VIRTUAL_GM") return "Virtual manager";
  if (actor === "CUSTOMER_SERVICE") return "Customer Service";
  return "Owner";
}

async function note(situationId, text) {
  error.textContent = "";
  done.textContent = "";
  try {
    await api("/api/manager/notes", {
      method: "POST",
      body: JSON.stringify({ situationId, text }),
    });
    done.textContent = "Note kept. It does not verify the outcome.";
    await load();
  } catch (caught) {
    error.textContent = "The note was not kept.";
    void caught;
  }
}

async function acknowledge(situationId) {
  error.textContent = "";
  done.textContent = "";
  try {
    await api("/api/manager/acknowledge", {
      method: "POST",
      body: JSON.stringify({ situationId }),
    });
    done.textContent = "Seen. The outcome is still not verified.";
    await load();
  } catch (caught) {
    error.textContent = "That acknowledgement was not kept.";
    void caught;
  }
}

function render(store, notes) {
  document.querySelector("#store-name").textContent = store.store.name;
  const open = store.situations.filter((item) => item.status === "OPEN");
  const down = store.machines.filter(
    (machine) => machine.status === "UNAVAILABLE",
  );
  const counts = new Map();
  for (const item of open) {
    if (!item.machineId) continue;
    counts.set(item.machineId, (counts.get(item.machineId) ?? 0) + 1);
  }
  facts.replaceChildren();
  const lines = [
    `${open.length} open`,
    `${down.length} marked unavailable`,
    "Camera, card reader, door lock, and refund portal are simulated",
  ];
  for (const [machineId, count] of counts) {
    if (count < 2) continue;
    const name =
      store.machines.find((machine) => machine.id === machineId)?.name ??
      machineId;
    lines.push(`${name} is on ${count} open issues`);
  }
  for (const line of lines) facts.append(h("li", "", line));
  list.replaceChildren();
  const watch = h("article", "card stack");
  watch.append(h("div", "kicker", "Mock providers"));
  watch.append(h("div", "title", "What this desk can watch"));
  for (const line of [
    "Machine health uses the mock machine provider plus customer reports. A result of unknown is not a cycle. Nobody is sent and nothing is ordered.",
    "Service follow-through stays on the open report. An agreement is not a completed repair.",
    "Opening and closing uses the hours setting and the mock door provider. A requested door did not move the lock.",
    "Someone on site has no provider. That family stays unwitnessed.",
    "Cleaning is the wet-floor report. It stays one issue. Nobody is sent.",
    "Supplies have no provider. That family stays unwitnessed.",
    "Wash-dry-fold uses the mock provider. Unknown means no order was released and no deadline is stored.",
    "A commitment still open stays on that report. It is not a second issue. Nothing is verified.",
  ])
    watch.append(h("p", "detail", line));
  list.append(watch);
  if (open.length === 0) {
    list.append(
      h(
        "p",
        "lede",
        "No open issue. A clear list is not a verified store. The providers are the mocks, and activation is off.",
      ),
    );
    return;
  }
  for (const item of open) {
    const card = h("article", "card stack");
    const vgmLine =
      item.kind === "VGM_WATCH"
        ? item.vgm?.state === "AGREED"
          ? "Action recorded · verification pending"
          : item.vgm?.state === "WATCHING"
            ? "Keep watching · verification pending"
            : item.vgm?.state === "DECLINED"
              ? "Declined · still open · not verified"
              : "Shadow · proposed · verification pending"
        : item.machineName || item.source;
    card.append(h("div", "kicker", vgmLine));
    card.append(h("div", "title", item.title));
    if (item.customerName) {
      const named = item.customerPhoneLast4
        ? `${item.customerName} · number ending ${item.customerPhoneLast4}`
        : item.customerName;
      card.append(h("p", "detail", named));
    }
    card.append(h("p", "", item.reason));
    if (item.nextStep) card.append(h("p", "detail", item.nextStep));
    card.append(h("p", "when", ago(item.openedAt)));
    for (const entry of notes.filter((note) => note.situationId === item.id)) {
      card.append(h("p", "detail", `${who(entry.actor)}: ${entry.body}`));
    }
    if (item.customerPath) {
      const link = h("a", "hand", "Customer thread");
      link.href = item.customerPath;
      card.append(link);
    }
    // Work assigned to the signed-in person can be accepted and reported here.
    if (item.workOrder?.assignedTo) card.append(workPanel(item, me, run));
    const actions = h("div", "actions");
    const seen = h("button", "text-button", "I've seen this");
    seen.type = "button";
    seen.addEventListener("click", () => acknowledge(item.id));
    const form = document.createElement("form");
    form.className = "composer inline-note";
    const input = document.createElement("input");
    input.name = "text";
    input.type = "text";
    input.maxLength = 500;
    input.required = true;
    input.placeholder = "What you are following up";
    const noteLabel = document.createElement("label");
    noteLabel.append(document.createTextNode("Note for this desk"), input);
    const submit = h("button", "primary", "Keep a note");
    submit.type = "submit";
    form.append(noteLabel, submit);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = new FormData(form).get("text");
      if (typeof text === "string") void note(item.id, text);
    });
    actions.append(seen);
    card.append(actions, form);
    list.append(card);
  }
}

async function load() {
  const started = currentScope();
  try {
    const store = await api("/api/store");
    if (started !== currentScope()) return;
    const desk = await api("/api/follow");
    if (started !== currentScope()) return;
    try {
      const mine = await api("/api/session/desks");
      me = {
        operator: mine.accountKind === "OPERATOR",
        principalId: mine.principalId ?? null,
      };
    } catch (caught) {
      if (caught.message === "STALE") return;
      me = { operator: false, principalId: null };
    }
    if (started !== currentScope()) return;
    render(store, desk.items ?? []);
  } catch (caught) {
    if (caught.message === "STALE") return;
    throw caught;
  }
}

listen("/api/stream", () => {
  void load();
});
void load();
