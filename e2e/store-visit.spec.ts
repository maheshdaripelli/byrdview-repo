import { expect, test, type Page } from "@playwright/test";
import {
  customer,
  fileReport,
  nextPhone,
  registerCustomer,
  fillStoreSetup,
  registerStore,
  signIn,
  stamp,
} from "./support.js";

const ownerState = "e2e/.auth/owner.json";

test.describe.configure({ mode: "serial" });
test.use({ storageState: ownerState });

let storeName = "";
let helpPath = "";
let ownerEmail = "";
let ownerPassword = "";
let firstTalk = "";
let secondTalk = "";
let cardTalk = "";
let firstName = "";
let firstPhone = "";
let willNotStart = "";
let cardWords = "";

test.beforeAll(async ({ browser }) => {
  storeName = `Regression Wash ${stamp()}`;
  const context = await browser.newContext();
  const page = await context.newPage();
  const store = await registerStore(page, storeName);
  helpPath = store.helpPath;
  ownerEmail = store.email;
  ownerPassword = store.password;
  await expect(
    page.getByText("Open all day until closing hours are set"),
  ).toBeVisible();
  await context.storageState({ path: ownerState });
  await context.close();
});

async function owner(page: Page) {
  await page.goto("/");
  await expect(page.locator("#store-name")).toHaveText(storeName);
}

