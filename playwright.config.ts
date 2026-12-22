import { defineConfig, devices } from "@playwright/test";

/**
 * Medora browser tests.
 *
 * The suite runs against an already-running app (local `npm run dev` or the
 * Docker stack). It never starts or resets a database.
 *
 *   PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000 npx playwright test
 *
 * Evidence (screenshots, traces on failure) is written under
 * `docs/ux-evidence/phase2/`.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["json", { outputFile: "docs/ux-evidence/phase2/playwright-report.json" }]],
  // Unique per run so Playwright never has to delete a previous artifacts dir.
  outputDir: process.env.PW_OUTDIR || `docs/ux-evidence/phase2/run-${Date.now()}` ,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    locale: "en-US",
    viewport: { width: 1280, height: 800 },
  },
  projects: [
    // Signs in once and saves the session; the specs reuse it so the login
    // rate limiter is not hit by repeated logins.
    {
      name: "setup",
      testMatch: /auth\.setup\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], storageState: "docs/ux-evidence/phase2/.auth/patient.json" },
      dependencies: ["setup"],
      // Doctor specs have their own config/auth project; running them with the
      // patient storage state would only produce 401s and burn rate limits.
      testIgnore: [/auth\.setup\.ts/, /doctor\//],
    },
  ],
});
