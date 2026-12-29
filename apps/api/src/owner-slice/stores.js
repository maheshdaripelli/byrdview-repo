/* global document, FormData, location */
import { api, bindDeskNav, bindOffline, bindStoreSwitcher, h } from "/web.js";

const list = document.querySelector("#list");
void bindStoreSwitcher();
void bindDeskNav();
bindOffline();

document.querySelector("#sign-out").addEventListener("click", async () => {
  await api("/api/session", { method: "DELETE" });
  location.href = "/sign-in";
});

function fact(label, count) {
  return `${label}: ${count}.`;
}

function facts(store) {
  return [
    fact("Open reports waiting on you", store.waiting),
    fact("Virtual GM proposals waiting for a yes or no", store.proposals),
    fact(
      "Machines reported by more than one customer",
      store.sharedMachines,
    ),
    fact("Refund conversations repeating", store.refundRepeats),
    fact("Wet floor or lockout that came back", store.safetyRepeats),
  ];
}

function row(store) {
  const card = h("article", "card");
  card.append(h("div", "kicker", store.current ? "Open now" : store.city));
  card.append(h("div", "title", store.name));
  for (const fact of facts(store)) card.append(h("p", "", fact));
  const open = h("button", "text-button", "Open this store");
  open.type = "button";
  open.addEventListener("click", async () => {
    const next = await api("/api/session/store", {
      method: "POST",
      body: JSON.stringify({ locationId: store.id }),
    });
    location.href = next.next ?? "/";
  });
  card.append(open);
  return card;
}

const machineList = document.querySelector("#machines");
const retiredList = document.querySelector("#retired");
const addForm = document.querySelector("#add-machine");
const machineError = document.querySelector("#machine-error");
const machineDone = document.querySelector("#machine-done");
let operator = false;

const machineText = {
  NOT_OPERATOR: "Only the operator can change which machines the store has.",
  NAME_IN_USE: "That name is already on a machine here.",
  TOO_MANY: "This store is at its machine limit.",
  HAS_OPEN_WORK:
    "This machine has open reports. Close them with a reason first. Retiring does not close a report.",
  UNKNOWN_MACHINE: "That machine is not on this store any more.",
  BAD_SETTINGS:
    "Give a name of 2 to 80 characters, or a reason of 3 to 200 characters. A store keeps at least one machine.",
};

function when(iso) {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function signalLine(machine) {
  const latest = machine.latestSignal;
  if (!latest)
    return "No signal on record. That is not a healthy machine.";
  const what =
    latest.kind === "UP"
      ? "a completed cycle"
      : latest.kind === "DOWN"
        ? "down"
        : "a fault";
  return `Latest signal: ${what}, ${when(latest.at)}. ${latest.simulated ? "It is simulated. No real machine reported it." : "It is a mock or a hand entry, not a live machine feed."}`;
}

async function change(path, body) {
  machineError.textContent = "";
  if (machineDone) machineDone.textContent = "";
  try {
    await api(path, { method: "POST", body: JSON.stringify(body ?? {}) });
    await loadMachines();
    return true;
  } catch (caught) {
    machineError.textContent =
      machineText[caught.message] || "That change was not saved.";
    machineError.scrollIntoView({ block: "center" });
    return false;
  }
}

function machineRow(machine) {
  const card = h("article", "card stack");
  const held = machine.status === "UNAVAILABLE";
  card.append(
    h(
      "div",
      "kicker",
      `${machine.kind === "WASHER" ? "Washer" : "Dryer"} · ${held ? "Out of service on this desk" : "Shown as available"}`,
    ),
  );
  card.append(h("div", "title", machine.name));
  card.append(
    h(
      "p",
      "",
      `Faults on record in the last 7 days: ${machine.faults7d}. Open reports: ${machine.openWork}.`,
    ),
  );
  card.append(h("p", "detail", signalLine(machine)));
  if (held) {
    const back = h("button", "text-button", "Put back in service");
    back.type = "button";
    back.addEventListener("click", () => {
      void change(`/api/machines/${encodeURIComponent(machine.id)}/restore`);
    });
    card.append(back);
    card.append(
      h(
        "p",
        "fine",
        "Putting it back closes any out-of-service report on it. That is not a verified repair.",
      ),
    );
  }
  const reason = document.createElement("input");
  reason.type = "text";
  reason.maxLength = 200;
  reason.placeholder = "Reason, kept on the record";
  reason.setAttribute("aria-label", `Reason for ${machine.name}`);
  const actions = [];
  if (!held) {
    const hold = h("button", "text-button", "Take out of service");
    hold.type = "button";
    hold.addEventListener("click", () => {
      void change(`/api/machines/${encodeURIComponent(machine.id)}/hold`, {
        reason: reason.value,
      });
    });
    actions.push(hold);
  }
  if (operator) {
    const retire = h("button", "text-button", "Retire this machine");
    retire.type = "button";
    retire.addEventListener("click", () => {
      void change(`/api/machines/${encodeURIComponent(machine.id)}/retire`, {
        reason: reason.value,
      });
    });
    actions.push(retire);
  }
  if (actions.length > 0) card.append(reason, ...actions);
  if (operator) {
    const other = machine.kind === "WASHER" ? "DRYER" : "WASHER";
    const retype = h(
      "button",
      "text-button",
      `Change type to ${other === "WASHER" ? "washer" : "dryer"}`,
    );
    retype.type = "button";
    retype.addEventListener("click", () => {
      void change(`/api/machines/${encodeURIComponent(machine.id)}/kind`, {
        kind: other,
      });
    });
    card.append(retype);
  }
  return card;
}

function paintMachines(body) {
  if (!machineList || !retiredList) return;
  machineList.replaceChildren();
  retiredList.replaceChildren();
  for (const machine of body.machines ?? [])
    machineList.append(machineRow(machine));
  const retired = body.retired ?? [];
  if (retired.length > 0) {
    const card = h("article", "card stack");
    card.append(h("div", "kicker", "Retired"));
    card.append(h("div", "title", "Machines no longer at this store"));
    for (const machine of retired)
      card.append(
        h(
          "p",
          "",
          `${machine.name} · ${machine.kind === "WASHER" ? "washer" : "dryer"} · retired ${when(machine.retiredAt)} · ${machine.retiredReason || "no reason recorded"}`,
        ),
      );
    card.append(
      h(
        "p",
        "fine",
        "Their reports and signals stay on record. A retired machine cannot be reported by a customer.",
      ),
    );
    retiredList.append(card);
  }
  if (addForm) addForm.hidden = !operator;
}

async function loadMachines() {
  paintMachines(await api("/api/machines"));
}

if (addForm)
  addForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(addForm);
    void change("/api/machines", {
      name: data.get("name"),
      kind: data.get("kind"),
    }).then((saved) => {
      if (!saved) return;
      addForm.reset();
      machineDone.textContent =
        "Added. It is on the customer page now. It is not connected to anything.";
    });
  });

api("/api/session/desks")
  .then((mine) => {
    operator = mine.accountKind === "OPERATOR";
  })
  .catch(() => {})
  .then(loadMachines)
  .catch(() => {
    if (machineError)
      machineError.textContent = "The machine list did not load.";
  });

api("/api/stores/portfolio").then((body) => {
  const stores = Array.isArray(body.stores) ? body.stores : [];
  if (!list) return;
  if (stores.length === 0) {
    list.append(h("p", "", "No store is open for this sign-in."));
    return;
  }
  for (const store of stores) list.append(row(store));
});
