/* global document, FormData */
import { api, bindSignOut, clear, h, money, sourceLabel } from "/web.js";

bindSignOut();
const list = document.querySelector("#list");
const limits = document.querySelector("#limits");
const form = document.querySelector("#add");
const error = document.querySelector("#add-error");
const markWrap = document.querySelector("#mark-wrap");

form.source.addEventListener("change", () => {
  const machine = form.source.value === "MACHINE";
  markWrap.hidden = !machine;
  if (!machine) form.markUnavailable.checked = false;
});

function waitText(wait) {
  if (wait === "SHORT")
    return "The first alert waits 2 minutes. Sending it again means the wait passed, then this path runs.";
  if (wait === "LONG")
    return "The first alert waits 10 minutes. Sending it again means the wait passed, then this path runs.";
  if (wait === "WHILE_OPEN")
    return "While the store is open, a person inside stays set aside.";
  return "This path runs as soon as the alert arrives.";
}

function settingSwitch(label, checked, key) {
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = checked;
  input.addEventListener("change", async () => {
    await api("/api/settings", {
      method: "POST",
      body: JSON.stringify({ [key]: input.checked }),
    });
    await load();
  });
  const wrap = h("label", "switch");
  wrap.append(input, document.createTextNode(label));
  return wrap;
}

function renderLimits(settings) {
  clear(limits);
  const dollars =
    settings.creditLimitCents == null
      ? ""
      : (settings.creditLimitCents / 100).toFixed(2);
  limits.append(h("p", "title", "What the virtual manager may promise"));
  const savedCeiling =
    settings.creditLimitCents == null
      ? "This store has no ceiling saved, so the effective ceiling is $10."
      : `This store's ceiling is ${money(settings.creditLimitCents)}, and that is the effective ceiling.`;
  limits.append(
    h(
      "p",
      "detail",
      `The platform ceiling is $10. ${savedCeiling} A higher amount is not accepted. Leave this blank and any money question comes to you. The card network is not called, and this does not send a refund.`,
    ),
  );
  limits.append(
    settingSwitch(
      "This store may take a machine out of service",
      settings.markUnavailableAllowed,
      "markUnavailableAllowed",
    ),
  );
  const field = h("label", "field");
  field.append(document.createTextNode("Credit limit in dollars"));
  const input = document.createElement("input");
  input.type = "number";
  input.min = "0";
  input.max = "10";
  input.step = "0.50";
  input.value = dollars;
  input.placeholder = "Blank means no credit";
  field.append(input);
  const save = h("button", "secondary", "Save limit");
  save.type = "button";
  save.addEventListener("click", async () => {
    const raw = input.value.trim();
    const creditLimitCents = raw === "" ? null : Math.round(Number(raw) * 100);
    await api("/api/settings", {
      method: "POST",
      body: JSON.stringify({ creditLimitCents }),
    });
    await load();
  });
  limits.append(field, save);
}

function pathOption(problem, value, label) {
  const wrap = h("label");
  const input = document.createElement("input");
  input.type = "radio";
  input.name = `path-${problem.code}`;
  input.value = value;
  input.checked = problem.path === value;
  const blocked =
    (value === "SELF" && !problem.selfAction) ||
    (value === "MANAGER" && !problem.customerFacing);
  input.disabled = !problem.enabled || blocked;
  input.addEventListener("change", () => save(problem.code, true, value));
  wrap.append(input, document.createTextNode(label));
  return wrap;
}

async function save(code, enabled, path) {
  await api("/api/selections", {
    method: "POST",
    body: JSON.stringify({
      code,
      enabled,
      path: enabled ? path : "SET_ASIDE",
    }),
  });
  await load();
}

function renderProblem(problem) {
  const card = h("article", "card problem");
  const head = h("header");
  const text = h("div");
  text.append(h("div", "title", problem.title));
  text.append(h("p", "detail", problem.summary));
  text.append(
    h(
      "p",
      "meta",
      `${sourceLabel(problem.source)}${problem.addedBy ? ` · Added by ${problem.addedBy}` : ""}${problem.system ? "" : " · This store"}`,
    ),
  );
  head.append(text);
  if (problem.locked) head.append(h("span", "chip owner", "Always shown on Now"));
  card.append(head);
  if (problem.locked) {
    card.append(
      h(
        "p",
        "detail",
        "This stays on Now. It cannot be set aside. No call is placed.",
      ),
    );
    return card;
  }
  const enabled = document.createElement("input");
  enabled.type = "checkbox";
  enabled.checked = problem.enabled;
  enabled.addEventListener("change", () =>
    save(problem.code, enabled.checked, problem.path),
  );
  const toggle = h("label", "switch");
  toggle.append(enabled, document.createTextNode("Needs a resolution"));
  const paths = h("div", "paths");
  paths.append(
    pathOption(problem, "SET_ASIDE", "Set it aside"),
    pathOption(problem, "SELF", "Mark it on this desk"),
    pathOption(problem, "MANAGER", "Let the virtual manager talk"),
    pathOption(problem, "OWNER", "Show it on Now"),
  );
  card.append(toggle, paths, h("p", "meta", waitText(problem.wait)));
  if (problem.source === "MACHINE")
    card.append(
      h(
        "p",
        "meta",
        "This answer is for a machine alert. A customer report stays its own thread.",
      ),
    );
  return card;
}

async function load() {
  const [catalog, store] = await Promise.all([
    api("/api/catalog"),
    api("/api/store"),
  ]);
  document.querySelector("#store-name").textContent = store.store.name;
  renderLimits(store.settings);
  clear(list);
  for (const source of ["MACHINE", "POS", "CAMERA", "CUSTOM"]) {
    const items = catalog.filter((problem) => problem.source === source);
    if (items.length === 0) continue;
    const group = h("section", "group");
    group.append(h("h2", "", sourceLabel(source)));
    const grid = h("div", "grid");
    for (const problem of items) grid.append(renderProblem(problem));
    group.append(grid);
    list.append(group);
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  error.textContent = "";
  const data = new FormData(form);
  try {
    const result = await api("/api/catalog", {
      method: "POST",
      body: JSON.stringify({
        title: data.get("title"),
        summary: data.get("summary"),
        source: data.get("source"),
        customerFacing: data.get("customerFacing") === "on",
        markUnavailable: data.get("markUnavailable") === "on",
      }),
    });
    form.reset();
    markWrap.hidden = false;
    if (!result.created)
      error.textContent =
        "That name is already on the list. It is now selected for this store.";
    await load();
  } catch (caught) {
    error.textContent =
      caught.message === "BAD_SETTINGS"
        ? "Check the name, the description, and the machine option."
        : "The problem was not added.";
  }
});

void load();
