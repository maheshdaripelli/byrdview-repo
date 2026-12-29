import { test, expect, request as pwRequest } from '@playwright/test';
import { BASE_URL, call, createCustomer, createOwner, json, report, situationFor, talk, uniqueEmail } from './support/api';

/**
 * Security and isolation checks that PASS today. Keep them green on every deploy.
 */

test('tenant isolation: another operator cannot act on this operator\'s issues', async () => {
  const a = await createOwner('iso-a');
  const b = await createOwner('iso-b');
  const cust = await createCustomer(a.slug, 'QA Iso Customer');
  await report(cust, 'washer-1', 'CARD_NO_START', 'Regression: isolation');
  const sit = await situationFor(a, 'washer-1');

  const attempts = [
    call(b.ctx, 'POST', `/api/situations/${sit.id}/acknowledge`),
    call(b.ctx, 'POST', `/api/situations/${sit.id}/close`),
    call(b.ctx, 'POST', '/api/manager/notes', { situationId: sit.id, text: 'cross-tenant' }),
    call(b.ctx, 'POST', '/api/manager/acknowledge', { situationId: sit.id }),
    call(b.ctx, 'POST', '/api/service/messages', { situationId: sit.id, text: 'cross-tenant' }),
    call(b.ctx, 'POST', '/api/service/refund-requests', { situationId: sit.id }),
  ];
  for (const res of await Promise.all(attempts)) {
    expect([403, 404]).toContain(res.status());
  }
  // B's own store never lists A's issue.
  const bStore = await json(await call(b.ctx, 'GET', '/api/store'));
  expect(bStore.situations.find((s: any) => s.id === sit.id)).toBeUndefined();
  // A's issue is untouched.
  const still = await situationFor(a, 'washer-1');
  expect(still.status).toBe('OPEN');
});

test('owner APIs require a session', async () => {
  const anon = await pwRequest.newContext({ baseURL: BASE_URL });
  for (const path of ['/api/store', '/api/follow', '/api/catalog', '/api/seams']) {
    const res = await call(anon, 'GET', path);
    expect(res.status(), path).toBe(401);
  }
  const post = await call(anon, 'POST', '/api/settings', { creditLimitCents: 500 });
  expect(post.status()).toBe(401);
});

test('camera webhook rejects unsigned and tampered requests', async () => {
  const a = await createOwner('webhook');
  const anon = await pwRequest.newContext({ baseURL: BASE_URL });
  const unsigned = await anon.post(`/api/ingress/rhombus/${a.slug}`, { data: { test: true } });
  expect(unsigned.status()).toBe(401);
  const forged = await anon.post(`/api/ingress/rhombus/${a.slug}`, {
    headers: { 'x-rhombus-signature-sha256': 'deadbeef', 'x-rhombus-timestamp': `${Date.now()}`, 'x-rhombus-signature-ts-sha256': 'deadbeef' },
    data: { test: true },
  });
  expect(forged.status()).toBe(401);
});

test('sign-in error does not reveal whether an email is registered', async () => {
  const a = await createOwner('enum');
  const anon = await pwRequest.newContext({ baseURL: BASE_URL });
  const known = await call(anon, 'POST', '/api/session', { email: a.email, password: 'wrong-password-123' });
  const unknown = await call(anon, 'POST', '/api/session', { email: uniqueEmail('nobody'), password: 'wrong-password-123' });
  expect(known.status()).toBe(unknown.status());
  expect(await known.text()).toBe(await unknown.text());
});

test('customer text is stored and shown as text, not HTML', async ({ page }) => {
  const a = await createOwner('xss');
  const cust = await createCustomer(a.slug, 'QA XSS Customer');
  const payload = 'Regression <b>bold</b><img src=x onerror="document.title=\'XSS\'">';
  const rep = await report(cust, 'washer-1', 'WILL_NOT_START', payload);
  const t = await talk(cust.ctx, rep.path);
  expect(t.messages.some((m) => m.body === payload)).toBe(true);

  await page.context().addCookies(await cust.ctx.storageState().then((s) => s.cookies));
  await page.goto(rep.path);
  await expect(page.getByText('Regression <b>bold</b>', { exact: false })).toBeVisible();
  await expect(page.locator('main img')).toHaveCount(0);
  expect(await page.title()).not.toBe('XSS');
});

test('security headers are present', async () => {
  const anon = await pwRequest.newContext({ baseURL: BASE_URL });
  const res = await anon.get('/sign-in');
  const h = res.headers();
  expect(h['content-security-policy']).toContain("script-src 'self'");
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(h['x-content-type-options']).toBe('nosniff');
});

test('customer conversation links are unguessable 32-hex tokens', async () => {
  const a = await createOwner('token');
  const cust = await createCustomer(a.slug, 'QA Token Customer');
  const rep = await report(cust, 'dryer-1', 'WILL_NOT_START', 'Regression: token');
  expect(rep.path).toMatch(/^\/talk\/[a-f0-9]{32}$/);
  const anon = await pwRequest.newContext({ baseURL: BASE_URL });
  const bogus = await anon.get('/api/talk/' + '0'.repeat(32), { headers: { accept: 'application/json' } });
  expect([403, 404]).toContain(bogus.status());
});

test.describe('rate limiting (opt-in: RUN_RATE_LIMIT=1)', () => {
  test.skip(!process.env.RUN_RATE_LIMIT, 'Sends many requests; run on a test environment only');
  test('customer registration is rate-limited', async () => {
    const a = await createOwner('rate');
    const anon = await pwRequest.newContext({ baseURL: BASE_URL });
    let limited = false;
    for (let i = 0; i < 60 && !limited; i += 1) {
      const res = await anon.post(`/api/places/${a.slug}/register`, {
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        data: JSON.stringify({ name: 'QA Rate', phone: `51255501${String(i % 100).padStart(2, '0')}` }),
      });
      limited = res.status() === 429;
    }
    expect(limited).toBe(true);
  });
});
