import { expect, type Browser, type Page } from "@playwright/test";

const password = "regression-pass-1";

export function stamp() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

let phoneSerial = 0;

export function nextPhone() {
  phoneSerial += 1;
  const tail = `${String(Date.now()).slice(-6)}${phoneSerial}`;
  return `512${tail.slice(-7)}`;
}

export async function fillStoreSetup(page: Page) {
  await page.getByLabel("The hours setting says open").check();
  await page.getByLabel("Refund ceiling in dollars").fill("10");
  await page
    .getByLabel(
      "Card readers and the door are not connected. The camera connects later through its webhook",
    )
    .check();
}

export async function registerStore(page: Page, name: string) {
  const id = stamp();
  const email = `e2e-${id}@example.com`;
  await page.goto("/register");
  await page.getByLabel("Your name").fill("Regression Owner");
  await page.getByLabel("Business name").fill(`${name} Co`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create the operator" }).click();
  await expect(page).toHaveURL(/\/onboard$/);
  await page.getByLabel("Store name").fill(name);
  await page.getByLabel("City").fill("Austin");
  await page.getByLabel("Store address").fill("100 Regression Street");
  await fillStoreSetup(page);
  await page.getByRole("button", { name: "Open the store" }).click();
  await expect(page).toHaveURL(/\/$/);
  const help = page.getByRole("link", { name: "Customer help page" });
  await expect(help).toBeVisible();
  const helpPath = await help.getAttribute("href");
  if (!helpPath || !/^\/s\/[a-f0-9]{16}$/.test(helpPath)) {
    throw new Error("The customer help link is not a public store id.");
  }
  return { email, password, helpPath, storeName: name };
}

export async function signIn(
  page: Page,
  email: string,
  secret: string,
  home: RegExp = /\/$/,
) {
  await page.goto("/sign-in");
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(home);
}

export async function customer(
  browser: Browser,
  helpPath: string,
  storeName: string,
) {
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await page.goto(helpPath);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(storeName);
  await expect(page.getByRole("button", { name: "Register" })).toBeVisible();
  return { context, page };
}

export async function registerCustomer(
  page: Page,
  name: string,
  phone: string,
) {
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByRole("button", { name: "Register" }).click();
}

export async function fileReport(
  page: Page,
  kind: string,
  text: string,
  machineId = "washer-1",
  lookup?: { when?: string; paid?: string; amount?: string; last4?: string },
) {
  await expect(page.locator("select[name=machineId]")).toBeVisible();
  const machine = page.locator("select[name=machineId]");
  if (await machine.locator(`option[value="${machineId}"]`).count()) {
    await machine.selectOption(machineId);
  }
  await page.getByRole("radio", { name: kind, exact: true }).check();
  if (lookup?.when) await page.getByLabel("About when").fill(lookup.when);
  if (lookup?.paid)
    await page.getByLabel("How you paid").selectOption(lookup.paid);
  if (lookup?.amount)
    await page.getByLabel("About how much").fill(lookup.amount);
  if (lookup?.last4)
    await page.getByLabel("Last four digits").fill(lookup.last4);
  await page.getByLabel("What you saw").fill(text);
  await page.getByRole("button", { name: "Send to the store" }).click();
  await page.waitForURL(/\/talk\/[a-f0-9]{32}$/);
  return new URL(page.url()).pathname;
}
