import { test, expect, request as pwRequest } from '@playwright/test';
import { BASE_URL, call, createCustomer, createOwner, followItems, json, report, situationFor, slugify, talk } from './support/api';

/**
 * Regression tests for the defects found in the Nov 16, 2026 review
 * (FreeByrd_Build_Review_CONFIDENTIAL / FreeByrd_Fix_Backlog_CONFIDENTIAL.md).
 *
 * Each test asserts the CORRECT behavior. While a defect is open the test is marked
 * `knownDefect(...)` (Playwright test.fail): it is reported as "expected to fail".
 * When the fix ships, Playwright reports "expected to fail, but passed" — delete that
 * knownDefect line so the test becomes a permanent regression guard.
 *
 * Set FIXED=D1,D4 (comma list) to treat specific defects as fixed without editing code.
 */
const fixed = new Set((process.env.FIXED ?? '').split(',').map((s) => s.trim()).filter(Boolean));
function knownDefect(id: string, what: string) {
  test.fail(!fixed.has(id), `${id} open: ${what}`);
}

test('D1 (P0-01) two customers on the same machine get separate conversations', async () => {
  knownDefect('D1', 'second reporter is merged into the first customer\'s thread');
  const owner = await createOwner('d1');
  const c1 = await createCustomer(owner.slug, 'QA D1 First');
  const c2 = await createCustomer(owner.slug, 'QA D1 Second');
  const r1 = await report(c1, 'washer-1', 'WILL_NOT_START', 'D1 first customer private text');
  const r2 = await report(c2, 'washer-1', 'WILL_NOT_START', 'D1 second customer private text');

  expect(r2.path).not.toBe(r1.path);
  const t2 = await talk(c2.ctx, r2.path);
  expect(t2.messages.map((m) => m.body)).not.toContain('D1 first customer private text');
  const t1 = await talk(c1.ctx, r1.path);
  expect(t1.messages.map((m) => m.body)).not.toContain('D1 second customer private text');
});

test('D2 (P0-02) a phone number alone does not reveal or assume a customer identity', async () => {
  knownDefect('D2', 'registered number + any name returns the original customer\'s name');
  const owner = await createOwner('d2');
  const original = await createCustomer(owner.slug, 'QA D2 Original Name');
  const stranger = await pwRequest.newContext({ baseURL: BASE_URL });
  const res = await call(stranger, 'POST', `/api/places/${owner.slug}/register`, { name: 'Someone Else', phone: original.phone });
  const body = await json(res);
  expect(JSON.stringify(body)).not.toContain('QA D2 Original Name');
  // Expected after fix: a verification step is required before recognition.
  expect(body.registered === true && body.door !== 'needed').toBe(false);
});

test('D3 (P0-03) a custom problem type is visible only to the operator who created it', async () => {
  knownDefect('D3', 'custom problems are shared across all operators');
  const a = await createOwner('d3a');
  const b = await createOwner('d3b');
  const title = `D3 scope check ${Date.now()}`;
  const add = await call(a.ctx, 'POST', '/api/catalog', {
    title, summary: 'Regression scope test', source: 'MACHINE', customerFacing: false, markUnavailable: false,
  });
  expect([200, 201]).toContain(add.status());
  const bCatalog = await json<any[]>(await call(b.ctx, 'GET', '/api/catalog'));
  expect(bCatalog.map((x) => x.title)).not.toContain(title);
});

test('D4 (P0-04) recording a refund request twice creates only one request', async () => {
  knownDefect('D4', 'each click records another refund request');
  const owner = await createOwner('d4');
  const c = await createCustomer(owner.slug, 'QA D4 Customer');
  await report(c, 'washer-2', 'CARD_NO_START', 'D4 charged, no start');
  const sit = await situationFor(owner, 'washer-2');
  await Promise.all([
    call(owner.ctx, 'POST', '/api/service/refund-requests', { situationId: sit.id }),
    call(owner.ctx, 'POST', '/api/service/refund-requests', { situationId: sit.id }),
  ]);
  await call(owner.ctx, 'POST', '/api/service/refund-requests', { situationId: sit.id });
  const items = (await followItems(owner)).filter((i: any) => i.kind === 'REFUND_REQUESTED' && i.situationId === sit.id);
  expect(items).toHaveLength(1);
});

test('D5 (P0-05) credit limit above the PMD-05 $10 ceiling is rejected', async () => {
  knownDefect('D5', '$100 limit accepted');
  const owner = await createOwner('d5');
  const res = await call(owner.ctx, 'POST', '/api/settings', { creditLimitCents: 10_000 });
  expect([400, 422]).toContain(res.status());
  const s = await json(await call(owner.ctx, 'GET', '/api/store'));
  expect(s.settings.creditLimitCents ?? 0).toBeLessThanOrEqual(1000);
});

