import { defineConfig } from "@playwright/test";

/**
 * TEST-SMOKE Playwright suite (2026-12-21).
 * Runs against locally-started apps backed by the LIVE database with dedicated
 * TEST-SMOKE accounts (scripts/seed-smoke-users.ts). Serial: tests share data.
 */
export default defineConfig({
  testDir: "./tests/smoke",
  timeout: 180_000,
  expect: { timeout: 20_000 },
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:3000",
    headless: true,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
