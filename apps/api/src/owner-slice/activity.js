/* global document, FormData, location, URLSearchParams */
import { api, bindDeskNav, bindOffline, bindStoreSwitcher, h } from "/web.js";

const list = document.querySelector("#list");
void bindStoreSwitcher();
void bindDeskNav();
bindOffline();

document.querySelector("#sign-out").addEventListener("click", async () => {
  await api("/api/session", { method: "DELETE" });
  location.href = "/sign-in";
});

api("/api/store").then((snapshot) => {
  document.querySelector("#store-name").textContent = snapshot.store.name;
  const closed = (snapshot.situations ?? []).filter(
    (situation) => situation.status === "CLOSED",
  );
  if (closed.length === 0) {
    const empty = h("article", "card");
    empty.append(h("div", "title", "Nothing has left the desk."));
    empty.append(
      h("p", "", "An empty record is not a verified store."),
    );
    list.append(empty);
    return;
  }
  for (const situation of closed) {
    const block = h("article", "card");
    block.append(h("div", "title", situation.title));
    block.append(
      h(
        "p",
        "",
        situation.resolutionNote || situation.reason || "A reason was required.",
      ),
    );
    block.append(
      h(
        "p",
        "detail",
        "This is not a verified repair, and it is not a refund.",
      ),
    );
    list.append(block);
  }
  if ((snapshot.closedOlder ?? 0) > 0) {
    list.append(
      h(
        "p",
        "fine",
        "Older closed reports stay in the record. This list shows the latest ones.",
      ),
    );
  }
});

const auditForm = document.querySelector("#audit-form");
const auditList = document.querySelector("#audit");
const auditNote = document.querySelector("#audit-note");
const auditError = document.querySelector("#audit-error");
const auditCsv = document.querySelector("#audit-csv");

const auditText = {
  NOT_OPERATOR:
    "Only the operator can read the audit trail. It names customers' reports and staff changes.",
  DESK: "Only the operator can read the audit trail.",
  BAD_SETTINGS:
    "Choose a start date on or before the end date, and no more than 92 days apart.",
};

function auditQuery() {
  const data = new FormData(auditForm);
  const query = new URLSearchParams();
  for (const key of ["from", "to", "who"]) {
    const value = data.get(key);
    if (typeof value === "string" && value) query.set(key, value);
  }
  const text = query.toString();
  return text ? `?${text}` : "";
}

function auditWhen(iso) {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
}

async function loadAudit() {
  auditError.textContent = "";
  auditNote.textContent = "";
  const query = auditQuery();
  auditCsv.href = `/api/audit.csv${query}`;
  let trail;
  try {
    trail = await api(`/api/audit${query}`);
  } catch (caught) {
    auditList.replaceChildren();
    auditCsv.hidden = true;
    auditError.textContent =
      auditText[caught.message] || "The audit trail did not load.";
    return;
  }
  auditCsv.hidden = false;
  auditForm.elements.from.value = trail.from;
  auditForm.elements.to.value = trail.to;
  auditList.replaceChildren();
  const lines = trail.lines ?? [];
  auditNote.textContent =
    lines.length === 0
      ? `Nothing was recorded from ${trail.from} to ${trail.to}, store time. An empty trail is not a calm store.`
      : `${lines.length} recorded from ${trail.from} to ${trail.to}, store time (${trail.timezone}).${trail.more ? ` Only the newest ${trail.limit} are shown. Narrow the dates, or download the file for up to 5,000.` : ""}`;
  if (lines.length === 0) return;
  const card = h("article", "card stack");
  for (const line of lines) {
    const row = h("p", "", "");
    row.append(h("strong", "", `${auditWhen(line.at)} · ${line.who}. `));
    row.append(document.createTextNode(line.what));
    if (line.subject) row.append(h("span", "detail", ` Report: ${line.subject}.`));
    card.append(row);
  }
  auditList.append(card);
}

if (auditForm) {
  // A link can carry the dates and the person, so a view can be opened again.
  const asked = new URLSearchParams(location.search);
  for (const key of ["from", "to", "who"]) {
    const value = asked.get(key);
    const field = auditForm.elements[key];
    if (value && field) field.value = value;
  }
  auditForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void loadAudit();
  });
  void loadAudit();
}
