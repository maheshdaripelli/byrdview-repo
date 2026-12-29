/* global document, FormData, fetch, location */
const slug = location.pathname.split("/").filter(Boolean).pop();
const store = document.querySelector("#store");
const place = document.querySelector("#place");
const hours = document.querySelector("#hours");
const intro = document.querySelector("#intro");
const gate = document.querySelector("#gate");
const gateTitle = document.querySelector("#gate-title");
const gateCopy = document.querySelector("#gate-copy");
const register = document.querySelector("#register");
const verify = document.querySelector("#verify");
const door = document.querySelector("#door");
const gateError = document.querySelector("#gate-error");
const verifyError = document.querySelector("#verify-error");
const doorError = document.querySelector("#door-error");
const desk = document.querySelector("#desk");
const who = document.querySelector("#who");
const form = document.querySelector("#report");
const error = document.querySelector("#error");
const machines = form.querySelector("select");

function clock(minute) {
  const hour24 = Math.floor(minute / 60);
  const min = String(minute % 60).padStart(2, "0");
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour = hour24 % 12 || 12;
  return `${hour}:${min} ${suffix}`;
}

function showRegister() {
  gate.hidden = false;
  desk.hidden = true;
  register.hidden = false;
  verify.hidden = true;
  door.hidden = true;
  who.textContent = "";
  gateTitle.textContent = "Tell us who you are";
  gateCopy.textContent =
    "This identifies you at the store. It does not prove the phone is in your hand, and it does not unlock the door by itself.";
  intro.textContent =
    "First visit is your name and mobile number. The next visit is a door check. When you are allowed, that check can ask Rhombus to unlock. A successful command is not proof the lock moved.";
}

function showVerify(code, delivery) {
  gate.hidden = false;
  desk.hidden = true;
  register.hidden = true;
  verify.hidden = false;
  door.hidden = true;
  who.textContent = "";
  if (delivery === "text") {
    // The owner chose a text. The code is not on this page.
    gateTitle.textContent = "Enter your code";
    gateCopy.textContent =
      "This store sends the code by text. Text messages are simulated here, so no text reached your phone. The store owner can read the simulated text. The door still does not open.";
    intro.textContent =
      "A return visit needs the code, then the door check. The code is not shown on this page.";
    document.querySelector("#test-code").textContent = "";
    verify.querySelector("input[name=code]").value = "";
    return;
  }
  gateTitle.textContent = "Use the test code";
  gateCopy.textContent =
    "No text was sent. Text messages are not set up, so the code is shown here and filled in. It does not prove this phone is in your hand, and the door still does not open.";
  intro.textContent =
    "A return visit uses the test code on this page, then the door check. No message was sent to the phone.";
  const shown = document.querySelector("#test-code");
  const input = verify.querySelector("input[name=code]");
  const usable = typeof code === "string" && /^[0-9]{6}$/.test(code);
  shown.textContent = usable ? code : "";
  input.value = usable ? code : "";
}

let returnName = "";

function showDoor(name) {
  returnName = name || "";
  gate.hidden = false;
  desk.hidden = true;
  register.hidden = true;
  verify.hidden = true;
  door.hidden = false;
  gateTitle.textContent = name ? `Welcome back, ${name}` : "Welcome back";
  gateCopy.textContent =
    "This phone is ready for the door check. Unlock is asked only when you continue.";
  intro.textContent =
    "A return visit is a door check. This recognizes the number you registered. Unlock is asked only when you are allowed, and a successful command is not proof the lock moved.";
}

function unlockLine(body) {
  if (typeof body.unlockDetail === "string" && body.unlockDetail)
    return body.unlockDetail;
  if (body.unlock === "ACCEPTED")
    return "Rhombus accepted the unlock command. That is not proof the lock moved.";
  if (body.unlock === "REFUSED")
    return "Rhombus did not accept the unlock. The lock was not asked again.";
  if (body.unlock === "NOT_SENT")
    return "Unlock was already asked in this visit. The lock was not asked again.";
  return "The phone was recognized. Rhombus door unlock is not configured. The lock did not move.";
}

function showDesk(body) {
  gate.hidden = true;
  desk.hidden = false;
  intro.textContent =
    "Answers are here. A report is a separate step. Reading this page does not open an issue, start a machine, or send a refund.";
  who.textContent =
    body.door === "recognized"
      ? `${body.name}. ${unlockLine(body)}`
      : body.door === "help"
        ? `${body.name}. The door check did not let you in. This report asks a person for help. The lock did not move.`
        : `${body.name}. Registered on this phone. Next time, the door check recognizes you. The door did not open.`;
  const reports = Array.isArray(body.openReports) ? body.openReports : [];
  const block = document.querySelector("#open-reports");
  const list = document.querySelector("#open-list");
  list.replaceChildren();
  for (const report of reports) {
    if (typeof report.path !== "string" || !report.path.startsWith("/talk/"))
      continue;
    const link = document.createElement("a");
    link.className = "hand";
    link.href = report.path;
    link.textContent =
      typeof report.title === "string" && report.title
        ? report.title
        : "Open report";
    list.append(link);
    if (typeof report.line === "string" && report.line) {
      const note = document.createElement("p");
      note.className = "fine";
      note.textContent = report.line;
      list.append(note);
    }
  }
  const hasReports = list.childElementCount > 0;
  block.hidden = !hasReports;
  form.hidden = hasReports;
}

