/* global document, location */
import {
  api,
  bindDeskNav,
  bindOffline,
  bindStoreSwitcher,
  h,
} from "/web.js";

const list = document.querySelector("#list");
void bindStoreSwitcher();
void bindDeskNav();
bindOffline();

document.querySelector("#sign-out").addEventListener("click", async () => {
  await api("/api/session", { method: "DELETE" });
  location.href = "/sign-in";
});

function dollars(cents) {
  return `$${(cents / 100).toFixed(2)}`;
}

function card(title, body) {
  const block = h("article", "card");
  block.append(h("div", "kicker", "Record"));
  block.append(h("div", "title", title));
  block.append(h("p", "", body));
  return block;
}

function direction(recent, previous) {
  if (recent < previous) return "Fewer than the previous 7 days.";
  if (recent > previous) return "More than the previous 7 days.";
  return "The same count as the previous 7 days.";
}

function minutesOf(label) {
  const match = /^(\d+) (minute|hour|day)/.exec(label ?? "");
  if (!match) return 0;
  const count = Number(match[1]);
  if (match[2] === "day") return count * 24 * 60;
  if (match[2] === "hour") return count * 60;
  return count;
}

function meterLine(label, value, max, tone, shown) {
  const line = h("div", "meter-line");
  line.append(h("span", "meter-key", label));
  const track = h("div", "meter");
  const fill = h("span", tone ? `meter-fill ${tone}` : "meter-fill");
  const width =
    max > 0 && value > 0 ? Math.max(8, Math.round((value / max) * 100)) : 0;
  fill.style.width = `${width}%`;
  track.append(fill);
  line.append(track);
  line.append(h("span", "meter-count", shown ?? String(value)));
  return line;
}

api("/api/store").then((snapshot) => {
  document.querySelector("#store-name").textContent = snapshot.store.name;
});

api("/api/insights").then((body) => {
  const oldest = body.oldestOpen?.[0];
  list.append(
    card(
      "How long reports stay open",
      oldest
        ? `${body.openCount} open. ${body.openLongerThanADay} have been open longer than a day. The oldest has been open ${oldest.openFor}. No deadline is saved.`
        : "Nothing is open. An empty list is not a calm store.",
    ),
  );
  if (oldest) {
    const amounts = body.oldestOpen.map((item) => minutesOf(item.openFor));
    const longest = Math.max(...amounts, 1);
    const bars = h("div", "meter-list");
    body.oldestOpen.forEach((item, index) => {
      bars.append(
        meterLine(item.title, amounts[index], longest, "", item.openFor),
      );
    });
    list.lastElementChild.append(bars);
    list.lastElementChild.append(
      h(
        "p",
        "fine",
        "The longer bar has been open longer.",
      ),
    );
  }
  list.append(
    card(
      "Who closed them",
      `${body.closedByOwner} left the owner desk. ${body.closedByVirtualGm} were closed by the Virtual GM. ${body.closedByService} were closed by Customer Service. The Virtual GM closes a report only when you have let it act and its evidence check passed. Customer Service does not close a report. A reply is not a close, and a close is not a verified repair.`,
    ),
  );
  list.append(
    card(
      "Reached the owner",
      `${body.reachedOwner} reached the owner desk. Seeing one is not acceptance.`,
    ),
  );
  list.append(
    card(
      "911",
      `Calls placed by this app: ${body.callsPlaced}. This app does not call 911. Reports that told the customer to call 911 themselves: ${body.toldToCall}.`,
    ),
  );
  const unknown = body.refundAmountUnknown ?? 0;
  const named =
    unknown > 0
      ? `Named amounts total ${dollars(body.refundRequestedCents)}. ${unknown} ${unknown === 1 ? "request has" : "requests have"} no amount stored, so this is not the whole.`
      : `totaling ${dollars(body.refundRequestedCents)} requested.`;
  list.append(
    card(
      "Money",
      `Money sent: ${dollars(body.moneySentCents)}. Refund requests on record: ${body.refundRequests}, ${named} A request is not a refund.`,
    ),
  );
  const trend = card(
    "The last 7 days against the 7 days before",
    "A smaller count is not proof the machine is fixed.",
  );
  const kinds = body.kinds ?? [];
  const peak = Math.max(
    1,
    ...kinds.flatMap((kind) => [kind.recent, kind.previous]),
  );
  const bars = h("div", "meter-list");
  for (const kind of kinds) {
    const group = h("div", "meter-row");
    group.append(h("div", "meter-name", kind.label));
    const pair = h("div", "meter-pair");
    pair.append(meterLine("Last 7 days", kind.recent, peak, ""));
    pair.append(meterLine("7 days before", kind.previous, peak, "meter-before"));
    group.append(pair);
    group.append(h("p", "fine", direction(kind.recent, kind.previous)));
    bars.append(group);
  }
  trend.append(bars);
  list.append(trend);
  const repeats = card(
    "Repeat refund requests",
    (body.repeatRefunds ?? []).length
      ? "More than one refund request from the same customer. Review it. This is not a finding that anyone took money."
      : "No customer has more than one refund request on record. That is not a finding that anyone took money.",
  );
  if (body.repeatRefunds?.length) {
    const people = h("ul", "steps");
    for (const person of body.repeatRefunds) {
      people.append(
        h(
          "li",
          "",
          `${person.name} · number ending ${person.last4} · ${person.requests} refund requests`,
        ),
      );
    }
    repeats.append(people);
  }
  list.append(repeats);
});
