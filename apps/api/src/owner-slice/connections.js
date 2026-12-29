/* global document, location */
import { api, bindDeskNav, bindOffline, bindStoreSwitcher, h } from "/web.js";

const list = document.querySelector("#list");
void bindStoreSwitcher();
void bindDeskNav();
bindOffline();

document.querySelector("#sign-out").addEventListener("click", async () => {
  await api("/api/session", { method: "DELETE" });
  location.href = "/sign-in";
});

function resultLabel(result) {
  if (result === "NOT_SENT") return "Not sent";
  if (result === "REQUESTED") return "Requested";
  if (result === "SIMULATED_ALLOW") return "Simulated allow";
  if (result === "SIMULATED_DENY") return "Simulated deny";
  return "Unknown";
}

const mockLabel = {
  cards: "Call mock card API",
  machines: "Call mock machine API",
  wdf: "Call mock wash-dry-fold API",
  phone: "Call mock phone API",
  text: "Call mock text API",
};

function card(source) {
  const block = h("article", "card stack");
  block.append(h("div", "kicker", "Mock API"));
  block.append(h("div", "title", source.title));
  block.append(
    h(
      "p",
      "",
      `${resultLabel(source.result)}. ${source.detail} Synthetic rows: ${source.attempts}. Replace this mock later. The desk keeps the same action.`,
    ),
  );
  if (source.callable && source.path) {
    const button = h(
      "button",
      "text-button",
      mockLabel[source.source] ?? "Call mock API",
    );
    button.type = "button";
    const status = h("p", "fine", "");
    status.setAttribute("role", "status");
    button.addEventListener("click", () => {
      status.textContent = "";
      void api(source.path, { method: "POST", body: "{}" })
        .then((body) => {
          status.textContent = body.detail ?? "The mock API answered.";
        })
        .catch((caught) => {
          status.textContent =
            caught.message === "NOT_OPERATOR"
              ? "Only the person who opened the store can call this mock."
              : "The mock API did not answer.";
        });
    });
    block.append(button, status);
  }
  if (source.source === "payments") {
    block.append(
      h(
        "p",
        "fine",
        "Customer Service calls the mock refund API from a card report. This page does not send money.",
      ),
    );
  }
  return block;
}

function paint(sources) {
  list.replaceChildren();
  const retry = h("button", "text-button", "Retry every mock except refund");
  retry.type = "button";
  const retryStatus = h("p", "fine", "");
  retryStatus.setAttribute("role", "status");
  retry.addEventListener("click", () => {
    retryStatus.textContent = "";
    void api("/api/mock/retry", { method: "POST", body: "{}" })
      .then(() => {
        retryStatus.textContent =
          "Each mock was called again. The lock did not move and no money was sent.";
        return load();
      })
      .catch((caught) => {
        retryStatus.textContent =
          caught.message === "NOT_OPERATOR"
            ? "Only the person who opened the store can retry the mocks."
            : "The mocks were not called.";
      });
  });
  list.append(retry, retryStatus);
  for (const source of sources) list.append(card(source));
  list.append(
    h(
      "p",
      "fine",
      "The Virtual GM is not one of these adapters. It proposes on its own desk. Replacing an adapter does not connect it.",
    ),
  );
}

const real = document.querySelector("#real");

/**
 * The real camera. Signed deliveries arrive over the webhook. The vendor is
 * named only once a signed delivery has arrived, so a store with nothing
 * connected never shows a vendor name.
 */
function paintCamera(door) {
  const receiving = door.deliveries > 0;
  const vendor = receiving ? "Rhombus" : "the camera vendor";
  const block = h("article", "card stack");
  block.append(
    h(
      "div",
      "kicker",
      receiving
        ? "Real · Rhombus webhook · receiving"
        : "Real camera webhook · no delivery yet",
    ),
  );
  block.append(h("div", "title", receiving ? "Rhombus camera" : "Camera"));
  block.append(
    h(
      "p",
      "",
      receiving
        ? `Rhombus is sending signed deliveries to this store. ${door.deliveries} stored. ${door.issues} became a report. ${door.captured} are waiting because the shape is not recognized.${
            door.lastAt
              ? ` Latest: ${new Date(door.lastAt).toLocaleString()}.`
              : ""
          }`
        : "No signed delivery from a camera is stored yet. That is not a calm store.",
    ),
  );
  block.append(
    h(
      "p",
      "",
      door.lookups
        ? `Lookups at ${vendor} are on: rule names, camera names, what its AI answered, and one still picture when asked. They only read.`
        : `Lookups at ${vendor} are off, so rule names, camera names and pictures are not shown. The API key is not set on the server.`,
    ),
  );
  if (door.path) {
    block.append(
      h(
        "p",
        "",
        "Paste this address into the webhook action of a camera rule. The signing secret stays on the server. This page does not show it.",
      ),
    );
    block.append(h("p", "detail", `${location.origin}${door.path}`));
  }
  const link = h("a", "", "See the real deliveries on the Camera page");
  link.href = "/camera";
  const where = h("p", "");
  where.append(link);
  block.append(where);
  block.append(
    h(
      "p",
      "fine",
      "A delivery is what the camera reported. Nothing here is verified or certified, no action runs, and this desk does not know whether the camera is watching right now.",
    ),
  );
  return block;
}

