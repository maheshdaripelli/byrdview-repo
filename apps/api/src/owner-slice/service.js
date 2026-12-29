/* global document, location */
import {
  api,
  bindDeskNav,
  bindOffline,
  bindStoreSwitcher,
  currentScope,
  listen,
} from "/web.js";

const list = document.querySelector("#list");
const error = document.querySelector("#error");
const done = document.querySelector("#done");
// The last Virtual GM answer for each report, so it stays under its card
// when the list is drawn again.
const answers = new Map();
void bindStoreSwitcher();
void bindDeskNav();
bindOffline();

document.querySelector("#sign-out").addEventListener("click", async () => {
  await api("/api/session", { method: "DELETE" });
  location.href = "/sign-in";
});

async function load() {
  const started = currentScope();
  let store;
  try {
    store = await api("/api/store");
  } catch (caught) {
    if (caught.message === "STALE") return;
    throw caught;
  }
  if (started !== currentScope()) return;
  document.querySelector("#store-name").textContent = store.store.name;
  list.replaceChildren();
  const open = store.situations.filter(
    (item) =>
      item.status === "OPEN" && item.source !== "CAMERA" && item.customerPath,
  );
  if (open.length === 0) {
    const empty = document.createElement("p");
    empty.className = "lede";
    empty.textContent =
      "No open conversation. A charge the customer reports will show here.";
    list.append(empty);
    return;
  }
  for (const item of open) {
    const card = document.createElement("article");
    card.className = "card stack";
    const title = document.createElement("h2");
    title.textContent = item.title;
    const reason = document.createElement("p");
    reason.textContent = item.reason;
    if (item.customerName) {
      const customer = document.createElement("p");
      customer.className = "detail";
      customer.textContent = item.customerPhoneLast4
        ? `${item.customerName} · number ending ${item.customerPhoneLast4}`
        : item.customerName;
      card.append(title, customer, reason);
    } else {
      card.append(title, reason);
    }
    const ask = document.createElement("button");
    ask.className = "primary";
    ask.type = "button";
    ask.textContent =
      item.kind === "ACCESS_HELP" ? "Check the door" : "Ask the Virtual GM";
    const asked = document.createElement("p");
    asked.className = "fine";
    asked.setAttribute("role", "status");
    asked.dataset.answerFor = item.id;
    asked.textContent = answers.get(item.id) ?? "";
    ask.addEventListener("click", () => askGm(item.id, ask, asked));
    const note = document.createElement("p");
    note.className = "fine";
    note.textContent =
      item.kind === "ACCESS_HELP"
        ? "This customer could not get in. The Virtual GM can request the door. The lock does not move. A refund does not apply."
        : item.kind === "CARD_NO_START"
          ? "This is a charge report. Recording a request does not send money."
          : "This is a report. It is not a verified repair.";
    card.append(note);
    if (item.journey) {
      const record = document.createElement("p");
      record.className = "fine";
      record.textContent =
        item.journey.remedy === "PENDING"
          ? "Work order: Remedy. The customer report is stored. The verified fact is empty. The remedy is pending. No message was delivered."
          : "Work order: the customer report is stored. The verified fact is empty. No message was delivered.";
      card.append(record);
    }
    card.append(ask, asked);
    if (item.kind === "CARD_NO_START" && item.refund) {
      // A request is already on record. Show where it stands, not an
      // empty form.
      const block = document.createElement("div");
      block.className = "inline-note";
      const line = document.createElement("p");
      line.textContent = item.refund.request;
      const stands = document.createElement("p");
      stands.className = "fine";
      stands.setAttribute("role", "status");
      stands.textContent = item.refund.submitted
        ? "Recorded as submitted. The customer was told on the thread. No money was sent from here."
        : item.refund.approved
          ? "The owner approved. When a person has entered it in the laundry portal, record that here. No money has been sent."
          : "Waiting for the owner's approval. It is on the owner's Now page under Needs you. No money has been sent.";
      block.append(line, stands);
      if (item.refund.approved && !item.refund.submitted) {
        const submit = document.createElement("button");
        submit.type = "button";
        submit.className = "primary";
        submit.textContent = "Record that it was submitted";
        submit.addEventListener("click", () => {
          submit.disabled = true;
          void api(`/api/situations/${item.id}/refund-submitted`, {
            method: "POST",
          })
            .then((body) => {
              stands.textContent =
                body.told ||
                "The customer was told it was submitted. No money was sent.";
              submit.remove();
            })
            .catch((caught) => {
              submit.disabled = false;
              stands.textContent =
                caught.message === "NOT_APPROVED"
                  ? "Approval is required before submission. No money was sent."
                  : "That submission was not recorded. No money was sent.";
            });
        });
        block.append(submit);
      }
      card.append(block);
    } else if (item.kind === "CARD_NO_START") {
      const refund = document.createElement("form");
      refund.className = "inline-note";
      const amount = document.createElement("input");
      amount.type = "number";
      amount.name = "amount";
      amount.min = "0.01";
      amount.max = "10";
      amount.step = "0.01";
      amount.required = true;
      amount.placeholder = "Up to $10";
      const amountLabel = document.createElement("label");
      amountLabel.append(
        document.createTextNode("Refund amount in dollars"),
        amount,
      );
      const why = document.createElement("input");
      why.name = "reason";
      why.required = true;
      why.maxLength = 200;
      why.placeholder = "For the desk. The customer does not see this.";
      const whyLabel = document.createElement("label");
      whyLabel.append(
        document.createTextNode("Why this refund is requested"),
        why,
      );
      const send = document.createElement("button");
      send.className = "text-button";
      send.type = "submit";
      send.textContent = "Record a refund request";
      const result = document.createElement("p");
      result.className = "fine";
      refund.append(amountLabel, whyLabel, send, result);
      refund.addEventListener("submit", (event) => {
        event.preventDefault();
        void requestRefund(
          item.id,
          Math.round(Number(amount.value) * 100),
          why.value,
          refund,
          result,
        );
      });
      card.append(refund);
    }
    const reply = document.createElement("form");
    reply.className = "inline-note";
    const input = document.createElement("input");
    input.name = "text";
    input.maxLength = 500;
    input.required = true;
    input.placeholder = "Tell the customer. This does not close the issue.";
    const messageLabel = document.createElement("label");
    messageLabel.append(
      document.createTextNode("Message to the customer"),
      input,
    );
    const send = document.createElement("button");
    send.className = "text-button";
    send.type = "submit";
    send.textContent = "Send to the customer";
    reply.append(messageLabel, send);
    reply.addEventListener("submit", (event) => {
      event.preventDefault();
      void sendMessage(item.id, input.value, reply);
    });
    card.append(reply);
    list.append(card);
  }
}

