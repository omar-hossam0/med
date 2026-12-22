import { defineConfig, devices } from "@playwright/test";

/**
 * Medora — Doctor workspace browser suite (Task 02).
 *
 * Runs against an already-running app backed by the disposable test database
 * (`medora_test_ux`, seeded with Backend/scripts/e2e-setup.js,
 * e2e-patient-data.js, e2e-handoff-seed.js and e2e-doctor-data.js).
 *
 *   PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000 npx playwright test -c playwright.doctor.config.ts
 *
 * Evidence (screenshots, traces on failure) is written under
 * `docs/ux-evidence/task02/`.
 */
const DOCTOR_AUTH_FILE = "docs/ux-evidence/task02/.auth/doctor.json";

export default defineConfig({
  testDir: "./e2e/doctor",
  timeout: 60_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["json", { outputFile: "docs/ux-evidence/task02/playwright-doctor-report.json" }]],
  outputDir: process.env.PW_OUTDIR || `docs/ux-evidence/task02/run-${Date.now()}`,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000",
    // A synthetic microphone lets the final UX checks exercise the real
    // recorder without asking for hardware permissions.
    launchOptions: {
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    },
    // Traces write dozens of artifact files per failed test; the sandbox
    // safe-delete guard then blocks their cleanup. Screenshots + error context
    // are kept instead.
    trace: "off",
    screenshot: "only-on-failure",
    video: "off",
    locale: "en-US",
    viewport: { width: 1280, height: 800 },
  },
  projects: [
    {
      name: "doctor-setup",
      testMatch: /auth\.setup\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "doctor",
      use: { ...devices["Desktop Chrome"], storageState: DOCTOR_AUTH_FILE },
      dependencies: ["doctor-setup"],
      testIgnore: /auth\.setup\.ts/,
    },
  ],
});

export { DOCTOR_AUTH_FILE };