/** Rhombus remote unlock for an authorized phone door check. */
function paintDoor(state) {
  const on = state.unlock === true;
  const block = h("article", "card stack");
  block.append(
    h(
      "div",
      "kicker",
      on ? "Real · Rhombus door unlock · on" : "Real door unlock · off",
    ),
  );
  block.append(h("div", "title", on ? "Rhombus door" : "Door"));
  block.append(
    h(
      "p",
      "",
      on
        ? `Remote unlock is on for door ${state.doorUuid || "…"}. An authorized customer door check asks Rhombus once. SUCCESS means the command was accepted. It is not proof the lock moved.`
        : `Remote unlock is off${state.off ? `: ${state.off}` : ""}. An authorized door check still recognizes the phone. The lock does not move.`,
    ),
  );
  block.append(
    h(
      "p",
      "fine",
      "Unauthorized visitors never call unlock. This page does not show the API key.",
    ),
  );
  return block;
}

async function load() {
  const body = await api("/api/integrations");
  paint(body.sources ?? []);
  const cards = [];
  try {
    cards.push(paintCamera(await api("/api/camera/ingress")));
  } catch {
    cards.push(h("p", "fine", "The camera connection was not loaded."));
  }
  try {
    cards.push(paintDoor(await api("/api/door")));
  } catch {
    cards.push(h("p", "fine", "The door connection was not loaded."));
  }
  real.replaceChildren(...cards);
}

const world = document.querySelector("#world");
const outbox = document.querySelector("#outbox");

function refusal(caught, fallback) {
  if (caught.message === "NOT_OPERATOR")
    return "Only the person who opened the store can change this.";
  return fallback;
}

function paintWorld(state) {
  world.replaceChildren();
  const block = h("article", "card stack");
  block.append(h("div", "kicker", "Simulated"));
  block.append(
    h("div", "title", state.on ? "The simulated store is on" : "The simulated store is off"),
  );
  block.append(h("p", "", state.line));
  if (state.on && state.lastAt)
    block.append(
      h(
        "p",
        "fine",
        `Latest scripted machine signal: ${new Date(state.lastAt).toLocaleString()}.`,
      ),
    );
  if (state.on && state.aheadHours > 0)
    block.append(
      h(
        "p",
        "fine",
        `The script has been played ${state.aheadHours} hours ahead of the clock.`,
      ),
    );
  const status = h("p", "fine", "");
  status.setAttribute("role", "status");
  const toggle = h(
    "button",
    "text-button",
    state.on ? "Turn the simulated store off" : "Turn the simulated store on",
  );
  toggle.type = "button";
  toggle.addEventListener("click", () => {
    status.textContent = "";
    toggle.disabled = true;
    void api("/api/mock-world", {
      method: "POST",
      body: JSON.stringify({ on: !state.on }),
    })
      .then((next) => {
        paintWorld(next);
        return loadOutbox();
      })
      .catch((caught) => {
        toggle.disabled = false;
        status.textContent = refusal(caught, "The simulated store was not changed.");
      });
  });
  block.append(toggle);
  if (state.on) {
    const play = h("button", "text-button", "Play the next 24 hours now");
    play.type = "button";
    play.addEventListener("click", () => {
      status.textContent = "";
      play.disabled = true;
      void api("/api/mock-world/advance", {
        method: "POST",
        body: JSON.stringify({ hours: 24 }),
      })
        .then((next) => {
          paintWorld(next);
          const played = next.played;
          world.querySelector("[role=status]").textContent = played
            ? `Played. Machine signals: ${played.signals}. New reports: ${played.incidents}. New Virtual GM proposals: ${played.proposals}. All simulated.`
            : "Nothing was due.";
        })
        .catch((caught) => {
          play.disabled = false;
          status.textContent = refusal(caught, "The script was not played.");
        });
    });
    block.append(play);
  }
  block.append(status);
  world.append(block);
}

const kindLabel = {
  RETURN_CODE: "Return code",
  SERVICE_MESSAGE: "Customer Service message",
  STAFF_INVITE: "Staff invite",
  OWNER_NOTICE: "Owner notice",
};

function paintOutbox(body) {
  outbox.replaceChildren();
  const items = body.items ?? [];
  if (items.length === 0) {
    outbox.append(
      h("p", "fine", "Nothing is waiting. No text or email was sent."),
    );
    return;
  }
  for (const item of items) {
    const block = h("article", "card stack");
    block.append(
      h(
        "div",
        "kicker",
        `${item.channel === "EMAIL" ? "Email" : "Text"} · Not sent`,
      ),
    );
    block.append(
      h("div", "title", `${kindLabel[item.kind] ?? "Message"} to ${item.to}`),
    );
    block.append(h("p", "", item.body));
    if (item.hasCode)
      block.append(
        h(
          "p",
          "detail",
          item.code
            ? `Code ${item.code}`
            : "The code is shown only to the person who opened the store.",
        ),
      );
    block.append(h("p", "fine", new Date(item.at).toLocaleString()));
    outbox.append(block);
  }
}

async function loadOutbox() {
  try {
    paintOutbox(await api("/api/outbox"));
  } catch {
    outbox.replaceChildren(h("p", "fine", "The outbox was not loaded."));
  }
}

async function loadWorld() {
  try {
    paintWorld(await api("/api/mock-world"));
  } catch {
    world.replaceChildren(
      h("p", "fine", "The simulated store was not loaded."),
    );
  }
}

api("/api/store").then(async (snapshot) => {
  document.querySelector("#store-name").textContent = snapshot.store.name;
  await Promise.all([load(), loadWorld(), loadOutbox()]);
});
