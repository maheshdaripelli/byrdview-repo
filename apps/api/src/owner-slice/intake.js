/* global document */
import { api, bindSignOut, chip, clear, h, steps } from "/web.js";

bindSignOut();
const scenario = document.querySelector("#scenario");
const machineWrap = document.querySelector("#machine-wrap");
const machine = document.querySelector("#machine");
const subjectWrap = document.querySelector("#subject-wrap");
const subject = document.querySelector("#subject");
const result = document.querySelector("#result");
const error = document.querySelector("#error");
const builtins = [
  ["card", "Card used, machine did not start", "MACHINE", "CARD_NO_START", ""],
  ["start", "Machine will not start", "MACHINE", "WILL_NOT_START", ""],
  ["flicker", "Card reader flickers", "MACHINE", "READER_FLICKER", ""],
  ["bag", "Wash-and-fold bag with no order", "POS", "UNMATCHED_BAG", "B12"],
];

function selected() {
  return JSON.parse(scenario.selectedOptions[0].dataset.event);
}

function syncFields() {
  const event = selected();
  const needsMachine = event.source === "MACHINE";
  machineWrap.hidden = !needsMachine;
  subjectWrap.hidden = needsMachine || event.subject !== "";
  if (!needsMachine && event.subject === "") subject.value = "store";
}

scenario.addEventListener("change", syncFields);

document.querySelector("#form").addEventListener("submit", async (event) => {
  event.preventDefault();
  error.textContent = "";
  const choice = selected();
  const subjectValue =
    choice.source === "MACHINE"
      ? machine.value
      : choice.subject || subject.value;
  try {
    const body = await api("/api/events", {
      method: "POST",
      body: JSON.stringify({
        source: choice.source,
        kind: choice.kind,
        subject: subjectValue,
      }),
    });
    clear(result);
    result.hidden = false;
    const item = body.situation ?? body.notice;
    result.append(chip(body.route));
    result.append(h("h2", "title", item?.title ?? "Received"));
    result.append(
      h(
        "p",
        "detail",
        body.created
          ? "This is a new alert."
          : "This repeat was dropped. The open item is unchanged.",
      ),
    );
    if (item?.reason) result.append(h("p", "detail", item.reason));
    if (item?.steps) result.append(steps(item.steps));
    if (item?.customerPath) {
      const link = h("a", "", "Open the customer conversation");
      link.href = item.customerPath;
      result.append(link);
    }
  } catch (caught) {
    error.textContent =
      caught.message === "EVENT_INTAKE_REQUIRED"
        ? "Practice alerts are closed. They do not enter Event intake. Camera events come from the real camera over its webhook."
        : caught.message === "UNKNOWN_MACHINE"
          ? "Pick a machine at this store."
          : "The alert was not accepted.";
  }
});

const [catalog, store] = await Promise.all([
  api("/api/catalog"),
  api("/api/store"),
]);
document.querySelector("#store-name").textContent = store.store.name;
for (const [id, label, source, kind, fixed] of builtins) {
  const option = h("option", "", label);
  option.value = id;
  option.dataset.event = JSON.stringify({ source, kind, subject: fixed });
  scenario.append(option);
}
for (const problem of catalog.filter((item) => !item.system)) {
  const option = h("option", "", problem.title);
  option.value = problem.code;
  option.dataset.event = JSON.stringify({
    source: problem.source,
    kind: problem.code,
    subject:
      problem.source === "MACHINE"
        ? ""
        : problem.source === "POS"
          ? "B12"
          : "store",
  });
  scenario.append(option);
}
for (const item of store.machines) {
  const option = h("option", "", item.name);
  option.value = item.id;
  machine.append(option);
}
syncFields();