async function askGm(situationId, button, result) {
  error.textContent = "";
  done.textContent = "";
  result.textContent = "";
  button.disabled = true;
  try {
    const asked = await api("/api/service/questions", {
      method: "POST",
      body: JSON.stringify({ situationId }),
    });
    const line = asked.answer
      ? `The Virtual GM answered from the record. ${asked.answer}`
      : asked.reason
      ? asked.reason
      : asked.state === "UNKNOWN"
        ? "We're checking. This will not be sent again on its own. No refund was posted. Nothing is verified."
        : `Asked. State ${asked.state}. No refund was posted.`;
    answers.set(situationId, line);
    result.textContent = line;
    // The list may have been drawn again while the question was out.
    for (const live of list.querySelectorAll("[data-answer-for]"))
      if (live.dataset.answerFor === situationId) live.textContent = line;
    done.textContent = line;
    // An answer from the record can be asked for again after things change.
    if (asked.state !== "UNKNOWN" || asked.recommend) button.disabled = false;
  } catch (caught) {
    button.disabled = false;
    error.textContent =
      caught.message === "DESK_UNBOUND"
        ? "Open the store again so Customer Service and the Virtual GM are bound."
        : "The question was not accepted. No refund was posted.";
  }
}

async function sendMessage(situationId, text, form) {
  error.textContent = "";
  done.textContent = "";
  try {
    await api("/api/service/messages", {
      method: "POST",
      body: JSON.stringify({ situationId, text }),
    });
    form.reset();
    done.textContent =
      "Sent on the customer thread. The issue stays open. Nothing was verified, and no refund was sent.";
  } catch (caught) {
    error.textContent =
      caught.message === "NO_THREAD"
        ? "There is no customer on this report, so the message was not sent."
        : "That message was not sent.";
    void caught;
  }
}

async function requestRefund(situationId, amountCents, reason, form, result) {
  error.textContent = "";
  done.textContent = "";
  result.textContent = "";
  try {
    const recorded = await api("/api/mock/refund", {
      method: "POST",
      body: JSON.stringify({ situationId, amountCents, reason }),
    });
    const text = recorded.duplicate
      ? "A refund request is already recorded. No money was sent."
      : "Mock refund API accepted the request. No money was sent. A person still submits it in the laundry portal.";
    result.textContent = `${text} Submission is a separate record and needs an approval first.`;
    for (const field of form.querySelectorAll("input, button"))
      field.disabled = true;
    const submit = document.createElement("button");
    submit.type = "button";
    submit.className = "primary";
    submit.textContent = "Record that it was submitted";
    submit.addEventListener("click", () => {
      submit.disabled = true;
      void api(`/api/situations/${situationId}/refund-submitted`, {
        method: "POST",
      })
        .then((body) => {
          result.textContent = body.told || "The customer was told it was submitted. No money was sent.";
        })
        .catch((caught) => {
          submit.disabled = false;
          result.textContent =
            caught.message === "NOT_APPROVED"
              ? "Approval is required before submission. No money was sent."
              : "That submission was not recorded. No money was sent.";
        });
    });
    form.append(submit);
  } catch (caught) {
    result.textContent =
      caught.message === "OVER_CEILING"
        ? "That amount is over the ceiling. No refund was posted."
        : caught.message === "INVALID_AMOUNT"
          ? "That amount was not accepted. No refund was posted."
          : caught.message === "NOT_ELIGIBLE"
            ? "A refund request stays on a card report. No refund was posted."
            : "The refund request was not recorded. No refund was posted.";
    void caught;
  }
}

load();
listen("/api/stream", () => {
  const typing = [...list.querySelectorAll("input")].some(
    (input) => input.value.trim().length > 0,
  );
  if (typing) return;
  void load();
});
