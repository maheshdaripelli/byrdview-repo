import { test, expect, Browser } from '@playwright/test';
import { createCustomer, createOwner, followItems, report, signIn, talk } from '../support/api';

/**
 * Owner journey 06 (Review exceptions) and customer journey 04–05 (Request remedy, Escalate and close),
 * through the Virtual GM and Customer Service screens.
 */

async function ownerPage(browser: Browser, email: string) {
  const api = await signIn(email);
  const ctx = await browser.newContext({ storageState: await api.storageState() });
  return ctx.newPage();
}

test('Virtual GM shows the same open work, keeps a note, and has no refund button', async ({ browser }) => {
  const owner = await createOwner('vgm');
  const cust = await createCustomer(owner.slug, 'QA VGM Customer');
  await report(cust, 'washer-1', 'WILL_NOT_START', 'Regression: VGM view');

  const p = await ownerPage(browser, owner.email);
  await p.goto('/manager');
  await expect(p.getByText('The open work, unverified.')).toBeVisible();
  await expect(p.getByText('1 open')).toBeVisible();
  await expect(p.getByText('Machine will not start · Washer 1')).toBeVisible();
  await expect(p.getByRole('button', { name: /refund/i })).toHaveCount(0);

  await p.getByPlaceholder('What you are following up').fill('Regression note: vendor tomorrow');
  await p.getByRole('button', { name: 'Keep a note' }).click();
  await expect(p.getByText('Note kept. It does not verify the outcome.')).toBeVisible();
  await expect(p.getByText(/Regression note: vendor tomorrow/)).toBeVisible();

  // A note does not close or verify the issue.
  const s = await (await owner.ctx.get('/api/store')).json();
  expect(s.situations.find((x: any) => x.machineId === 'washer-1').status).toBe('OPEN');
});

test('Customer Service replies to the thread and records a refund request that does not send money', async ({ browser }) => {
  const owner = await createOwner('csa');
  const cust = await createCustomer(owner.slug, 'QA CSA Customer');
  const rep = await report(cust, 'washer-2', 'CARD_NO_START', 'My card was charged and it did not start.');

  const p = await ownerPage(browser, owner.email);
  await p.goto('/service');
  await expect(p.getByText(/CARD TAKEN, CYCLE DID NOT START · WASHER 2/i)).toBeVisible();

  // Reply reaches the customer thread.
  const reply = 'Regression reply: we have logged a refund request.';
  await p.getByPlaceholder('Tell the customer. This does not close the issue.').first().fill(reply);
  await p.getByRole('button', { name: 'Send to the customer' }).first().click();
  await expect.poll(async () => (await talk(cust.ctx, rep.path)).messages.some((m) => m.body === reply)).toBe(true);

  // Refund request is recorded, not sent.
  await p.getByRole('button', { name: 'Record a refund request' }).first().click();
  await expect(p.getByText(/Refund request recorded\. A person still has to submit it in the laundry portal\./)).toBeVisible();
  const items = await followItems(owner);
  expect(items.filter((i: any) => i.kind === 'REFUND_REQUESTED').length).toBeGreaterThanOrEqual(1);

  // Owner desk counts requests as recorded, none sent.
  await p.goto('/');
  await expect(p.getByText(/refund requests? recorded, none sent/)).toBeVisible();

  // The issue is still open; nothing verified.
  const s = await (await owner.ctx.get('/api/store')).json();
  expect(s.situations.find((x: any) => x.machineId === 'washer-2').status).toBe('OPEN');
});

test('a plain "did not start" report offers no refund button in Customer Service', async ({ browser }) => {
  const owner = await createOwner('csa-norefund');
  const cust = await createCustomer(owner.slug, 'QA No Refund');
  await report(cust, 'washer-3', 'WILL_NOT_START', 'Regression: no charge mentioned');
  const p = await ownerPage(browser, owner.email);
  await p.goto('/service');
  await expect(p.getByText(/MACHINE WILL NOT START · WASHER 3/i)).toBeVisible();
  await expect(p.getByRole('button', { name: 'Record a refund request' })).toHaveCount(0);
});
