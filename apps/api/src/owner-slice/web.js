/* global AbortController, addEventListener, clearInterval, document, EventSource, fetch, location, navigator, setInterval, setTimeout */
let scope = 0;
const inflight = new Set();

export function currentScope() {
  return scope;
}

export function abandonScope() {
  scope += 1;
  for (const controller of inflight) controller.abort();
  inflight.clear();
}

export async function api(path, options = {}) {
  const headers = { accept: "application/json" };
  if (options.body) headers["content-type"] = "application/json";
  const started = scope;
  const stay = options.scope === "stay";
  const rest = { ...options };
  delete rest.scope;
  const controller = new AbortController();
  if (!stay) inflight.add(controller);
  let response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      ...rest,
      headers,
      signal: controller.signal,
    });
  } catch (caught) {
    if (caught && caught.name === "AbortError")
      throw new Error("STALE", { cause: caught });
    throw caught;
  } finally {
    inflight.delete(controller);
  }
  if (!stay && started !== scope) throw new Error("STALE");
  if (
    response.status === 401 &&
    !path.startsWith("/api/talk") &&
    !path.startsWith("/api/session") &&
    !path.startsWith("/api/platform")
  ) {
    location.href = "/sign-in";
    throw new Error("SIGN_IN");
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "REQUEST_FAILED");
  return body;
}

function eventSeq(event) {
  try {
    return Number(JSON.parse(event.data).seq) || 0;
  } catch {
    return 0;
  }
}

