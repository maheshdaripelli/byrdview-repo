/* global document, FormData, location */
import { api, bindDeskNav, bindOffline, bindStoreSwitcher, h } from "/web.js";

const form = document.querySelector("#form");
const error = document.querySelector("#error");
const done = document.querySelector("#done");
void bindStoreSwitcher();
void bindDeskNav();
bindOffline();
const text = {
  BAD_ACCOUNT:
    "Use a real email, a name, and at least one desk. Staff cannot add people. No email is sent.",
  EMAIL_IN_USE: "That email is already registered.",
  ACCOUNT_PORT_ABSENT:
    "People and their access scope is not installed on this database.",
};

document.querySelector("#sign-out").addEventListener("click", async () => {
  await api("/api/session", { method: "DELETE" });
  location.href = "/sign-in";
});

const people = document.querySelector("#people");

const DESKS = [
  ["OWNER", "Owner"],
  ["MANAGER", "Virtual GM"],
  ["SERVICE", "Customer Service"],
];

function paintPeople(body, message) {
  people.replaceChildren();
  const block = h("article", "card stack");
  block.append(h("div", "kicker", "This store"));
  block.append(h("div", "title", body.location || "People"));
  const rows = body.people ?? [];
  if (rows.length === 0) {
    block.append(h("p", "", "No other person is on this store yet."));
  }
  for (const person of rows) {
    const line = h("p", "", `${person.email} · ${person.role} · ${person.scope}`);
    block.append(line);
    const held = new Set(person.desks ?? []);
    const group = document.createElement("fieldset");
    const legend = document.createElement("legend");
    legend.textContent = `Desks for ${person.email}`;
    group.append(legend);
    const boxes = [];
    for (const [value, label] of DESKS) {
      const choice = h("label", "choice", "");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.value = value;
      box.checked = held.has(value);
      boxes.push(box);
      choice.append(box, document.createTextNode(` ${label}`));
      group.append(choice);
    }
    block.append(group);
    const note = h("p", "fine", "");
    note.setAttribute("role", "status");
    const save = h("button", "text-button", "Save desks");
    save.type = "button";
    save.addEventListener("click", async () => {
      const desks = boxes.filter((box) => box.checked).map((box) => box.value);
      if (desks.length === 0) {
        note.textContent =
          "Choose at least one desk, or remove the person from this store.";
        return;
      }
      try {
        await api(`/api/users/${encodeURIComponent(person.email)}/desks`, {
          method: "POST",
          body: JSON.stringify({ desks }),
        });
        await loadPeople(
          `Desks saved for ${person.email}. They apply the next time a page loads. Work they can no longer take goes back to the owner.`,
        );
      } catch (caught) {
        note.textContent =
          caught.message === "NOT_OPERATOR"
            ? "Only the operator can change desks."
            : "Those desks were not saved.";
      }
    });
    const remove = h("button", "text-button", "Remove from this store");
    remove.type = "button";
    remove.addEventListener("click", async () => {
      try {
        const gone = await api(
          `/api/users/${encodeURIComponent(person.email)}`,
          { method: "DELETE" },
        );
        await loadPeople(
          gone.workReturned > 0
            ? `${person.email} was removed. Unfinished work assigned to them is back with the owner: ${gone.workReturned}.`
            : `${person.email} was removed. They cannot sign in to this store.`,
        );
      } catch {
        note.textContent = "That person was not removed.";
      }
    });
    block.append(save, remove, note);
  }
  block.append(
    h(
      "p",
      "fine",
      "A password cannot be reset here yet, and an email that was removed cannot be added again. Someone who needs a new password has to be added under a different email.",
    ),
  );
  const said = h("p", "", message ?? "");
  said.setAttribute("role", "status");
  block.append(said);
  people.append(block);
}

function loadPeople(message) {
  return api("/api/users").then((body) => paintPeople(body, message));
}

api("/api/store").then((snapshot) => {
  document.querySelector("#store-name").textContent = snapshot.store.name;
});
void loadPeople();

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  error.textContent = "";
  done.textContent = "";
  const data = new FormData(form);
  const desks = data.getAll("desk");
  if (desks.length === 0) {
    error.textContent = "Choose at least one desk.";
    return;
  }
  try {
    const created = await api("/api/users", {
      method: "POST",
      body: JSON.stringify({
        name: data.get("name"),
        email: data.get("email"),
        role: "ATTENDANT",
        desks,
      }),
    });
    done.textContent = created.password
      ? `${created.displayName} is an attendant. No email was sent. Password, shown only now: ${created.password}`
      : `${created.displayName} can sign in.`;
    form.reset();
    await loadPeople();
  } catch (caught) {
    error.textContent =
      text[caught.message] || "That person was not registered.";
  }
});