test("a first visit can report a machine and is not told a refund was sent", async ({
  browser,
  page,
}) => {
  firstName = "First Customer";
  firstPhone = nextPhone();
  willNotStart = `Washer did not start ${stamp()}`;
  const visit = await customer(browser, helpPath, storeName);
  await expect(
    visit.page.getByRole("textbox", { name: "Test code" }),
  ).toBeHidden();
  await registerCustomer(visit.page, firstName, firstPhone);
  await expect(visit.page.getByText("The door did not open.")).toBeVisible();
  await visit.page.getByRole("button", { name: "What are the hours?" }).click();
  await expect(visit.page.getByText("No report was opened.")).toBeVisible();
  await expect(visit.page).toHaveURL(/\/s\//);
  firstTalk = await fileReport(
    visit.page,
    "It did not start",
    willNotStart,
    "washer-1",
    { when: "Just now", paid: "Card", amount: "About $5", last4: "0148" },
  );
  await expect(
    visit.page
      .locator(".bubble")
      .filter({ hasText: "You told us Washer 1 did not start" }),
  ).toBeVisible();
  await expect(visit.page.locator("#state")).toContainText(
    "Nothing is verified yet.",
  );
  await expect(visit.page.getByText("No refund has been sent")).toHaveCount(0);
  await expect(
    visit.page.getByText("This is what you said. It is not a verified charge."),
  ).toBeVisible();
  await visit.context.close();
  await owner(page);
  await expect(page.getByText(willNotStart)).toBeVisible();
  await expect(
    page.getByText(
      "This is what the customer said. It is not a verified charge.",
    ),
  ).toBeVisible();
  await expect(page.getByText("Next step: the store replies.")).toBeVisible();
  await page.getByLabel("Quiet hours start").fill("22:00");
  await page.getByLabel("Quiet hours end").fill("07:00");
  await page.getByRole("button", { name: "Save quiet hours" }).click();
  await expect(page.getByText("No message is sent.")).toBeVisible();
  await expect(page.locator("#notices input[type=checkbox]").first()).toBeDisabled();
  await expect(page.locator("#notices input[type=checkbox]").first()).toBeChecked();
  await expect(page.getByText(firstName)).toBeVisible();
  await expect(
    page.getByText(`number ending ${firstPhone.slice(-4)}`),
  ).toBeVisible();
});

test("a return visit shows the test code and the door check does not move the lock", async ({
  browser,
}) => {
  const visit = await customer(browser, helpPath, storeName);
  await registerCustomer(visit.page, firstName, firstPhone);
  await expect(
    visit.page.getByRole("heading", { name: "Use the test code" }),
  ).toBeVisible();
  await expect(
    visit.page.getByRole("heading", { name: firstName }),
  ).toHaveCount(0);
  const code = await visit.page.locator("#test-code").innerText();
  expect(code).toMatch(/^[0-9]{6}$/);
  await expect(visit.page.getByLabel("Test code")).toHaveValue(code);
  await expect(visit.page.getByText("No text was sent.")).toBeVisible();
  const blocked = await visit.page.request.post(
    `/api/places/${helpPath.slice(3)}/reports`,
    {
      data: {
        machineId: "washer-1",
        kind: "WILL_NOT_START",
        text: "Before the door check.",
      },
    },
  );
  expect(blocked.status()).toBe(401);
  await visit.page.getByRole("button", { name: "Continue" }).click();
  await expect(
    visit.page.getByRole("heading", { name: `Welcome back, ${firstName}` }),
  ).toBeVisible();
  await visit.page
    .getByRole("button", { name: "Check me at the door" })
    .click();
  await expect(visit.page.getByText("The lock did not move.")).toBeVisible();
  await expect(
    visit.page.getByRole("heading", { name: "Open reports" }),
  ).toBeVisible();
  await expect(visit.page.locator("#open-list a[href^='/talk/']")).toHaveCount(
    1,
  );
  await expect(
    visit.page.getByRole("button", { name: "Send to the store" }),
  ).toBeHidden();
  await visit.page
    .getByRole("button", { name: "Report something else" })
    .click();
  await expect(
    visit.page.getByRole("button", { name: "Send to the store" }),
  ).toBeVisible();
  await visit.context.close();
});

test("a second customer gets a separate report and the machine is only suspected", async ({
  browser,
  page,
}) => {
  const secondName = "Second Customer";
  const secondWords = `Second washer report ${stamp()}`;
  const visit = await customer(browser, helpPath, storeName);
  await registerCustomer(visit.page, secondName, nextPhone());
  secondTalk = await fileReport(visit.page, "It did not start", secondWords);
  expect(secondTalk).not.toBe(firstTalk);
  await visit.context.close();
  const listed = await customer(browser, helpPath, storeName);
  await expect(listed.page.locator("option[value=washer-1]")).toContainText(
    "reported by more than one customer",
  );
  await listed.context.close();
  await owner(page);
  const suspected = page.locator("article.machine-card");
  await expect(page.locator("main article").first()).toHaveClass(
    /machine-card/,
  );
  await expect(suspected).toContainText("2 open reports");
  await expect(suspected).toContainText(
    "Suspected out of service — pending review. More than one customer reported this machine. Each report stays its own thread. That is not a verified failure.",
  );
  await expect(suspected.locator("a[href^='/desk/']")).toHaveCount(2);
  await expect(page.locator("a[href^='/talk/']")).toHaveCount(0);
  await expect(page.getByText(secondWords)).toBeVisible();
  await expect(page.getByText(willNotStart)).toBeVisible();
});

test("seeing a report does not tell the customer it was seen, and closing it needs a reason", async ({
  page,
}) => {
  await owner(page);
  const card = page.locator("article").filter({ hasText: willNotStart });
  await card.getByRole("button", { name: "I've seen this" }).click();
  await page.goto(firstTalk);
  await expect(page.getByText("Seen on the open list")).toHaveCount(0);
  await page.goto("/");
  const leaving = page.locator("article").filter({ hasText: willNotStart });
  await leaving
    .getByLabel("Why this is leaving the desk")
    .fill("The pump was empty.");
  await leaving.getByRole("button", { name: "Take it off this desk" }).click();
  await expect(page.getByText(willNotStart)).toHaveCount(0);
  await page.locator("#quiet").evaluate((node) => {
    if (node instanceof HTMLDetailsElement) node.open = true;
  });
  await expect(page.getByText("The pump was empty.")).toBeVisible();
  await page.goto(firstTalk);
  const closed = page.locator(".bubble").filter({
    hasText: "The store closed this report: The pump was empty.",
  });
  await expect(closed).toBeVisible();
  await expect(closed).toHaveClass(/store/);
  await expect(closed).not.toHaveClass(/\bcustomer\b/);
  await expect(page.getByText("Nothing is verified as fixed")).toBeVisible();
  await page.goto("/");
  await page.locator("#quiet").evaluate((node) => {
    if (node instanceof HTMLDetailsElement) node.open = true;
  });
  await page.getByRole("button", { name: "Put it back on the desk" }).click();
  await page.goto(firstTalk);
  await expect(
    page.getByText(
      "The store put this report back on the desk. Nothing is verified.",
    ),
  ).toBeVisible();
});

test("a card report can request a refund once, and only up to the store ceiling", async ({
  browser,
  page,
}) => {
  await owner(page);
  await page.goto("/configure");
  await expect(page.getByText("The platform ceiling is $10.")).toBeVisible();
  await page.getByLabel("Credit limit in dollars").fill("4");
  const saved = page.waitForResponse(
    (response) =>
      response.url().includes("/api/settings") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Save limit" }).click();
  expect((await saved).ok()).toBeTruthy();
  await expect(page.getByLabel("Credit limit in dollars")).toHaveAttribute(
    "max",
    "10",
  );
  const rejected = await page.evaluate(async () => {
    const response = await fetch("/api/settings", {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify({ creditLimitCents: 1100 }),
    });
    return response.status;
  });
  expect(rejected).toBe(400);
  await page.reload();
  await expect(page.getByLabel("Credit limit in dollars")).toHaveValue("4.00");

  cardWords = `Card was charged ${stamp()}`;
  const visit = await customer(browser, helpPath, storeName);
  await registerCustomer(visit.page, "Card Customer", nextPhone());
  cardTalk = await fileReport(
    visit.page,
    "My card was charged and it did not start",
    cardWords,
  );
  const opening = visit.page
    .locator(".bubble")
    .filter({ hasText: "capped at $4.00" });
  await expect(opening).toBeVisible();
  await expect(opening).toContainText("No refund has been sent.");
  await visit.context.close();

  await page.goto("/service");
  const card = page.locator("article").filter({ hasText: cardWords });
  await card.getByLabel("Refund amount in dollars").fill("5");
  await card
    .getByLabel("Why this refund is requested")
    .fill("Above the store ceiling");
  await card.getByRole("button", { name: "Record a refund request" }).click();
  await expect(
    card.getByText("That amount is over the ceiling."),
  ).toBeVisible();
  await card.getByLabel("Refund amount in dollars").fill("4");
  await card
    .getByLabel("Why this refund is requested")
    .fill("Card charged, machine did not start");
  await card.getByRole("button", { name: "Record a refund request" }).click();
  await expect(card.getByText("Refund request recorded.")).toBeVisible();
  await expect(card.getByText("Nothing was verified.")).toBeVisible();
  await page.reload();
  const again = page.locator("article").filter({ hasText: cardWords });
  await again.getByLabel("Refund amount in dollars").fill("4");
  await again
    .getByLabel("Why this refund is requested")
    .fill("Asked a second time");
  await again.getByRole("button", { name: "Record a refund request" }).click();
  await expect(
    again.getByText("A refund request is already recorded."),
  ).toBeVisible();
  await page.goto(cardTalk);
  await expect(
    page.getByText("You asked about a refund of $4.00."),
  ).toBeVisible();
  await expect(page.getByText("No money has been sent.")).toBeVisible();
});

test("asking the Virtual GM is saved when that connection is absent", async ({
  page,
}) => {
  await owner(page);
  await page.goto("/service");
  const card = page.locator("article").filter({ hasText: cardWords });
  await card.getByRole("button", { name: "Ask the Virtual GM" }).click();
  const status = page.getByRole("status");
  await expect(status).toContainText("No refund was posted.");
  await expect(status).toHaveText(
    /Asked\. State PENDING\. No refund was posted\.|The Virtual GM is not connected\. The question is saved\. No refund was posted\./,
  );
});

test("a person's note is recorded as the store", async ({ page }) => {
  await owner(page);
  await page.goto("/manager");
  const card = page.locator("article").filter({ hasText: willNotStart });
  await card
    .getByPlaceholder("What you are following up")
    .fill("Checked the drum.");
  await card.getByRole("button", { name: "Keep a note" }).click();
  await expect(
    page.getByText("Note kept. It does not verify the outcome."),
  ).toBeVisible();
  await expect(card.getByText("Owner: Checked the drum.")).toBeVisible();
  await expect(
    card.getByText("Virtual manager: Checked the drum."),
  ).toHaveCount(0);
});

test("a customer who cannot get in reaches the owner and the door stays shut", async ({
  browser,
  page,
}) => {
  const words = `Cannot get in ${stamp()}`;
  const visit = await customer(browser, helpPath, storeName);
  await registerCustomer(visit.page, "Door Customer", nextPhone());
  await fileReport(visit.page, "I cannot get in", words);
  await expect(
    visit.page.getByText("You reported that the door did not open"),
  ).toBeVisible();
  await expect(
    visit.page.getByText("The lock is not connected from here."),
  ).toBeVisible();
  await visit.context.close();
  await owner(page);
  await expect(
    page.locator(".kicker").filter({ hasText: "Needs you" }).first(),
  ).toBeVisible();
  await expect(page.getByText(words)).toBeVisible();
  await expect(
    page.getByText("Next step: you. Seeing this is not acceptance"),
  ).toBeVisible();
  const card = page.locator("article").filter({ hasText: words });
  await card.getByRole("button", { name: "I will look" }).click();
  await expect(card.getByText("You will look.")).toBeVisible();
  await expect(card.getByText(words)).toBeVisible();
  await expect(card.getByText("No money was sent")).toBeVisible();
});

test("adding a person shows the password once and that person can sign in", async ({
  browser,
  page,
}) => {
  await owner(page);
  await page.goto("/team");
  await expect(page.getByText("No email is sent.")).toBeVisible();
  const email = `attendant-${stamp()}@example.com`;
  await page.getByLabel("Name").fill("Floor Attendant");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Customer Service").check();
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await page.getByRole("button", { name: "Register this person" }).click();
  const status = page.getByRole("status");
  await expect(status).toContainText("No email was sent.");
  await expect(status).toContainText("shown only now");
  const shown = await status.innerText();
  const secret = shown.match(/shown only now: (\S+)/)?.[1];
  expect(secret).toBeTruthy();
  await page.reload();
  await expect(page.getByRole("status")).not.toContainText(secret ?? "missing");
  const attendant = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  const desk = await attendant.newPage();
  await signIn(desk, email, secret ?? "", /\/service$/);
  await expect(desk.locator("#store-name")).toHaveText(storeName);
  await expect(desk.getByRole("link", { name: "Owner" })).toHaveCount(0);
  await expect(desk.getByRole("link", { name: "Virtual GM" })).toHaveCount(0);
  await desk.goto("/");
  await expect(desk).toHaveURL(/\/service$/);
  const denied = await desk.request.post("/api/settings", {
    data: { storeOpen: false, hoursEnabled: false },
  });
  expect(denied.status()).toBe(403);
  await attendant.close();
});

test("a custom problem stays on the store that added it", async ({
  browser,
  page,
}) => {
  const title = `Regression problem ${stamp()}`;
  await owner(page);
  await page.goto("/configure");
  await page.getByLabel("Name").fill(title);
  await page
    .getByLabel("What it means")
    .fill("Only this store should see this problem.");
  await page.getByLabel("Where it comes from").selectOption("CUSTOM");
  await page.getByRole("button", { name: "Add to this store" }).click();
  await expect(page.getByText(title)).toBeVisible();

  const otherContext = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  const other = await otherContext.newPage();
  const second = await registerStore(other, `Other Wash ${stamp()}`);
  await other.goto("/configure");
  await expect(other.locator("#store-name")).toHaveText(second.storeName);
  await expect(other.getByText(title)).toHaveCount(0);
  await otherContext.close();
});

test("a report without a customer is refused", async ({ request }) => {
  const response = await request.post(
    `/api/places/${helpPath.slice(3)}/reports`,
    {
      data: {
        machineId: "washer-1",
        kind: "WILL_NOT_START",
        text: "Nobody registered.",
      },
    },
  );
  expect(response.status()).toBe(401);
  const token = firstTalk.split("/").pop();
  const port = process.env.BYRDVIEW_E2E_PORT ?? "4174";
  const open = await fetch(`http://127.0.0.1:${port}/api/talk/${token}`);
  expect(open.status).toBe(401);
  expect(await open.text()).toContain("CUSTOMER_REQUIRED");
});

test("an owner can add a second store and switch back", async ({ page }) => {
  await owner(page);
  await expect(page.getByLabel("Store")).toBeDisabled();
  await page.getByRole("link", { name: "Add a store" }).click();
  const second = `Second Wash ${stamp()}`;
  await page.getByLabel("Store name").fill(second);
  await page.getByLabel("City").fill("Austin");
  await page.getByLabel("Store address").fill("100 Congress Ave");
  await fillStoreSetup(page);
  await page.getByRole("button", { name: "Open the store" }).click();
  await expect(page.locator("#store-name")).toHaveText(storeName);
  await page.getByLabel("Store").selectOption({ label: second });
  await expect(page.locator("#store-name")).toHaveText(second);
  await page.getByLabel("Store").selectOption({ label: storeName });
  await expect(page.locator("#store-name")).toHaveText(storeName);
});

test("the owner can rename a sample machine and the customer sees it", async ({
  browser,
  page,
}) => {
  await owner(page);
  const input = page.getByLabel("Name for Washer 1");
  await input.fill("Front washer");
  await page
    .locator("form.name-row")
    .filter({ has: input })
    .getByRole("button", { name: "Save name" })
    .click();
  await expect(page.getByLabel("Name for Front washer")).toHaveValue(
    "Front washer",
  );
  const visit = await customer(browser, helpPath, storeName);
  await expect(visit.page.locator("option[value=washer-1]")).toContainText(
    "Front washer",
  );
  await visit.context.close();
});

test("a person with the Owner desk cannot approve", async ({
  browser,
  page,
}) => {
  await owner(page);
  await page.goto("/team");
  const email = `reader-${stamp()}@example.com`;
  await page.getByLabel("Name").fill("Floor Reader");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: "Owner" }).check();
  await page.getByRole("button", { name: "Register this person" }).click();
  const status = page.locator("#done");
  await expect(status).toContainText("shown only now");
  const shown = await status.innerText();
  const secret = shown.match(/shown only now: (\S+)/)?.[1];
  expect(secret).toBeTruthy();
  const reader = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  const desk = await reader.newPage();
  await signIn(desk, email, secret ?? "", /\/$/);
  await expect(desk.locator("#store-name")).toHaveText(storeName);
  await expect(desk.getByText("Next step: you.")).toBeVisible();
  await expect(desk.getByRole("button", { name: "I will look" })).toHaveCount(0);
  await expect(
    desk.getByRole("button", { name: "I will credit them in the payment system" }),
  ).toHaveCount(0);
  await expect(desk.getByRole("button", { name: "Decline" })).toHaveCount(0);
  await reader.close();
});

