import { mkdirSync, writeFileSync } from "node:fs";
import { defineConfig } from "@playwright/test";

mkdirSync("e2e/.auth", { recursive: true });
writeFileSync(
  "e2e/.auth/owner.json",
  JSON.stringify({ cookies: [], origins: [] }),
);

const port = Number(process.env.BYRDVIEW_E2E_PORT ?? 4174);

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "on-first-retry",
  },
  webServer: {
    command: "node apps/api/src/owner-slice/start.mjs",
    url: `http://127.0.0.1:${port}/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...process.env,
      BYRDVIEW_ENV: "local",
      BYRDVIEW_HOST: "127.0.0.1",
      BYRDVIEW_PORT: String(port),
      BYRDVIEW_COOKIE_SECURE: "",
      BYRDVIEW_DATABASE_URL:
        process.env.BYRDVIEW_DATABASE_URL ??
        "postgres://byrdview:byrdview@127.0.0.1:5432/byrdview",
      BYRDVIEW_REDIS_URL: "redis://127.0.0.1:6379/1",
    },
  },
});
