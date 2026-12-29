/* global document, FormData, location */
import { api } from "/web.js";

const form = document.querySelector("#form");
const error = document.querySelector("#error");
const text = {
  BAD_ACCOUNT:
    "Use a store name, a city, a street address, the hours setting, and a refund ceiling up to $10. Confirm that card readers and the door are not connected. The camera connects later through its webhook.",
  SLUG_IN_USE: "A store already uses that name. Choose another.",
  ACCOUNT_PORT_ABSENT:
    "Businesses and stores is not installed on this database.",
};

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  error.textContent = "";
  const data = new FormData(form);
  const hours = data.get("storeOpen");
  const ceiling = Number(data.get("ceiling"));
  if (data.get("simulated") !== "yes") {
    error.textContent =
      "Confirm that card readers and the door are not connected. The camera connects later through its webhook.";
    return;
  }
  if (hours !== "open" && hours !== "closed") {
    error.textContent = "Say whether the hours setting says open or closed.";
    return;
  }
  if (!Number.isFinite(ceiling) || ceiling < 0 || ceiling > 10) {
    error.textContent =
      "The refund ceiling is from $0 to $10. No money is sent.";
    return;
  }
  try {
    const created = await api("/api/onboarding/store", {
      method: "POST",
      body: JSON.stringify({
        name: data.get("name"),
        city: data.get("city"),
        address: data.get("address"),
        storeOpen: hours === "open",
        ceiling,
        simulated: true,
      }),
    });
    location.href = created.next || "/";
  } catch (caught) {
    error.textContent = text[caught.message] || "The store was not opened.";
  }
});
