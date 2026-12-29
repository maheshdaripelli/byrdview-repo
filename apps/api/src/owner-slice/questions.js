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

const waiting = "Waiting for an approved answer.";

function editor(code, title, saved, start, limit) {
  const block = h("article", "card stack");
  const kicker = h(
    "div",
    "kicker",
    saved ? `${code} · saved` : `${code} · waiting`,
  );
  block.append(kicker);
  block.append(h("div", "title", title));
  if (!saved && !start) block.append(h("p", "detail", waiting));
  if (limit) block.append(h("p", "fine", limit));
  const form = h("form", "stack");
  const field = h("label", "field", "Your answer");
  const input = document.createElement("textarea");
  input.name = "text";
  input.maxLength = 240;
  input.value = saved || start || "";
  input.setAttribute("aria-label", `Answer for ${code}`);
  field.append(input);
  const button = h("button", "primary", `Save ${code}`);
  button.type = "submit";
  const status = h("p", "fine", "");
  status.setAttribute("role", "status");
  form.append(field, button, status);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    status.textContent = "";
    void api("/api/questions", {
      method: "POST",
      body: JSON.stringify({ code, text: input.value }),
    })
      .then((body) => {
        if (body?.pending) {
          status.textContent =
            "Saved as pending confirmation. It does not change the store until the owner approves it.";
          return;
        }
        const next = body?.questionNotes?.[code] ?? "";
        input.value = next || start || "";
        kicker.textContent = next ? `${code} · saved` : `${code} · waiting`;
        status.textContent = next
          ? "Saved on this store. This does not activate the store."
          : "Cleared. This does not activate the store.";
      })
      .catch(() => {
        status.textContent = "That answer was not saved.";
      });
  });
  block.append(form);
  return block;
}

