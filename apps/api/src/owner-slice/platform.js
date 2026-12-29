/* global document, FormData, location */
import { api, bindOffline, h } from "/web.js";

const form = document.querySelector("#key-form");
const desk = document.querySelector("#desk");
const list = document.querySelector("#list");
const error = document.querySelector("#key-error");
const leave = document.querySelector("#sign-out");
bindOffline();

function fact(label, count) {
  return `${label}: ${count}.`;
}

function storeCard(store) {
  const card = h("article", "card");
  card.append(h("div", "kicker", store.city));
  card.append(h("div", "title", store.name));
  card.append(h("p", "", "Not activated."));
  card.append(h("p", "", fact("Open reports waiting on the owner", store.waiting)));
  card.append(
    h(
      "p",
      "",
      fact("Virtual GM proposals waiting for a yes or no", store.proposals),
    ),
  );
  card.append(
    h(
      "p",
      "",
      fact(
        "Machines reported by more than one customer",
        store.sharedMachines,
      ),
    ),
  );
  card.append(
    h("p", "", fact("Refund conversations repeating", store.refundRepeats)),
  );
  card.append(
    h(
      "p",
      "",
      fact("Wet floor or lockout that came back", store.safetyRepeats),
    ),
  );
  return card;
}

function showForm(message) {
  form.hidden = false;
  desk.hidden = true;
  leave.hidden = true;
  error.textContent = message;
}

function render(body) {
  form.hidden = true;
  desk.hidden = false;
  leave.hidden = false;
  list.replaceChildren();
  const businesses = Array.isArray(body.businesses) ? body.businesses : [];
  if (businesses.length === 0) {
    list.append(h("p", "", "No store is on this database."));
    return;
  }
  for (const business of businesses) {
    list.append(h("h2", "", business.title));
    for (const store of business.stores ?? []) list.append(storeCard(store));
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  error.textContent = "";
  const data = new FormData(form);
  try {
    await api("/api/platform/session", {
      method: "POST",
      body: JSON.stringify({ key: data.get("key") }),
    });
    render(await api("/api/platform/overview"));
  } catch (caught) {
    error.textContent =
      caught.message === "KEY"
        ? "That key does not match."
        : caught.message === "KEY_UNSET"
          ? "The platform key is not set."
          : caught.message === "TOO_MANY_ATTEMPTS"
            ? "Too many tries. Wait and try again."
            : "The platform view did not open.";
  }
});

leave.addEventListener("click", async () => {
  await api("/api/platform/session", { method: "DELETE" });
  location.href = "/platform";
});

api("/api/platform/overview")
  .then(render)
  .catch((caught) => {
    if (caught.message === "PLATFORM") showForm("");
    else showForm("The platform view did not load.");
  });