test('D6 (P0-07) a reported machine is not shown to customers as available', async () => {
  knownDefect('D6', 'reported machine stays AVAILABLE');
  const owner = await createOwner('d6');
  const c = await createCustomer(owner.slug, 'QA D6 Customer');
  await report(c, 'washer-1', 'WILL_NOT_START', 'D6 dead washer');
  const anon = await pwRequest.newContext({ baseURL: BASE_URL });
  const place = await json(await call(anon, 'GET', `/api/places/${owner.slug}`));
  const w1 = place.machines.find((m: any) => m.id === 'washer-1');
  expect(w1.status).not.toBe('AVAILABLE');
});

test('D6b (P0-01/07, OI-05) owner sees how many distinct customers reported a machine', async () => {
  knownDefect('D6b', 'second reporter invisible on the owner desk');
  const owner = await createOwner('d6b');
  const c1 = await createCustomer(owner.slug, 'QA D6b One');
  const c2 = await createCustomer(owner.slug, 'QA D6b Two');
  await report(c1, 'washer-3', 'WILL_NOT_START', 'D6b one');
  await report(c2, 'washer-3', 'WILL_NOT_START', 'D6b two');
  const s = await json(await call(owner.ctx, 'GET', '/api/store'));
  const text = JSON.stringify(s.situations.filter((x: any) => x.machineId === 'washer-3'));
  expect(text).toContain('QA D6b One');
  expect(text).toContain('QA D6b Two');
});

test('D7 (P0-06) a note written by the owner is attributed to the owner, not the Virtual GM', async () => {
  knownDefect('D7', 'actor is derived from the screen');
  const owner = await createOwner('d7');
  const c = await createCustomer(owner.slug, 'QA D7 Customer');
  await report(c, 'dryer-1', 'WILL_NOT_START', 'D7 dryer');
  const sit = await situationFor(owner, 'dryer-1');
  await call(owner.ctx, 'POST', '/api/manager/notes', { situationId: sit.id, text: 'D7 owner note' });
  const note = (await followItems(owner)).find((i: any) => i.body === 'D7 owner note');
  expect(note).toBeTruthy();
  expect(note.actor).toBe('OWNER');
});

test('D8 (P0-08) closing an issue requires a resolution reason', async () => {
  knownDefect('D8', 'close succeeds with no reason');
  const owner = await createOwner('d8');
  const c = await createCustomer(owner.slug, 'QA D8 Customer');
  await report(c, 'washer-2', 'CARD_NO_START', 'D8 charged');
  const sit = await situationFor(owner, 'washer-2');
  const res = await call(owner.ctx, 'POST', `/api/situations/${sit.id}/close`);
  expect([400, 422]).toContain(res.status());
});

test('D9 (P0-09) internal "seen" status is not sent to the customer', async () => {
  knownDefect('D9', 'owner "Seen on the open list" appears in the customer thread');
  const owner = await createOwner('d9');
  const c = await createCustomer(owner.slug, 'QA D9 Customer');
  const r = await report(c, 'washer-1', 'WILL_NOT_START', 'D9 report');
  const sit = await situationFor(owner, 'washer-1');
  await call(owner.ctx, 'POST', `/api/situations/${sit.id}/acknowledge`);
  const t = await talk(c.ctx, r.path);
  expect(t.messages.map((m) => m.body).join(' ')).not.toMatch(/open list|not verified/i);
});

test('D11 (P0-10) Customer Service can ask the Virtual GM on a new store', async () => {
  knownDefect('D11', 'POST /api/service/questions returns 503');
  const owner = await createOwner('d11');
  const c = await createCustomer(owner.slug, 'QA D11 Customer');
  await report(c, 'washer-1', 'WILL_NOT_START', 'D11 report');
  const sit = await situationFor(owner, 'washer-1');
  const res = await call(owner.ctx, 'POST', '/api/service/questions', { situationId: sit.id });
  expect(res.status()).toBeLessThan(300);
});

test('D13 (P1-01) the customer link does not expose the store name', async () => {
  knownDefect('D13', 'slug is derived from the store name');
  const owner = await createOwner('d13');
  expect(owner.slug).not.toBe(slugify(owner.storeName));
  expect(owner.slug).not.toContain(slugify(owner.storeName).slice(0, 8));
});

test('D14 (P1-02) store hours are asked during setup or default to 24/7 for unattended stores', async () => {
  knownDefect('D14', 'hours silently default to 6 AM–10 PM');
  const owner = await createOwner('d14');
  const s = await json(await call(owner.ctx, 'GET', '/api/store'));
  const twentyFourSeven = s.settings.hoursEnabled === false || (s.settings.openMinute === 0 && s.settings.closeMinute >= 1439);
  expect(twentyFourSeven).toBe(true);
});
