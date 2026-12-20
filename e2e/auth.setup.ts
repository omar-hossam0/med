import { test as setup, expect } from "@playwright/test";
import fs from "node:fs";

const AUTH_FILE = "docs/ux-evidence/phase2/.auth/patient.json";
const EMAIL = process.env.E2E_PATIENT_EMAIL || "e2e.patient@medora.test";
const PASSWORD = process.env.E2E_PATIENT_PASSWORD || "E2ePatient!2345";

setup("sign in as the synthetic patient", async ({ page }) => {
  fs.mkdirSync("docs/ux-evidence/phase2/.auth", { recursive: true });
  await page.goto("/login");
  await page.locator("#login-email").fill(EMAIL);
  await page.locator("#login-password").fill(PASSWORD);
  await page.getByRole("button", { name: /^Sign In$/i }).click();
  await page.waitForURL(/\/patient\/dashboard/, { timeout: 20_000 });
  await expect(page.getByRole("link", { name: "Home" }).first()).toBeVisible();
  await page.context().storageState({ path: AUTH_FILE });
});
