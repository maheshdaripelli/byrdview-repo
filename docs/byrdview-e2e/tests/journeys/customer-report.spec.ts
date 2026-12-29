import { test, expect, Browser } from '@playwright/test';
import { createOwner, fictionalPhone, signIn } from '../support/api';

/**
 * Customer journey 01–03 and owner journey 05, through the UI:
 * first visit → report a washer → thread → owner desk shows it → "I've seen this" keeps it open.
 * Runs on desktop and on a phone viewport (see playwright.config.ts).
 */

async function ownerPage(browser: Browser, email: string) {
  const api = await signIn(email);
  const state = await api.storageState();
  const ctx = await browser.newContext({ storageState: state });
  return ctx.newPage();
}

test('customer reports a washer that did not start; owner sees it and marks it seen', async ({ browser }) => {
  const owner = await createOwner('cust-journey');
  const phone = fictionalPhone();
  const last4 = phone.slice(-4);

  // ---- Customer (own browser context = own phone)
  const customerCtx = await browser.newContext();
  const c = await customerCtx.newPage();
  await c.goto(`/s/${owner.slug}`);
  await expect(c.getByRole('heading', { name: owner.storeName })).toBeVisible();
  await c.locator('input[name="name"]').fill('QA Journey Customer');
  await c.locator('input[name="phone"]').fill(phone);
  await c.getByRole('button', { name: 'Register' }).click();

  // Help sheet: registered, door not opened, no refund from this page.
  await expect(c.getByText(/Registered on this phone/)).toBeVisible();
  await expect(c.getByText(/The door did not open/)).toBeVisible();
  await expect(c.getByText(/A refund is not sent from this page/)).toBeVisible();

  // An FAQ visit alone must not open an issue (S06-AC-04 / S03-AC-01).
  const before = await (await owner.ctx.get('/api/store')).json();
  expect(before.situations.filter((s: any) => s.status === 'OPEN')).toHaveLength(0);

  // Report Washer 1: "It did not start"
  await c.locator('select[name="machineId"]').selectOption('washer-1');
  await c.locator('input[name="kind"][value="WILL_NOT_START"]').check();
  await c.locator('textarea[name="text"]').fill('Regression: washer 1 did not start.');
  await c.getByRole('button', { name: 'Send to the store' }).click();

  // Thread opens; nothing is called fixed; no refund sent.
  await expect(c).toHaveURL(/\/talk\/[a-f0-9]{32}$/);
  await expect(c.getByText('Machine will not start · Washer 1')).toBeVisible();
  await expect(c.getByText('Regression: washer 1 did not start.')).toBeVisible();
  const threadText = (await c.locator('main').innerText()).toLowerCase();
  // No positive claim that the machine is fixed or money was sent.
  expect(threadText).not.toMatch(/\b(is|was|has been) (fixed|repaired)\b/);
  expect(threadText).not.toMatch(/(?<!no )refund (has been|was) (sent|issued)/);
  expect(threadText).toContain('no refund is sent');

  // ---- Owner
  const o = await ownerPage(browser, owner.email);
  await o.goto('/');
  await expect(o.getByText('Machine will not start · Washer 1')).toBeVisible();
  await expect(o.getByText(`QA Journey Customer · number ending ${last4}`)).toBeVisible();

  await o.getByRole('button', { name: "I've seen this" }).first().click();
  await expect(o.getByText(/Seen on the open list\. The outcome is not verified\./).first()).toBeVisible();

  // "Seen" does not close or repair: the issue stays open.
  const after = await (await owner.ctx.get('/api/store')).json();
  const sit = after.situations.find((s: any) => s.machineId === 'washer-1');
  expect(sit.status).toBe('OPEN');
});

test('customer answers page shows approved hours and emergency guidance', async ({ browser }) => {
  const owner = await createOwner('cust-faq');
  const ctx = await browser.newContext();
  const c = await ctx.newPage();
  await c.goto(`/s/${owner.slug}`);
  await c.locator('input[name="name"]').fill('QA FAQ Customer');
  await c.locator('input[name="phone"]').fill(fictionalPhone());
  await c.getByRole('button', { name: 'Register' }).click();
  await expect(c.getByText(/Hours are/)).toBeVisible();
  await expect(c.getByText(/call 911 yourself/)).toBeVisible();
  // All four report types are offered.
  for (const kind of ['WILL_NOT_START', 'CARD_NO_START', 'WET_FLOOR', 'ACCESS_HELP']) {
    await expect(c.locator(`input[name="kind"][value="${kind}"]`)).toHaveCount(1);
  }
});
