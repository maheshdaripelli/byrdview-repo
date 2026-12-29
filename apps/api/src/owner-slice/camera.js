/* global document, setInterval */
import { api, bindSignOut, clear, h } from "/web.js";

// Everything on this page came from the real camera over the signed webhook.
bindSignOut();
const events = document.querySelector("#events");
const realNote = document.querySelector("#real-note");
let painted = "";
const picturesOpen = new Set();

const OUTCOME = {
  ISSUE: "This went to the desk as a report. Nobody has checked it.",
  IGNORED: "Stored only. This desk does not open a report for it.",
  CAPTURED: "Stored only. The desk did not recognize what was sent.",
};

function when(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
}

function saw(activities) {
  return activities
    .map((name) => name.toLowerCase().replaceAll("_", " "))
    .join(", ");
}

function showPicture(holder, item) {
  clear(holder);
  const image = document.createElement("img");
  image.alt = `Still picture from ${item.cameraName || "the camera"} at ${when(item.at)}`;
  image.className = "still";
  image.addEventListener("error", () => {
    clear(holder);
    picturesOpen.delete(item.id);
    holder.append(
      h(
        "p",
        "fine",
        "No picture came back for that moment. The camera may not have kept it, or the lookup was refused.",
      ),
    );
  });
  image.src = `/api/camera/events/${item.id}/picture`;
  holder.append(image);
  holder.append(
    h(
      "p",
      "fine",
      "Fetched from Rhombus for this view. This desk does not keep the picture.",
    ),
  );
}

function eventCard(item, lookups) {
  const card = h("article", "card");
  card.append(h("div", "kicker", "Real camera · Rhombus · unverified"));
  card.append(
    h(
      "div",
      "title",
      item.ruleName ||
        item.summary ||
        (item.shape === "RULE" ? "A camera rule fired" : "Camera alert"),
    ),
  );
  const where = [
    item.cameraName ? `Camera: ${item.cameraName}` : "",
    when(item.at),
  ]
    .filter(Boolean)
    .join(" · ");
  if (where) card.append(h("p", "when", where));
  if (item.ruleName && item.summary)
    card.append(h("p", "detail", item.summary));
  if (item.activities.length)
    card.append(
      h("p", "detail", `The camera reported: ${saw(item.activities)}.`),
    );
  if (item.detail) card.append(h("p", "detail", item.detail));
  card.append(h("p", "fine", OUTCOME[item.outcome] ?? "Stored."));
  if (lookups && item.picture) {
    const holder = h("div");
    if (picturesOpen.has(item.id)) {
      showPicture(holder, item);
    } else {
      const button = h("button", "secondary", "Show the picture");
      button.type = "button";
      button.addEventListener("click", () => {
        picturesOpen.add(item.id);
        showPicture(holder, item);
      });
      holder.append(button);
    }
    card.append(holder);
  }
  return card;
}

async function loadEvents() {
  let body;
  try {
    body = await api("/api/camera/events", { scope: "stay" });
  } catch {
    realNote.textContent = "The camera deliveries were not loaded.";
    return;
  }
  const list = body.events ?? [];
  const lookups = body.lookups === true;
  const stamp = JSON.stringify(body);
  if (stamp === painted) return;
  painted = stamp;
  const names = lookups
    ? "Rhombus lookups are on, so rule names, camera names and pictures come from Rhombus."
    : "Rhombus lookups are off, so rule names, camera names and pictures are not shown.";
  realNote.textContent = list.length
    ? `These came from Rhombus over the signed webhook. The latest ${list.length} are shown. ${names}`
    : `No signed delivery from the camera is stored. That is not a calm store. ${names}`;
  clear(events);
  for (const item of list) events.append(eventCard(item, lookups));
}

document.querySelector("#refresh").addEventListener("click", () => {
  void loadEvents();
});

const store = await api("/api/store");
document.querySelector("#store-name").textContent = store.store.name;
await loadEvents();
setInterval(() => {
  if (!document.hidden) void loadEvents();
}, 20000);
