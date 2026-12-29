import { test, expect } from '@playwright/test';
import { PASSWORD, uniqueEmail, uniqueStoreName } from '../support/api';

/**
 * Owner journey 01–04 (Start onboarding → Configure site → Set policy → Verify and activate),
 * driven through the real UI.
 */
test.describe('Owner journey: register and open a store', () => {
  test('owner registers, opens a store and lands on the owner desk', async ({ page }) => {
    const email = uniqueEmail('ui-owner');
    const storeName = uniqueStoreName('UI');

    await page.goto('/register');
    await page.locator('input[name="name"]').fill('QA UI Owner');
    await page.locator('input[name="business"]').fill('QA UI Business');
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create the operator' }).click();

    await expect(page).toHaveURL(/\/onboard$/);
    await page.locator('input[name="name"]').fill(storeName);
    await page.locator('input[name="city"]').fill('Austin');
    await page.locator('input[name="address"]').fill('100 Test Lane');
    await page.getByRole('button', { name: 'Open the store' }).click();

    // Owner desk for the new store
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText(storeName).first()).toBeVisible();
    await expect(page.getByText('Nothing is waiting on this desk.')).toBeVisible();
    const help = page.getByRole('link', { name: 'Customer help page' });
    await expect(help).toHaveAttribute('href', /^\/s\/[a-z0-9-]+$/);

    // Verification and activation are shown as separate, not-yet-done states (owner journey 04).
    await expect(page.getByText(/Verification is pending/)).toBeVisible();
    await expect(page.getByText(/Activation is off/)).toBeVisible();

    // Navigation to the other two screens exists.
    await expect(page.getByRole('link', { name: 'Virtual GM' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Customer Service' })).toBeVisible();
  });

  test('registration rejects a password shorter than 12 characters', async ({ page }) => {
    await page.goto('/register');
    const pw = page.locator('input[name="password"]');
    await expect(pw).toHaveAttribute('minlength', '12');
  });

  test('sign out returns to sign-in and protected pages redirect', async ({ page }) => {
    const email = uniqueEmail('ui-signout');
    await page.goto('/register');
    await page.locator('input[name="name"]').fill('QA Sign Out');
    await page.locator('input[name="business"]').fill('QA Sign Out Co');
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create the operator' }).click();
    await page.locator('input[name="name"]').fill(uniqueStoreName('SignOut'));
    await page.locator('input[name="city"]').fill('Austin');
    await page.locator('input[name="address"]').fill('1 Test St');
    await page.getByRole('button', { name: 'Open the store' }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await page.goto('/manager');
    await expect(page).toHaveURL(/\/sign-in$/);
  });
});