test("rules, connections, and questions stay short of a launch", async ({
  page,
}) => {
  await owner(page);
  await expect(page.locator("#coverage")).toContainText("This store is not calm");
  await page.goto("/connections");
  await expect(page.getByRole("heading", { name: "Connections" })).toBeVisible();
  await expect(page.getByText("Not connected.").first()).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/Rhombus|Laundroworks/);
  await page.goto("/rules");
  await expect(page.locator("#rules")).toContainText(
    "The person who opened the store approves.",
  );
  await expect(page.locator("#rules")).toContainText("No money is sent.");
  await expect(page.getByLabel("Refund ceiling in dollars")).toBeVisible();
  await expect(page.getByLabel("Hours setting is open")).toBeVisible();
  await page.getByLabel("Note on who approves").fill("Weekday mornings.");
  await page.getByRole("button", { name: "Save note on who approves" }).click();
  await expect(
    page.getByText("This does not change the rule above."),
  ).toBeVisible();
  await expect(page.locator("#rules")).toContainText(
    "The person who opened the store approves.",
  );
  await page.goto("/questions");
  await expect(page.getByText("Onboarding is not complete.")).toBeVisible();
  await expect(page.getByText("Waiting for an approved answer.").first()).toBeVisible();
  await expect(page.getByText("Q10 · waiting")).toBeVisible();
  await page.getByLabel("Answer for Q01").fill("Owner desk and Virtual GM.");
  await page.getByRole("button", { name: "Save Q01" }).click();
  await expect(page.getByText("Saved on this store.").first()).toBeVisible();
  await page.getByLabel("Answer for Q02").fill("Front desk, daytime.");
  await page.getByRole("button", { name: "Save Q02" }).click();
  await expect(page.getByText("Saved on this store.").first()).toBeVisible();
  await page.goto("/open-work");
  await expect(page.getByText("No deadline is saved.").first()).toBeVisible();
  await page.goto("/readiness");
  await expect(page.getByText("This location is not activated.")).toBeVisible();
  await page.goto("/insights");
  await expect(page.locator("#list")).toContainText(
    "This app does not call 911.",
  );
  await expect(page.locator("#list")).toContainText("Last 7 days");
  await expect(page.locator("#list")).toContainText("7 days before");
  await expect(page.getByText("A smaller count is not proof")).toBeVisible();
  await expect(page.getByText("Money sent: $0.00.")).toBeVisible();
  await expect(
    page.getByText("not a finding that anyone took money"),
  ).toBeVisible();
  await page.goto("/activity");
  await expect(
    page.getByText(
      /Nothing has left the desk|This is not a verified repair, and it is not a refund/,
    ).first(),
  ).toBeVisible();
});

test("a lost connection is labelled not current", async ({ page }) => {
  await owner(page);
  await page.context().setOffline(true);
  await expect(page.locator("#offline-note")).toBeVisible();
  await expect(page.locator("#offline-note")).toContainText("Not current");
  await page.context().setOffline(false);
  await expect(page.locator("#offline-note")).toBeHidden();
});

test("the owner can sign in again", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await signIn(page, ownerEmail, ownerPassword);
  await expect(page.locator("#store-name")).toHaveText(storeName);
});
