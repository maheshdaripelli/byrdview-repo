/* global document, FormData, location */
import { api } from "/web.js";

const form = document.querySelector("#form");
const error = document.querySelector("#error");
const text = {
  BAD_ACCOUNT:
    "Use a real email, a name, and a password of at least 12 characters.",
  EMAIL_IN_USE: "That email is already registered.",
  TOO_MANY_ATTEMPTS: "Too many tries. Wait and try again.",
  ACCOUNT_PORT_ABSENT:
    "People and their access scope is not installed on this database.",
};

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  error.textContent = "";
  const data = new FormData(form);
  try {
    const created = await api("/api/register", {
      method: "POST",
      body: JSON.stringify({
        name: data.get("name"),
        business: data.get("business"),
        email: data.get("email"),
        password: data.get("password"),
      }),
    });
    location.href = created.next || "/onboard";
  } catch (caught) {
    error.textContent =
      text[caught.message] || "Registration did not complete.";
  }
});
