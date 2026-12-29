import { test, expect } from '@playwright/test';
import { createOwner, fictionalPhone } from '../support/api';

/**
 * Customer journey 01 (Access), return visit, as in the test script:
 * "This is not me" → same number → door check → "the lock did not move".
 * NOTE: the identity-without-verification problem is tested in known-defects.spec.ts (D2).
 */
test('return visit runs the door check and the lock does not move', async ({ browser }) => {
  const owner = await createOwner('return');
  const phone = fictionalPhone();
  const ctx = await browser.newContext();
  const c = await ctx.newPage();

  await c.goto(`/s/${owner.slug}`);
  await c.locator('input[name="name"]').fill('QA Return Customer');
  await c.locator('input[name="phone"]').fill(phone);
  await c.getByRole('button', { name: 'Register' }).click();
  await expect(c.getByText(/Registered on this phone/)).toBeVisible();

  // "This is not me" clears the device identity.
  await c.getByRole('button', { name: 'This is not me' }).last().click();
  await expect(c.getByRole('button', { name: 'Register' })).toBeVisible();

  // Same number again → recognized → door check.
  await c.locator('input[name="name"]').fill('QA Return Customer');
  await c.locator('input[name="phone"]').fill(phone);
  await c.getByRole('button', { name: 'Register' }).click();
  await expect(c.getByText(/welcome back/i)).toBeVisible();
  await c.getByRole('button', { name: 'Check me at the door' }).click();
  await expect(c.getByText(/Recognized at the door check\. The lock did not move\./)).toBeVisible();
});
