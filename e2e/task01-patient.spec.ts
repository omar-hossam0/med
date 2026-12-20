import { test, expect } from "@playwright/test";
import fs from "node:fs";

/**
 * Task 01 — Patient experience browser checks.
 *
 * Runs against the local stack backed by the disposable test database seeded
 * with Backend/scripts/e2e-setup.js and e2e-patient-data.js (synthetic patient,
 * synthetic verified doctor "Dr. E2E Doctor", one confirmed appointment, one
 * active care relationship).
 */

const SHOTS = "docs/ux-evidence/task01";
fs.mkdirSync(SHOTS, { recursive: true });

const DOCTOR_NAME = "Dr. E2E Doctor";
const DOCTOR_ID = "e2e00000-0000-4000-8000-000000000001";

async function signInAs(
  browser: import("@playwright/test").Browser,
  email: string,
  password: string,
) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator("#login-email").fill(email);
  await page.locator("#login-password").fill(password);
  await page.getByRole("button", { name: /^Sign In$/i }).click();
  await page.waitForURL(/\/patient\/dashboard/, { timeout: 20_000 });
  return { context, page };
}

test.describe("Task 01 — patient experience", () => {
  test("PAT-DASH — primary actions reach the real workflows; populated dashboard shows the appointment", async ({
    page,
  }) => {
    await page.goto("/patient/dashboard");

    // Populated state: the seeded confirmed appointment is visible.
    await expect(page.getByText(DOCTOR_NAME).first()).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: `${SHOTS}/dashboard-populated.png`, fullPage: true });

    // The four primary actions exist and point at real destinations.
    const book = page.locator('a[href="/patient/appointments?view=book"]').first();
    const findDoctor = page.locator('a[href="/patient/my-doctors"]').first();
    const upload = page.locator('a[href="/patient/medical-records?tab=upload"]').first();
    const records = page.locator('a[href="/patient/medical-records"]').first();
    await expect(book).toBeVisible();
    await expect(findDoctor).toBeVisible();
    await expect(upload).toBeVisible();
    await expect(records).toBeVisible();

    // Upload shortcut opens the upload step directly.
    await upload.click();
    await page.waitForURL(/\/patient\/medical-records\?tab=upload/);
    await expect(page.getByRole("heading", { name: "Upload Medical Document" }).first()).toBeVisible();

    // Find a Doctor shortcut reaches the directory.
    await page.goto("/patient/dashboard");
    await page.locator('a[href="/patient/my-doctors"]').first().click();
    await page.waitForURL(/\/patient\/my-doctors/);
    await expect(page.getByRole("tab", { name: "Find a Doctor" })).toBeVisible();

    // Book shortcut reaches the booking view.
    await page.goto("/patient/dashboard");
    await page.locator('a[href="/patient/appointments?view=book"]').first().click();
    await page.waitForURL(/\/patient\/appointments\?view=book/);

    // Records shortcut reaches the unified workspace.
    await page.goto("/patient/dashboard");
    await page.locator('a[href="/patient/medical-records"]').first().click();
    await page.waitForURL(/\/patient\/medical-records/);
  });

  test("PAT-DOC — directory lists the doctor, search narrows, empty search recovers", async ({ page }) => {
    await page.goto("/patient/my-doctors");
    await expect(page.getByRole("heading", { name: "Find a Doctor" })).toBeVisible();
    await expect(page.getByText(DOCTOR_NAME).first()).toBeVisible({ timeout: 20_000 });

    const search = page.getByPlaceholder("Search for doctors by name, specialty, or condition...");
    await search.fill("zzzz-no-such-doctor");
    await expect(page.getByText(DOCTOR_NAME)).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByText(/no doctors|no results|no match/i).first()).toBeVisible();

    await search.fill("");
    await expect(page.getByText(DOCTOR_NAME).first()).toBeVisible({ timeout: 10_000 });
  });

  test("PAT-DOC — My Doctors shows the authorized care team", async ({ page }) => {
    await page.goto("/patient/my-doctors?tab=mine");
    await expect(page.getByRole("heading", { name: "My Doctors" })).toBeVisible();
    await expect(page.getByText(DOCTOR_NAME).first()).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: `${SHOTS}/my-doctors-populated.png`, fullPage: true });
  });

  test("PAT-DOC — the selected doctor is carried into booking", async ({ page }) => {
    await page.goto("/patient/my-doctors");
    const card = page.locator("article", { hasText: DOCTOR_NAME }).first();
    await expect(card).toBeVisible({ timeout: 20_000 });
    await card.getByRole("button", { name: "View Details" }).click();
    await expect(page.getByRole("button", { name: /Book Appointment/ }).first()).toBeVisible();
    await page.getByRole("button", { name: /Book Appointment/ }).first().click();
    await page.waitForURL(/\/patient\/appointments\?view=book&doctor=/);
  });

  test("PAT-MR — legacy prescription and lab routes redirect into Medical Records", async ({ page }) => {
    await page.goto("/patient/prescriptions");
    await page.waitForURL(/\/patient\/medical-records\?tab=prescriptions/, { timeout: 20_000 });
    await page.goto("/patient/lab-results");
    await page.waitForURL(/\/patient\/medical-records\?tab=lab-results/, { timeout: 20_000 });
  });

  test("PAT-DASH-01 — a brand-new patient sees the same primary actions and honest empty states", async ({
    browser,
  }) => {
    const email = process.env.E2E_NEW_PATIENT_EMAIL || "e2e.newpatient@medora.test";
    const password = process.env.E2E_NEW_PATIENT_PASSWORD || "E2ePatient!2345";
    const { context, page } = await signInAs(browser, email, password);

    await expect(page.locator('a[href="/patient/appointments?view=book"]').first()).toBeVisible();
    await expect(page.locator('a[href="/patient/my-doctors"]').first()).toBeVisible();
    await expect(page.locator('a[href="/patient/medical-records?tab=upload"]').first()).toBeVisible();
    await expect(page.locator('a[href="/patient/medical-records"]').first()).toBeVisible();
    // The seeded doctor's appointment belongs to the other patient only.
    await expect(page.getByText(DOCTOR_NAME)).toHaveCount(0);

    await page.screenshot({ path: `${SHOTS}/dashboard-empty.png`, fullPage: true });
    await context.close();
  });

  test("PAT-BOOK — a flexible request is submitted and reported as a request, not a confirmation", async ({
    page,
  }) => {
    await page.goto(`/patient/appointments?view=book&doctor=${DOCTOR_ID}`);

    // Step 1 — the doctor is already selected; ask for a flexible time.
    const flexible = page.getByText("I don't have a preferred time.").first();
    await expect(flexible).toBeVisible({ timeout: 20_000 });
    await flexible.click();
    await page.getByRole("button", { name: /Continue to Details/ }).click();

    // Step 2 — visit information (reason + symptoms are required for flexible requests).
    await page.locator("select").first().selectOption({ index: 1 });
    await page
      .getByPlaceholder(/Describe your symptoms/)
      .fill("Synthetic test request: recurring headache for three days, no other symptoms.");
    await page.getByRole("button", { name: /Continue to Review/ }).click();

    // Step 3 — submit once.
    await page.getByRole("button", { name: /Submit Request/ }).click();
    await expect(
      page.getByText(/Your request was submitted and is waiting for the clinic to confirm it/i),
    ).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: `${SHOTS}/booking-request-submitted.png`, fullPage: true });
  });

  test("PAT-MR-11 — upload requires a document type before a file can be chosen", async ({ page }) => {
    await page.goto("/patient/medical-records?tab=upload");
    await expect(page.getByRole("heading", { name: "Upload Medical Document" }).first()).toBeVisible();

    const choose = page.getByRole("button", { name: /Choose file/ });
    await expect(choose).toBeDisabled();
    await expect(page.getByText("Choose a document type first")).toBeVisible();

    // Pick a document type — the file picker becomes available.
    await page.getByRole("button", { name: /Lab Result/i }).first().click();
    await expect(choose).toBeEnabled();
    await page.screenshot({ path: `${SHOTS}/upload-step.png`, fullPage: true });
  });
});
