import { test, expect } from "@playwright/test";
import fs from "node:fs";

/**
 * Phase 2 browser checks — run against a local stack backed by the disposable
 * test database (see Backend/scripts/e2e-setup.js).
 *
 * Covers:
 *  - public login page renders (desktop + 390px mobile, no horizontal overflow)
 *  - unauthenticated patient routes redirect to /login
 *  - synthetic patient signs in
 *  - patient sidebar no longer shows the Messages / Billing placeholders (UX-003)
 *  - /patient/my-doctors has Find a Doctor / My Doctors tabs and the care-team
 *    empty state (Phase 1 change, preserved)
 *  - /patient/medical-records?tab=documents&document=<missing uuid> shows the
 *    graceful "not available" state instead of a crash (UX-004)
 */

const SHOTS = "docs/ux-evidence/phase2";
fs.mkdirSync(SHOTS, { recursive: true });

// Authenticated tests reuse the session saved by e2e/auth.setup.ts.
async function openDashboard(page: import("@playwright/test").Page) {
  await page.goto("/patient/dashboard");
  await page.waitForURL(/\/patient\/dashboard/, { timeout: 20_000 });
}

test.describe("Phase 2 — patient navigation", () => {
  test("login page renders without horizontal overflow at 390px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/login");
    await expect(page.locator("#login-email")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Sign In$/i })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `${SHOTS}/login-mobile-390.png`, fullPage: true });
  });

  test("unauthenticated patient route redirects to login", async ({ browser }) => {
    // Fresh context without the saved session: this is the anonymous visitor.
    // Explicitly empty state: browser.newContext() inherits the project storageState.
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await page.goto("/patient/dashboard");
    await page.waitForURL(/\/login/, { timeout: 20_000 });
    await expect(page.locator("#login-email")).toBeVisible();
    await context.close();
  });

  test("patient signs in and sidebar has only real destinations", async ({ page }) => {
    await openDashboard(page);

    const sidebar = page.locator("aside, nav").first();
    await expect(sidebar).toBeVisible();

    await expect(page.getByRole("link", { name: "Home" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Appointments" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "My Doctors" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Medical Records" }).first()).toBeVisible();

    // UX-003: the non-functional placeholders must be gone from the navigation.
    await expect(page.getByRole("button", { name: /Messages/i })).toHaveCount(0);
    await expect(page.getByText("Billing & Payments")).toHaveCount(0);

    await page.screenshot({ path: `${SHOTS}/patient-dashboard.png`, fullPage: true });
  });

  test("My Doctors tab shows the care-team empty state for a new patient", async ({ browser }) => {
    // A brand-new synthetic patient (no appointments, no care team) in its own
    // context, so the empty state is exercised without affecting the seeded
    // patient used by the populated-state checks.
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    const NEW_EMAIL = process.env.E2E_NEW_PATIENT_EMAIL || "e2e.newpatient@medora.test";
    const NEW_PASSWORD = process.env.E2E_NEW_PATIENT_PASSWORD || "E2ePatient!2345";
    await page.goto("/login");
    await page.locator("#login-email").fill(NEW_EMAIL);
    await page.locator("#login-password").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: /^Sign In$/i }).click();
    await page.waitForURL(/\/patient\/dashboard/, { timeout: 20_000 });

    await page.goto("/patient/my-doctors");

    const findTab = page.getByRole("tab", { name: "Find a Doctor" });
    const myTab = page.getByRole("tab", { name: /My Doctors/ });
    await expect(findTab).toBeVisible();
    await expect(myTab).toBeVisible();
    await expect(findTab).toHaveAttribute("aria-selected", "true");

    await myTab.click();
    await expect(page).toHaveURL(/tab=mine/);
    await expect(page.getByRole("heading", { name: "My Doctors" })).toBeVisible();
    await expect(page.getByText("You don't have a doctor yet")).toBeVisible();

    await page.screenshot({ path: `${SHOTS}/my-doctors-empty.png`, fullPage: true });

    // Switching back restores the directory.
    await page.getByRole("button", { name: "Find a Doctor" }).click();
    await expect(page).not.toHaveURL(/tab=mine/);
    await expect(page.getByRole("heading", { name: "Find a Doctor" })).toBeVisible();
    await context.close();
  });

  test("document deep link with an unknown id shows a graceful notice", async ({ page }) => {
    await openDashboard(page);
    await page.goto("/patient/medical-records?tab=documents&document=11111111-1111-4111-8111-111111111111");

    await expect(page.getByText(/That document isn't available/i)).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: `${SHOTS}/document-deeplink-missing.png`, fullPage: true });

    await page.getByRole("button", { name: "Show all documents" }).click();
    await expect(page).not.toHaveURL(/document=/);
  });
});
