/* global document, location */
import { api, bindDeskNav, bindOffline, bindStoreSwitcher, h } from "/web.js";

const rules = document.querySelector("#rules");
void bindStoreSwitcher();
void bindDeskNav();
bindOffline();

document.querySelector("#sign-out").addEventListener("click", async () => {
  await api("/api/session", { method: "DELETE" });
  location.href = "/sign-in";
});

function clockTime(minute) {
  const hour24 = Math.floor(minute / 60);
  const min = String(minute % 60).padStart(2, "0");
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour = hour24 % 12 || 12;
  return `${hour}:${min} ${suffix}`;
}

function minuteField(minute) {
  if (typeof minute !== "number") return "";
  const hour = String(Math.floor(minute / 60)).padStart(2, "0");
  const min = String(minute % 60).padStart(2, "0");
  return `${hour}:${min}`;
}

function dollars(cents) {
  return typeof cents === "number" ? (cents / 100).toFixed(2) : "";
}

function ceilingSentence(cents) {
  const record =
    "Approve records that you authorized the next human step. No money is sent.";
  if (typeof cents !== "number")
    return `The platform ceiling is $10. This store has no ceiling saved, so the effective ceiling is $10. ${record}`;
  return `The platform ceiling is $10. This store's ceiling is $${(cents / 100).toFixed(2)}, and that is the effective ceiling. ${record}`;
}

function section(title) {
  const block = h("div", "stack");
  block.append(h("div", "kicker", title));
  return block;
}

function noteForm(code, label, saved) {
  const form = h("form", "stack");
  const field = h("label", "field", label);
  const input = document.createElement("textarea");
  input.name = "text";
  input.maxLength = 240;
  input.value = saved ?? "";
  input.setAttribute("aria-label", label);
  field.append(input);
  const button = h("button", "secondary", `Save ${label.toLowerCase()}`);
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
      .then(() => {
        status.textContent =
          "Saved on this store. This does not change the rule above.";
      })
      .catch(() => {
        status.textContent = "That note was not saved.";
      });
  });
  return form;
}

function lockedChecks() {
  const list = document.createElement("ul");
  for (const line of [
    "Someone cannot get in. Locked on.",
    "A refund request. Locked on.",
    "A machine reported by more than one customer. Locked on.",
  ]) {
    const item = document.createElement("li");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = true;
    box.disabled = true;
    item.append(box, document.createTextNode(` ${line}`));
    list.append(item);
  }
  return list;
}

