/* global document, FormData */
import { api, bindDeskNav, bindOffline, bindStoreSwitcher } from "/web.js";

const form = document.querySelector("#form");
const diaryForm = document.querySelector("#diary-form");
const diary = document.querySelector("#diary");
const drills = document.querySelector("#drills");
const saved = document.querySelector("#saved");
const error = document.querySelector("#error");

void bindStoreSwitcher();
void bindDeskNav();
bindOffline();

document.querySelector("#sign-out").addEventListener("click", async () => {
  await api("/api/session", { method: "DELETE" });
  location.href = "/sign-in";
});

api("/api/store").then((snapshot) => {
  document.querySelector("#store-name").textContent = snapshot.store.name;
});

function fill(body) {
  form.backupApprover.value = body.backupApprover ?? "";
  form.workGoesTo.value = body.workGoesTo ?? "";
  form.vgmMayRequest.checked = body.vgmMayRequest !== false;
  form.escalationReviewed.checked = body.escalationReviewed === true;
  form.vgmMayAct.checked = body.vgmMayAct === true;
  form.ackMinutes.value = body.ackMinutes ?? 15;
  form.fallbackMinutes.value = body.fallbackMinutes ?? 60;
  form.hoursSavedFormula.value = body.hoursSavedFormula ?? "";
  form.recordsAcknowledgement.value = body.recordsAcknowledgement ?? "";
  form.emergencyScript.value = body.emergencyScript ?? "";
  form.mfaMethod.value = body.mfaMethod === "authenticator" ? "authenticator" : "off";
  form.textPreference.value =
    body.textPreference === "text-when-connected" ? "text-when-connected" : "on-page";
  diary.replaceChildren();
  for (const entry of body.diary ?? []) {
    diary.append(document.createElement("p")).textContent =
      `${entry.at}: ${entry.text}`;
  }
  for (const node of drills.querySelectorAll("form")) node.remove();
  for (const drill of body.drills ?? []) {
    const row = document.createElement("form");
    row.className = "stack";
    const title = document.createElement("p");
    title.textContent = drill.at
      ? `${drill.title}. Recorded ${drill.at}. ${drill.note}`
      : `${drill.title}. Not recorded.`;
    const input = document.createElement("textarea");
    input.name = "drillNote";
    input.maxLength = 240;
    input.required = true;
    input.value = drill.note ?? "";
    const button = document.createElement("button");
    button.className = "text-button";
    button.type = "submit";
    button.textContent = "Record this drill";
    row.append(title, input, button);
    row.addEventListener("submit", async (event) => {
      event.preventDefault();
      error.textContent = "";
      const next = await api("/api/decisions", {
        method: "POST",
        body: JSON.stringify({
          drillId: drill.id,
          drillNote: new FormData(row).get("drillNote"),
        }),
      });
      fill(next);
    });
    drills.append(row);
  }
}

async function load() {
  fill(await api("/api/decisions"));
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  saved.textContent = "";
  error.textContent = "";
  const data = new FormData(form);
  try {
    const next = await api("/api/decisions", {
      method: "POST",
      body: JSON.stringify({
        backupApprover: data.get("backupApprover") || "",
        workGoesTo: data.get("workGoesTo") || "",
        vgmMayRequest: data.get("vgmMayRequest") === "on",
        escalationReviewed: data.get("escalationReviewed") === "on",
        vgmMayAct: data.get("vgmMayAct") === "on",
        ackMinutes: Number(data.get("ackMinutes")),
        fallbackMinutes: Number(data.get("fallbackMinutes")),
        hoursSavedFormula: data.get("hoursSavedFormula") || "",
        recordsAcknowledgement: data.get("recordsAcknowledgement"),
        emergencyScript: data.get("emergencyScript"),
        mfaMethod: data.get("mfaMethod"),
        textPreference: data.get("textPreference"),
      }),
    });
    fill(next);
    const askedAct = data.get("vgmMayAct") === "on";
    const askedReview = data.get("escalationReviewed") === "on";
    saved.textContent =
      askedAct && !askedReview
        ? "Saved. Acting stays off until the escalation list is reviewed. No lock moved and nothing is verified."
        : "Saved. The return code stays on the customer page. Sign-in still uses the password. No text was sent.";
  } catch (caught) {
    error.textContent =
      caught.message === "NOT_OPERATOR"
        ? "Only the person who opened the account can change these decisions."
        : "Those decisions were not saved.";
  }
});

diaryForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  error.textContent = "";
  const next = await api("/api/decisions", {
    method: "POST",
    body: JSON.stringify({ diaryText: new FormData(diaryForm).get("diaryText") }),
  });
  diaryForm.reset();
  fill(next);
});

void load();
