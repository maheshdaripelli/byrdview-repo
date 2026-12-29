import { defineConfig, devices } from '@playwright/test';

/**
 * BASE_URL       App under test (default: the Render demo).
 * Tests create their own operators, stores and customers on every run,
 * using @example.com emails and 555-01xx fictional phone numbers.
 */
export default defineConfig({
  testDir: './tests',
  timeout: 90_000,            // Render free instances can cold-start slowly
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,                 // customer registration is rate-limited per IP
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.BASE_URL ?? 'https://byrdview.onrender.com',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    // Customer journeys are re-run on a phone viewport.
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /journeys\/customer.*\.spec\.ts/ },
  ],
});