async function loadPlace() {
  const response = await fetch(`/api/places/${slug}`, {
    headers: { accept: "application/json" },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    store.textContent = "This store is not available.";
    gate.hidden = true;
    desk.hidden = true;
    return false;
  }
  store.textContent = body.name;
  const guides = body.guides ?? {};
  document.querySelector("#guide-price").textContent =
    guides.price ||
    "Prices are posted in the store. This page does not quote a price until you save one.";
  document.querySelector("#guide-amenities").textContent =
    guides.amenities ||
    "Pets, food, smoking, children, Wi-Fi, and the restroom are not listed until you save them.";
  document.querySelector("#guide-machine").textContent =
    guides.machineUse ||
    "Use the name on the machine. This page does not add cycle instructions until you save them.";
  const safety = document.querySelector("#safety");
  const safetyPublic = document.querySelector("#safety-public");
  if (typeof body.emergencyScript === "string" && body.emergencyScript) {
    safety.textContent = body.emergencyScript;
    safetyPublic.textContent = body.emergencyScript;
  }
  place.textContent = body.city;
  document.title = `${body.name} — FreeByrd`;
  if (
    body.hoursEnabled &&
    typeof body.openMinute === "number" &&
    typeof body.closeMinute === "number"
  ) {
    hours.textContent = `Hours are ${clock(body.openMinute)}–${clock(body.closeMinute)}. That is a setting, not a connected lock.`;
  } else {
    hours.textContent = body.storeOpen
      ? "The hours setting says open."
      : "The hours setting says closed.";
  }
  machines.replaceChildren();
  for (const machine of body.machines ?? []) {
    const option = document.createElement("option");
    option.value = machine.id;
    const shared =
      (machine.reporters ?? 0) >= 2
        ? " · reported by more than one customer"
        : "";
    option.textContent =
      machine.status === "UNAVAILABLE"
        ? `${machine.name} · marked unavailable${shared}`
        : `${machine.name}${shared}`;
    machines.append(option);
  }
  document.querySelector("#access-line").textContent =
    "You can register, ask a question, or report that you cannot get in. Registration does not prove this phone is yours, and it does not check a membership or the clock. It does not open the door. If the door check does not recognize you, choose I cannot get in. A person can help from that report.";
  document.querySelector("#help-line").textContent =
    "Hours, prices, amenities, and machine notes are answers. An answer does not open a report. Email, text, and phone are not connected, so this page is the channel.";
  document.querySelector("#report-line").textContent =
    "A report is what you saw. It is not a verified equipment fact. The next step is written on the report page. Your words stay in the thread and are not asked for again.";
  document.querySelector("#remedy-line").textContent =
    "If a card was charged, say so in the report. Customer Service requests any refund. No money is sent from this page. Cash and coin are handled by a person at the store.";
  document.querySelector("#close-line").textContent =
    "The report, any remedy, any message, an acknowledgement, a resolution, and closing are separate. A message does not close the report, and nothing here is called fixed.";
  const wdf = document.querySelector("#wdf");
  wdf.replaceChildren();
  const seams = Array.isArray(body.wdf) ? body.wdf : [];
  const offered = seams.some((seam) => seam.state && seam.state !== "UNKNOWN");
  if (!offered) {
    const line = document.createElement("p");
    line.textContent =
      "Wash-dry-fold is not set up at this store. Store entry, the restricted zone, and order release are not offered. Nothing is released.";
    wdf.append(line);
  } else {
    for (const seam of seams) {
      const line = document.createElement("p");
      line.textContent =
        typeof seam.meaning === "string"
          ? seam.meaning
          : "This result is unknown. Nothing is released.";
      wdf.append(line);
    }
  }
  return true;
}

async function loadMe() {
  const response = await fetch(`/api/places/${slug}/me`, {
    headers: { accept: "application/json" },
  });
  const body = await response.json().catch(() => ({}));
  if (!body.registered) {
    showRegister();
    return;
  }
  if (body.door === "verify") {
    showVerify(body.code, body.codeDelivery);
    return;
  }
  if (body.door === "needed") {
    showDoor(body.name);
    return;
  }
  showDesk(body);
}

async function leave() {
  await fetch(`/api/places/${slug}/me`, { method: "DELETE" });
  register.reset();
  gateError.textContent = "";
  doorError.textContent = "";
  showRegister();
}

register.addEventListener("submit", async (event) => {
  event.preventDefault();
  gateError.textContent = "";
  const data = new FormData(register);
  const response = await fetch(`/api/places/${slug}/register`, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({
      name: data.get("name"),
      phone: data.get("phone"),
      email: data.get("email") || "",
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (response.status === 429) {
    gateError.textContent =
      "Too many attempts from this connection. Wait a few minutes.";
    return;
  }
  if (!response.ok) {
    gateError.textContent =
      "Use your name and a mobile number. Email is optional. If you add one, use a full address.";
    return;
  }
  if (body.door === "verify") {
    showVerify(body.code, body.codeDelivery);
    return;
  }
  if (body.door === "needed") {
    showDoor(body.name);
    return;
  }
  showDesk(body);
});

verify.addEventListener("submit", async (event) => {
  event.preventDefault();
  verifyError.textContent = "";
  const data = new FormData(verify);
  const response = await fetch(`/api/places/${slug}/verify`, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ code: data.get("code") }),
  });
  const body = await response.json().catch(() => ({}));
  if (response.status === 429) {
    verifyError.textContent =
      "Too many attempts from this connection. Wait a few minutes.";
    return;
  }
  if (!response.ok || body.door !== "needed") {
    verifyError.textContent =
      "That code does not match. Use the test code shown on this page.";
    return;
  }
  showDoor(body.name);
});

door.addEventListener("submit", async (event) => {
  event.preventDefault();
  doorError.textContent = "";
  const response = await fetch(`/api/places/${slug}/door`, {
    method: "POST",
    headers: { accept: "application/json" },
  });
  const body = await response.json().catch(() => ({}));
  if (response.status === 429) {
    doorError.textContent =
      "Too many attempts from this connection. Wait a few minutes.";
    return;
  }
  if (!response.ok || body.door === "needed") {
    doorError.textContent =
      response.status === 401
        ? "The door check did not recognize this phone."
        : "The door check did not recognize this phone. Unlock was not asked.";
    return;
  }
  showDesk(body);
});

document.querySelector("#door-help").addEventListener("click", () => {
  showDesk({ name: returnName, door: "help", openReports: [] });
  const access = form.querySelector('input[value="ACCESS_HELP"]');
  if (access) access.checked = true;
  form.hidden = false;
  form.dispatchEvent(new Event("change"));
  form.querySelector("textarea")?.focus();
});
document.querySelector("#not-me").addEventListener("click", () => {
  void leave();
});
document.querySelector("#not-me-verify").addEventListener("click", () => {
  void leave();
});
document.querySelector("#not-me-desk").addEventListener("click", () => {
  void leave();
});
document.querySelector("#report-else").addEventListener("click", () => {
  form.hidden = false;
  form.querySelector("textarea")?.focus();
});

document.querySelector("#ask-hours").addEventListener("click", () => {
  const answer = document.querySelector("#hours-answer");
  answer.hidden = false;
  answer.textContent = `${hours.textContent} No report was opened.`;
});

const lookup = document.querySelector("#lookup");

function machineReport(kind) {
  return kind === "WILL_NOT_START" || kind === "CARD_NO_START";
}

form.addEventListener("change", () => {
  const kind = new FormData(form).get("kind");
  lookup.hidden = !machineReport(kind);
  let room = machines.querySelector("option[value='']");
  if (kind === "WET_FLOOR" || kind === "ACCESS_HELP") {
    if (!room) {
      room = document.createElement("option");
      room.value = "";
      room.textContent = "The room, not one machine";
      machines.prepend(room);
    }
    machines.value = "";
    machines.required = false;
    return;
  }
  room?.remove();
  machines.required = true;
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  error.textContent = "";
  const data = new FormData(form);
  const response = await fetch(`/api/places/${slug}/reports`, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({
      machineId: data.get("machineId") || null,
      kind: data.get("kind"),
      text: data.get("text"),
      lookup: machineReport(data.get("kind"))
        ? {
            when: data.get("when") || "",
            paid: data.get("paid") || "",
            amount: data.get("amount") || "",
            last4: data.get("last4") || "",
          }
        : {},
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (response.status === 401) {
    error.textContent =
      "Register, or check in at the door, before sending a report.";
    await loadMe();
    return;
  }
  if (response.ok && body.recorded === true && body.path === null) {
    form.hidden = true;
    form.reset();
    await loadMe();
    const line =
      "Your request for help is recorded for the owner. The door did not open and nobody was sent. Enter your code to follow it. If you are in danger, call 911 yourself.";
    const shown = document.querySelector("#verify-error");
    if (shown && !shown.closest("[hidden]")) shown.textContent = line;
    else error.textContent = line;
    return;
  }
  if (!response.ok || typeof body.path !== "string") {
    error.textContent =
      response.status === 429
        ? "Too many reports from this connection. Wait a few minutes."
        : response.status === 400
          ? "This store is not taking that report."
          : "That report was not sent.";
    return;
  }
  location.assign(body.path);
});

void loadPlace().then((open) => {
  if (open) return loadMe();
  return undefined;
});