export function listen(path, onChange) {
  let source = null;
  let timer = 0;
  let retry = 0;
  let seen = 0;
  const open = () => {
    source?.close();
    source = new EventSource(path);
    source.addEventListener("changed", (event) => {
      const seq = eventSeq(event);
      if (seq && seq <= seen) return;
      if (seq) seen = seq;
      onChange();
    });
    source.onopen = () => {
      if (timer) {
        clearInterval(timer);
        timer = 0;
      }
    };
    source.onerror = () => {
      source?.close();
      if (retry) return;
      retry = setTimeout(() => {
        retry = 0;
        if (!timer) {
          const wait = 30000 + Math.floor(Math.random() * 5000);
          timer = setInterval(onChange, wait);
        }
        open();
      }, 1500);
    };
  };
  open();
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function steps(list) {
  const ordered = h("ol", "steps");
  for (const step of list ?? []) ordered.append(h("li", "", step));
  return ordered;
}

export function chip(route) {
  const labels = {
    OWNER: ["Needs you", "owner"],
    MANAGER: ["With customer", "manager"],
    SELF: ["Handled here", "self"],
    SET_ASIDE: ["Set aside", "aside"],
  };
  const [label, kind] = labels[route] ?? [route, "aside"];
  return h("span", `chip ${kind}`, label);
}

export function sourceLabel(source) {
  if (source === "MACHINE") return "Machine";
  if (source === "POS") return "Wash and fold";
  if (source === "CAMERA") return "Camera";
  return "Other";
}

export function money(cents) {
  if (cents == null) return "No credit";
  return `$${(cents / 100).toFixed(2)}`;
}

export async function signOut() {
  await api("/api/session", { method: "DELETE" });
  location.href = "/sign-in";
}

export function bindSignOut() {
  document.querySelector("#sign-out")?.addEventListener("click", () => {
    void signOut();
  });
  void bindStoreSwitcher();
  void bindDeskNav();
  bindOffline();
}

export function bindOffline() {
  if (document.querySelector("#offline-note")) return;
  const note = document.createElement("p");
  note.id = "offline-note";
  note.className = "note";
  note.setAttribute("role", "status");
  note.textContent =
    "Not current — reconnecting. Nothing on this page can be sent until the connection returns.";
  document.body.prepend(note);
  const paint = () => {
    const online = navigator.onLine;
    note.hidden = online;
    document.body.classList.toggle("offline", !online);
  };
  addEventListener("offline", paint);
  addEventListener("online", paint);
  paint();
}

const JOBS = [
  ["/owner", "Now", "OWNER"],
  ["/owner/open-work", "Open work", "OWNER"],
  ["/owner/locations", "Locations", "OWNER"],
  ["/owner/customer-service", "Customer service", "SERVICE"],
  ["/owner/visitor-management", "Visitors", "OWNER"],
  ["/owner/reports", "Reports", "OWNER"],
  ["/owner/activity", "Activity", "OWNER"],
  ["/owner/freebyrd", "FreeByrd", "MANAGER"],
  ["/owner/integrations", "Integrations", "OWNER"],
  ["/owner/rules-authority", "Rules", "OWNER"],
  ["/owner/users-permissions", "People", "OWNER"],
  ["/owner/settings", "Settings", "OWNER"],
  ["/owner/questions", "Questions", "OWNER"],
  ["/owner/decisions", "Decisions", "OWNER"],
  ["/owner/scorecard", "Scorecard", "OWNER"],
  ["/owner/readiness", "Readiness", "OWNER"],
];

const JOB_ALIAS = {
  "/": "/owner",
  "/service": "/owner/customer-service",
  "/manager": "/owner/freebyrd",
  "/team": "/owner/users-permissions",
  "/stores": "/owner/locations",
  "/configure": "/owner/settings",
  "/rules": "/owner/rules-authority",
  "/connections": "/owner/integrations",
  "/insights": "/owner/reports",
  "/camera": "/owner/visitor-management",
};

export async function bindDeskNav() {
  const header = document.querySelector("header.bar");
  if (!header || header.dataset.site === "1") return;
  header.dataset.site = "1";
  let allowed = new Set(["OWNER", "MANAGER", "SERVICE"]);
  try {
    const mine = await api("/api/session/desks");
    allowed = new Set(Array.isArray(mine.desks) ? mine.desks : []);
  } catch {
    allowed = new Set(["OWNER", "MANAGER", "SERVICE"]);
  }
  const path = location.pathname;
  const aliased = JOB_ALIAS[path] ?? path;
  let current = "";
  for (const [href] of JOBS) {
    const match =
      aliased === href ||
      (href !== "/owner" &&
        (aliased === href || aliased.startsWith(`${href}/`)));
    if (match && href.length >= current.length) current = href;
  }
  header.querySelector(".bar-nav")?.remove();
  document.querySelectorAll(".role-note, .job-links").forEach((node) => {
    node.remove();
  });
  const brand = header.querySelector(".bar-brand a");
  if (brand) brand.setAttribute("href", "/owner");
  const nav = document.createElement("nav");
  nav.className = "site-nav";
  nav.setAttribute("aria-label", "Jobs");
  for (const [href, label, desk] of JOBS) {
    if (!allowed.has(desk)) continue;
    const link = document.createElement("a");
    link.href = href;
    link.textContent = label;
    if (href === current) link.setAttribute("aria-current", "page");
    nav.append(link);
  }
  const live = header.querySelector(".live");
  if (live) header.insertBefore(nav, live);
  else header.append(nav);
}

export async function bindStoreSwitcher() {
  const brand = document.querySelector(".bar-brand");
  if (!brand || document.querySelector("#store-switch")) return;
  let mine;
  try {
    mine = await api("/api/stores/mine");
  } catch {
    return;
  }
  const stores = Array.isArray(mine.stores) ? mine.stores : [];
  if (stores.length === 0) return;
  const wrap = document.createElement("label");
  wrap.className = "store-switch";
  wrap.append(document.createTextNode("Store"));
  const select = document.createElement("select");
  select.id = "store-switch";
  for (const store of stores) {
    const option = document.createElement("option");
    option.value = store.id;
    option.textContent = store.name;
    if (store.id === mine.currentId) option.selected = true;
    select.append(option);
  }
  if (stores.length < 2) select.disabled = true;
  select.addEventListener("change", () => {
    const chosen = select.value;
    abandonScope();
    void api("/api/session/store", {
      method: "POST",
      scope: "stay",
      body: JSON.stringify({ locationId: chosen }),
    }).then((body) => {
      if (select.value !== chosen) return;
      location.href = body.next || "/";
    });
  });
  wrap.append(select);
  brand.append(wrap);
  if (mine.accountKind === "OPERATOR") {
    const add = document.createElement("a");
    add.href = "/add-store";
    add.className = "hand";
    add.textContent = "Add a store";
    brand.append(add);
  }
}

function clock(iso) {
  return new Date(iso).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function named(label) {
  return label === "the owner" ? "The owner" : label;
}

/**
 * The assignment on one open report: who has it, whether they accepted, what
 * they reported, and what the evidence says. `run` wraps a request so the page
 * reloads after it. Nothing here sends anyone or verifies a repair.
 */
export function workPanel(situation, me, run) {
  const box = h("div", "stack");
  const order = situation.workOrder;
  const operator = me.operator === true;
  const mine =
    operator ||
    (order?.assignedPrincipal != null &&
      order.assignedPrincipal === me.principalId);
  const status = h("p", "fine", "");
  status.setAttribute("role", "status");
  const post = (path, body, failed) => () => {
    status.textContent = "";
    void run(() =>
      api(path, { method: "POST", body: JSON.stringify(body ?? {}) }),
    ).catch((caught) => {
      status.textContent =
        caught.message === "NOT_ELIGIBLE"
          ? "This work is assigned to someone else, or it is not at that step."
          : caught.message === "NOT_OPERATOR"
            ? "Only the person who opened the store can assign work."
            : failed;
    });
  };
  const button = (label, onClick) => {
    const made = h("button", "text-button", label);
    made.type = "button";
    made.addEventListener("click", onClick);
    return made;
  };
  if (!order?.assignedTo) {
    if (operator && situation.status === "OPEN")
      box.append(
        button(
          "Assign this work",
          post(
            `/api/work/${situation.id}/assign`,
            {},
            "The work was not assigned.",
          ),
        ),
        h(
          "p",
          "fine",
          "It goes to the person named on Decisions, or to you. Assigning sends nobody.",
        ),
        status,
      );
    return box;
  }
  const by =
    order.assignedBy === "VIRTUAL_GM" ? "the Virtual GM" : "the owner";
  box.append(
    h(
      "p",
      "detail",
      `Assigned to ${order.assignedTo} by ${by}. Nobody was sent.`,
    ),
  );
  if (order.acceptedAt)
    box.append(
      h(
        "p",
        "detail",
        `${named(order.acceptedBy ?? order.assignedTo)} accepted on ${clock(order.acceptedAt)}. Accepting is not a repair.`,
      ),
    );
  else if (order.fallback) box.append(h("p", "detail", order.fallback));
  else if (order.deadline)
    box.append(
      h(
        "p",
        "detail",
        `Not accepted yet. If nobody accepts by ${clock(order.deadline)} it comes back to the owner.`,
      ),
    );
  if (order.outcome === "DONE_CLAIMED")
    box.append(
      h(
        "p",
        "detail",
        `${named(order.doneBy ?? order.assignedTo)} marked it done on ${clock(order.doneAt)}${order.doneNote ? `: ${order.doneNote}` : ""}. That is a claim, not a verified repair.`,
      ),
    );
  if (order.outcome === "COULD_NOT_FIX")
    box.append(
      h(
        "p",
        "detail",
        `${named(order.doneBy ?? order.assignedTo)} could not fix it${order.doneNote ? `: ${order.doneNote}` : ""}. It is back with the owner.`,
      ),
    );
  if (order.evidenceNote)
    box.append(
      h(
        "p",
        "detail",
        `${
          order.evidence === "PASSED"
            ? "Evidence check passed."
            : order.evidence === "FAILED"
              ? "Evidence check failed."
              : order.evidence === "WAITING"
                ? "Evidence check waiting."
                : "No evidence check."
        } ${order.evidenceNote}`,
      ),
    );
  if (situation.status !== "OPEN") return box;
  const actions = h("div", "actions");
  if (!order.acceptedAt && mine)
    actions.append(
      button(
        "Accept this work",
        post(
          `/api/work/${situation.id}/accept`,
          {},
          "The work was not accepted.",
        ),
      ),
    );
  if (order.acceptedAt && !order.outcome && mine) {
    const note = document.createElement("input");
    note.type = "text";
    note.maxLength = 200;
    note.placeholder = "What you did (optional)";
    note.setAttribute("aria-label", "What you did");
    box.append(note);
    actions.append(
      button("Mark the work done", () =>
        post(
          `/api/work/${situation.id}/report`,
          { outcome: "DONE", note: note.value },
          "That was not recorded.",
        )(),
      ),
      button("I could not fix it", () =>
        post(
          `/api/work/${situation.id}/report`,
          { outcome: "COULD_NOT_FIX", note: note.value },
          "That was not recorded.",
        )(),
      ),
    );
  }
  if (order.evidence === "WAITING")
    actions.append(
      button(
        "Check the evidence now",
        post("/api/work/check", {}, "The evidence was not checked."),
      ),
    );
  if (
    operator &&
    (order.fallback ||
      order.outcome === "COULD_NOT_FIX" ||
      order.evidence === "FAILED")
  )
    actions.append(
      button(
        "Assign again",
        post(
          `/api/work/${situation.id}/assign`,
          {},
          "The work was not assigned.",
        ),
      ),
    );
  box.append(actions, status);
  return box;
}

const BUCKETS = [
  ["needsYou", "Needs you"],
  ["handled", "I handled it"],
  ["shouldKnow", "You should know"],
  ["watching", "I'm watching"],
  ["normal", "Normal"],
];

/** The Virtual GM's daily brief, in its five buckets. */
export function briefBlock(daily, operator, run) {
  const box = h("div", "stack");
  box.append(h("div", "kicker", "Virtual GM · daily brief"));
  const brief = daily?.brief;
  if (!brief) {
    box.append(
      h(
        "p",
        "detail",
        "No daily brief is written yet. One is written each morning at 7, store time. It is not sent as a text.",
      ),
    );
  } else {
    box.append(
      h(
        "p",
        "detail",
        `For ${brief.day}. Written ${clock(daily.writtenAt)}. Not sent as a text.`,
      ),
    );
    for (const [key, label] of BUCKETS) {
      box.append(h("h3", "", label));
      const lines = brief[key] ?? [];
      if (lines.length === 0) {
        box.append(h("p", "detail", "Nothing."));
        continue;
      }
      const list = h("ul", "facts");
      for (const line of lines) list.append(h("li", "", line));
      box.append(list);
    }
    box.append(h("p", "fine", brief.footer));
  }
  if (operator) {
    const again = h("button", "text-button", "Write the brief now");
    again.type = "button";
    const status = h("p", "fine", "");
    status.setAttribute("role", "status");
    again.addEventListener("click", () => {
      status.textContent = "";
      void run(() => api("/api/brief", { method: "POST", body: "{}" })).catch(
        () => {
          status.textContent = "The brief was not written.";
        },
      );
    });
    box.append(again, status);
  }
  return box;
}
