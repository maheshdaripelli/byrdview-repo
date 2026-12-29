/* global document */
import { api, bindSignOut, h } from "/web.js";

bindSignOut();
const seams = document.querySelector("#seams");
const error = document.querySelector("#error");
const activation = document.querySelector("#activation");

const names = {
  DOOR: "Store door",
  WDF_ENTRY: "Wash-dry-fold entry",
  WDF_ZONE: "Restricted zone",
  WDF_RELEASE: "Order release",
};

async function choose(seam, state) {
  error.textContent = "";
  try {
    await api("/api/seams", {
      method: "POST",
      body: JSON.stringify({ seam, state }),
    });
    await load();
  } catch (caught) {
    error.textContent = "That simulated result was not kept.";
    void caught;
  }
}

function seamCard(item) {
  const card = h("article", "card stack");
  card.append(h("h2", "", names[item.seam] ?? item.seam));
  card.append(h("p", "detail", item.meaning));
  const row = h("div", "actions");
  for (const [state, label] of [
    ["UNKNOWN", "Unknown"],
    ["SIMULATED_ALLOW", "Simulated allow"],
    ["SIMULATED_DENY", "Simulated deny"],
  ]) {
    const button = h(
      "button",
      state === item.state ? "primary" : "text-button",
      label,
    );
    button.type = "button";
    button.addEventListener("click", () => choose(item.seam, state));
    row.append(button);
  }
  card.append(row);
  return card;
}

async function load() {
  const body = await api("/api/seams");
  document.querySelector("#store-name").textContent = "Access";
  activation.textContent =
    "Setup is recorded. Verification is pending. Activation is off. A simulation cannot turn the store on. Each result below is simulated, and one seam does not change the others.";
  seams.replaceChildren(...body.seams.map(seamCard));
}

void load();
