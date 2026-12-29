/* global document, FormData, location */
import { api } from "/web.js";

const form = document.querySelector("#form");
const error = document.querySelector("#error");
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  error.textContent = "";
  const data = new FormData(form);
  try {
    const person = await api("/api/session", {
      method: "POST",
      body: JSON.stringify({
        email: data.get("email"),
        password: data.get("password"),
      }),
    });
    location.href = person.next || "/";
  } catch (caught) {
    error.textContent =
      caught.message === "BAD_ACCOUNT"
        ? "That email and password do not match."
        : caught.message === "TOO_MANY_ATTEMPTS"
          ? "Too many tries. Wait and try again."
          : caught.message === "ACCOUNT_PORT_ABSENT"
            ? "People and their access scope is not installed on this database."
            : "Sign-in did not complete.";
  }
});
