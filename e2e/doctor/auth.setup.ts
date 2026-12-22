import { test as setup, expect } from "@playwright/test";
import fs from "node:fs";

const AUTH_FILE = "docs/ux-evidence/task02/.auth/doctor.json";
const EMAIL = process.env.E2E_DOCTOR_EMAIL || "e2e.doctor@medora.test";
const PASSWORD = process.env.E2E_DOCTOR_PASSWORD || "E2ePatient!2345";

setup("sign in as the synthetic doctor (Doctor A)", async ({ page }) => {
  fs.mkdirSync("docs/ux-evidence/task02/.auth", { recursive: true });
  await page.goto("/login");
  await page.locator("#login-email").fill(EMAIL);
  await page.locator("#login-password").fill(PASSWORD);
  await page.getByRole("button", { name: /^Sign In$/i }).click();
  await page.waitForURL(/\/doctor\/dashboard/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.context().storageState({ path: AUTH_FILE });
});