api("/api/store").then((snapshot) => {
  const settings = snapshot.settings;
  const notes = snapshot.questionNotes ?? {};
  document.querySelector("#store-name").textContent = snapshot.store.name;
  const ceiling =
    typeof settings.creditLimitCents === "number"
      ? `$${(settings.creditLimitCents / 100).toFixed(2)}`
      : "not saved";
  const hours =
    settings.storeOpen === true
      ? "The hours setting says open."
      : "The hours setting says closed.";
  const quiet =
    typeof settings.quietStartMinute === "number" &&
    typeof settings.quietEndMinute === "number"
      ? "Quiet hours are saved. No message is sent."
      : "Quiet hours are not saved. No message is sent.";
  const rows = [
    ["Q01", "Which desks this store uses", "People open only the desks you choose. A full role list is not saved.", "Desks are still chosen on People. This answer does not add a desk."],
    ["Q02", "Who to reach, and when", "Add each person's name, role, and the hours they cover. Saving this does not send a message.", ""],
    ["Q03", "What each person may do", "Approve and Decline stay with the person who opened the store. View, request, acknowledge, and close are not separate grants.", "Approve stays with the person who opened the store."],
    ["Q04", "Who approves money and machine steps", `The person who opened the store approves. The refund ceiling is ${ceiling}. Dispatch, purchase, disable, and reset stay off.`, "The refund ceiling stays the amount saved on Rules. No money is sent."],
    ["Q05", "Backup approver", "No backup approver. The person who opened the store still approves.", ""],
    ["Q06", "Who is told if nobody answers", "If nobody answers, the owner is the last step. No message is sent from this page.", ""],
    ["Q07", "How fast a report should be seen", "Suggested targets: 5 minutes, 30 minutes, and the next business day. Saving this does not start a countdown.", ""],
    ["Q08", "Temporary handoff", "No temporary handoff. Approve and decline stay with the person who opened the store.", ""],
    ["Q09", "Who gets an urgent notice", "Someone cannot get in, a refund request, and a machine reported by more than one customer stay on. No message is sent.", "Those three notices stay on. No message is sent."],
    ["Q10", "Emergency wording", "If you are in immediate danger, call 911 yourself. This app does not call 911 and does not send anyone.", "Saving this does not change the line the customer sees. This app does not call 911 and does not send anyone."],
    ["Q11", "Door release", "The door is not connected. No release duration is saved.", "The door stays not connected."],
    ["Q12", "Door test", "No door test is recorded. A planned check is not a passed check.", "This answer does not record a passed door test."],
    ["Q13", "Customer hours", hours, "Open or closed still comes from Rules and from Now."],
    ["Q14", "Quiet hours", `${quiet} Required notices stay on.`, "Quiet hours still come from Rules. No message is sent."],
    ["Q15", "Daily digest time", "No daily digest is sent.", ""],
    ["Q16", "Resolution targets", "A report stays open until it is closed with a written reason. A target is not a promise that it is fixed.", ""],
    ["Q17", "Lost and found", "The store can note a lost item. This page does not hold it or release it.", ""],
    ["Q18", "How long clips are kept", "No clip is saved here. A still picture can be fetched when a delivery names a moment. This desk does not keep the picture.", ""],
    ["Q19", "Record-keeping acknowledgement", "Store records may be kept for the time the service is used, plus 3 years. Replace this with the approved sentence.", "This draft is not shown to the customer."],
    ["Q20", "Card readers, machines, and payments", "Card readers, machines, the door, and payments are not connected. The camera can send signed deliveries over its webhook. That is a record, not a certification.", "Nothing here connects a card reader, a machine, the door, or a payment. The camera connects through its webhook."],
    ["Q21", "Prices", "Prices are posted in the store. This page does not quote a price until you save one.", "The customer sees this answer. No report is opened."],
    ["Q22", "Amenities", "Pets, food, smoking, children, Wi-Fi, and the restroom are not listed until you save them.", "The customer sees this answer. No report is opened."],
    ["Q23", "How to use a machine", "Use the name on the machine. This page does not add cycle instructions until you save them.", "The customer sees this answer. No report is opened."],
  ];
  const meetings = [
    ["Meeting 1. The store", ["Q01", "Q02", "Q13", "Q20", "Q21", "Q22", "Q23"]],
    ["Meeting 2. The equipment", ["Q11", "Q12"]],
    [
      "Meeting 3. The rules",
      [
        "Q03",
        "Q04",
        "Q05",
        "Q06",
        "Q07",
        "Q08",
        "Q09",
        "Q14",
        "Q15",
        "Q16",
        "Q17",
        "Q18",
      ],
    ],
    ["Meeting 4. Still waiting on you", ["Q10", "Q19"]],
  ];
  const blocks = new Map();
  for (const [code, title, start, limit] of rows)
    blocks.set(code, editor(code, title, notes[code], start, limit));
  for (const [title, codes] of meetings) {
    list.append(h("h2", "", title));
    for (const code of codes) {
      const block = blocks.get(code);
      if (block) list.append(block);
    }
  }
  void api("/api/questions/drafts").then((body) => {
    const drafts = body.drafts ?? [];
    const history = body.history ?? [];
    if (drafts.length === 0 && history.length === 0) return;
    const hold = h("section", "");
    hold.append(h("h2", "", "Confirmation"));
    for (const draft of drafts) {
      const card = h("article", "card stack");
      card.append(h("div", "kicker", "Pending confirmation"));
      card.append(
        h(
          "p",
          "",
          `${draft.code} waits for the owner. Previous: ${draft.previous || "empty"}. Next: ${draft.next || "empty"}.`,
        ),
      );
      const approve = h("button", "primary", "Approve this change");
      approve.type = "button";
      const status = h("p", "fine", "");
      approve.addEventListener("click", () => {
        void api("/api/questions/approve", {
          method: "POST",
          body: JSON.stringify({ id: draft.id }),
        })
          .then(() => {
            status.textContent =
              "Approved. The store answer changed. The store is not activated.";
          })
          .catch((caught) => {
            status.textContent =
              caught.message === "NOT_OPERATOR"
                ? "Only the person who opened the store can approve this."
                : "That change was not approved.";
          });
      });
      card.append(approve, status);
      hold.append(card);
    }
    if (history.length > 0) {
      const past = h("article", "card stack");
      past.append(h("div", "kicker", "Who approved what"));
      for (const item of history) {
        past.append(
          h(
            "p",
            "detail",
            `${item.actor} · ${item.code} · was “${item.previous || "empty"}” · now “${item.next || "empty"}” · ${item.at}`,
          ),
        );
      }
      hold.append(past);
    }
    list.prepend(hold);
  });
});