api("/api/store").then((snapshot) => {
  const settings = snapshot.settings;
  const notes = snapshot.questionNotes ?? {};
  document.querySelector("#store-name").textContent = snapshot.store.name;

  const approver = section("Approver");
  approver.append(
    h(
      "p",
      "",
      "The person who opened the store approves. Someone with the Owner desk can read the report and cannot approve.",
    ),
    noteForm("R-APPROVER", "Note on who approves", notes["R-APPROVER"]),
    h("p", "fine", "Saving a note does not let anyone else approve."),
  );

  const ceiling = section("Refund ceiling");
  const ceilingLine = h(
    "p",
    "",
    ceilingSentence(settings.creditLimitCents),
  );
  const ceilingForm = h("form", "name-row");
  const ceilingField = h("label", "field", "Refund ceiling in dollars");
  const ceilingInput = document.createElement("input");
  ceilingInput.type = "number";
  ceilingInput.min = "0";
  ceilingInput.max = "10";
  ceilingInput.step = "0.01";
  ceilingInput.value = dollars(settings.creditLimitCents);
  ceilingInput.setAttribute("aria-label", "Refund ceiling in dollars");
  ceilingField.append(ceilingInput);
  const ceilingButton = h("button", "secondary", "Save ceiling");
  ceilingButton.type = "submit";
  const ceilingStatus = h("p", "fine", "");
  ceilingStatus.setAttribute("role", "status");
  ceilingForm.append(ceilingField, ceilingButton);
  ceilingForm.addEventListener("submit", (event) => {
    event.preventDefault();
    ceilingStatus.textContent = "";
    const raw = ceilingInput.value.trim();
    const creditLimitCents = raw === "" ? null : Math.round(Number(raw) * 100);
    if (
      creditLimitCents !== null &&
      (!Number.isInteger(creditLimitCents) ||
        creditLimitCents < 0 ||
        creditLimitCents > 1000)
    ) {
      ceilingStatus.textContent =
        "The ceiling is $10. A higher amount is not accepted.";
      return;
    }
    void api("/api/settings", {
      method: "POST",
      body: JSON.stringify({ creditLimitCents }),
    })
      .then((saved) => {
        ceilingLine.textContent = ceilingSentence(saved.creditLimitCents);
        ceilingInput.value = dollars(saved.creditLimitCents);
        ceilingStatus.textContent = "Saved. No money is sent.";
      })
      .catch(() => {
        ceilingStatus.textContent = "That ceiling was not saved.";
      });
  });
  ceiling.append(
    ceilingLine,
    ceilingForm,
    ceilingStatus,
    h(
      "p",
      "fine",
      "The ceiling is $10. A higher amount is not accepted. No money is sent.",
    ),
  );

  const hours = section("Hours");
  const hoursLine = h(
    "p",
    "",
    `${settings.storeOpen === true ? "The hours setting says open." : "The hours setting says closed."} The door lock is not connected.`,
  );
  const hoursLabel = h("label", "switch", "");
  const hoursInput = document.createElement("input");
  hoursInput.type = "checkbox";
  hoursInput.checked = settings.storeOpen === true;
  if (settings.hoursEnabled === true) hoursInput.disabled = true;
  hoursInput.setAttribute("aria-label", "Hours setting is open");
  hoursLabel.append(hoursInput, document.createTextNode(" Hours setting is open"));
  const hoursStatus = h("p", "fine", "");
  hoursStatus.setAttribute("role", "status");
  hoursInput.addEventListener("change", () => {
    hoursStatus.textContent = "";
    void api("/api/settings", {
      method: "POST",
      body: JSON.stringify({ storeOpen: hoursInput.checked }),
    })
      .then((saved) => {
        hoursLine.textContent = `${saved.storeOpen === true ? "The hours setting says open." : "The hours setting says closed."} The door lock is not connected.`;
        hoursStatus.textContent =
          "Saved. The door lock stays not connected.";
      })
      .catch(() => {
        hoursInput.checked = !hoursInput.checked;
        hoursStatus.textContent = "Those hours were not saved.";
      });
  });
  hours.append(
    hoursLine,
    hoursLabel,
    hoursStatus,
    h(
      "p",
      "fine",
      "This sets open or closed. It does not stop a store-hours schedule. The door lock stays not connected.",
    ),
  );

  const quiet =
    typeof settings.quietStartMinute === "number" &&
    typeof settings.quietEndMinute === "number"
      ? `Quiet hours are ${clockTime(settings.quietStartMinute)}–${clockTime(settings.quietEndMinute)}. No message is sent.`
      : "Quiet hours are not saved. No message is sent.";
  const notices = section("Notices");
  const quietLine = h(
    "p",
    "",
    `${quiet} Someone cannot get in, a refund request, and a machine reported by more than one customer stay on. They cannot be switched off.`,
  );
  const quietForm = h("form", "name-row");
  const start = document.createElement("input");
  start.type = "time";
  start.required = true;
  start.value = minuteField(settings.quietStartMinute) || "22:00";
  start.setAttribute("aria-label", "Quiet hours start");
  const end = document.createElement("input");
  end.type = "time";
  end.required = true;
  end.value = minuteField(settings.quietEndMinute) || "07:00";
  end.setAttribute("aria-label", "Quiet hours end");
  const quietButton = h("button", "secondary", "Save quiet hours");
  quietButton.type = "submit";
  const quietStatus = h("p", "fine", "");
  quietStatus.setAttribute("role", "status");
  quietForm.append(start, end, quietButton);
  quietForm.addEventListener("submit", (event) => {
    event.preventDefault();
    quietStatus.textContent = "";
    const [startHour, startMinute] = start.value.split(":").map(Number);
    const [endHour, endMinute] = end.value.split(":").map(Number);
    if (
      [startHour, startMinute, endHour, endMinute].some((part) =>
        Number.isNaN(part),
      )
    ) {
      quietStatus.textContent = "Those quiet hours were not saved.";
      return;
    }
    void api("/api/settings", {
      method: "POST",
      body: JSON.stringify({
        quietStartMinute: startHour * 60 + startMinute,
        quietEndMinute: endHour * 60 + endMinute,
      }),
    })
      .then((saved) => {
        quietLine.textContent = `Quiet hours are ${clockTime(saved.quietStartMinute)}–${clockTime(saved.quietEndMinute)}. No message is sent. Someone cannot get in, a refund request, and a machine reported by more than one customer stay on. They cannot be switched off.`;
        quietStatus.textContent = "Saved. No message is sent.";
      })
      .catch(() => {
        quietStatus.textContent = "Those quiet hours were not saved.";
      });
  });
  notices.append(
    quietLine,
    quietForm,
    quietStatus,
    lockedChecks(),
    noteForm("R-NOTICES", "Note on notices", notes["R-NOTICES"]),
    h(
      "p",
      "fine",
      "These three stay on. A note does not switch them off. No message is sent.",
    ),
  );

  const off = section("Still off");
  off.append(
    h(
      "p",
      "",
      "Dispatch, a purchase, disabling a machine, a reset, a posted refund, and the door stay off. No backup approver is named.",
    ),
    noteForm("R-OFF", "Note on what stays off", notes["R-OFF"]),
    h("p", "fine", "A note does not turn any of these on."),
  );

  const value = section("Value");
  value.append(
    h("p", "", "Hours saved are not shown, because no formula is approved."),
    noteForm("R-VALUE", "Note on value", notes["R-VALUE"]),
    h("p", "fine", "A note does not add an hours-saved number."),
  );

  rules.append(approver, ceiling, hours, notices, off, value);
});
