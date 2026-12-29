/* global document, FormData, fetch, location */
import { clear, h, listen } from "/web.js";

const desk = location.pathname.match(
  /^\/desk\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
);
const token = desk ? desk[1] : location.pathname.split("/").pop();
const talkPath = desk ? `/api/desk/talk/${token}` : `/api/talk/${token}`;
const streamPath = desk
  ? `/api/stream/desk/talk/${token}`
  : `/api/stream/talk/${token}`;
const title = document.querySelector("#title");
const lede = document.querySelector("#lede");
const state = document.querySelector("#state");
const messages = document.querySelector("#messages");
const composer = document.querySelector("#composer");
const error = document.querySelector("#error");
if (desk && lede) {
  lede.textContent =
    "This is the customer's report. Nothing here is verified, and no refund is sent from this page.";
  const brand = document.querySelector(".app-meta");
  if (brand) brand.textContent = "Customer report";
  document.title = "Customer report — FreeByrd";
}

const endings = {
  AWAITING: "We have this. Nothing is verified yet.",
  CLARIFY: "One more detail is needed. Nothing is verified yet.",
  RESOLVED:
    "This thread is recorded. The issue stays on the open desk. Nothing is verified, and no refund was sent.",
  ESCALATED:
    "A person at the store has the next step. Nothing is verified yet.",
  CLOSED: "Taken off the open desk. The outcome is not verified.",
};

async function load() {
  const response = await fetch(talkPath, {
    headers: { accept: "application/json" },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    title.textContent = "This conversation is not available.";
    composer.hidden = true;
    return;
  }
  title.textContent = body.title;
  const record = document.querySelector("#record");
  if (record && body.record) {
    record.hidden = false;
    record.replaceChildren();
    const facts = [
      ["Issue", body.record.issue],
      ["Next step", body.record.nextStep],
      ["Verified fact", body.record.verifiedFact],
      ["Remedy", body.record.remedy],
      ["Delivery", body.record.delivery],
      ["Acknowledgement", body.record.acknowledgement],
      ["Resolution", body.record.resolution],
      ["Closure", body.record.closure],
    ];
    for (const [name, text] of facts) {
      const line = document.createElement("p");
      line.textContent = `${name}. ${text}`;
      record.append(line);
    }
  }
  state.hidden = false;
  state.textContent = endings[body.state] ?? endings.AWAITING;
  state.className = body.state === "ESCALATED" ? "band warn" : "band";
  composer.hidden = Boolean(desk) || body.closed;
  clear(messages);
  for (const message of body.messages) {
    const bubble = h(
      "div",
      `bubble ${message.speaker === "CUSTOMER" ? "customer" : message.speaker === "MANAGER" ? "manager" : "store"}`,
    );
    bubble.append(
      h(
        "span",
        "who",
        message.speaker === "CUSTOMER"
          ? desk
            ? "Customer"
            : "You"
          : message.speaker === "SYSTEM"
            ? "FreeByrd"
            : message.speaker === "OWNER"
              ? "Store"
              : message.speaker === "CUSTOMER_SERVICE"
                ? "Customer Service"
                : "Virtual manager",
      ),
    );
    bubble.append(document.createTextNode(message.body));
    messages.append(bubble);
  }
  messages.scrollTop = messages.scrollHeight;
}

composer.addEventListener("submit", async (event) => {
  event.preventDefault();
  error.textContent = "";
  const text = new FormData(composer).get("text");
  if (desk) return;
  const response = await fetch(talkPath, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) {
    error.textContent = "That reply was not sent.";
    return;
  }
  composer.reset();
  await load();
});

listen(streamPath, () => {
  void load();
});
void load();
