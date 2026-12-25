import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";

/**
 * Task 02 Final — focused Doctor UX checks.
 *
 * Runs against the disposable test database (`medora_test_ux`) seeded with
 * `e2e-doctor-data.js` and `e2e-final-doctor-data.js`. No production data or
 * real clinical information is used. Failure paths are produced with browser
 * request interception so no unexpected clinical rows are written.
 */

const SHOTS = "docs/ux-evidence/task02-final";
fs.mkdirSync(SHOTS, { recursive: true });

const PATIENT_A = "aa3a1077-ec22-4e33-a870-13d368d808a3";
const PATIENT_C = "e2e00000-0000-4000-8000-0000000000c3";
const PATIENT_D = "e2e00000-0000-4000-8000-0000000000d5";
const APPT_ACTIVE = "e2e00000-0000-4000-8000-000000000203";
const APPT_REVIEW = "e2e00000-0000-4000-8000-000000000204";
const APPT_FINAL_GEN = "e2e00000-0000-4000-8000-000000000207";

async function noHorizontalOverflow(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

test.describe("Doctor UX final checks", () => {
  test("FINAL-UNSAVED — transcript draft survives navigation and warns before reload", async ({ page }) => {
    await page.goto(`/doctor/consultation/${APPT_ACTIVE}?step=transcript`);
    await expect(page.getByText("Consultation Transcript")).toBeVisible();

    const editor = page.getByRole("textbox", { name: "Consultation transcript" });
    const draftText = "Doctor: synthetic final draft that has not been saved.";
    await editor.fill(draftText);
    await expect(page.getByText(/Unsaved changes/)).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/transcript-unsaved.png`, fullPage: true });

    // The new unsaved hint must not overflow a phone viewport.
    await page.setViewportSize({ width: 390, height: 900 });
    await page.waitForTimeout(200);
    expect(await noHorizontalOverflow(page)).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 1280, height: 800 });

    // Moving between phases of the same consultation keeps the draft in memory.
    const phases = page.getByRole("navigation", { name: "Consultation phases" });
    await phases.getByRole("button", { name: /Consultation & Recording/ }).click();
    await expect(page.getByText("Consultation Recording").first()).toBeVisible();
    await phases.getByRole("button", { name: /Transcript Review/ }).click();
    await expect(page.getByRole("textbox", { name: "Consultation transcript" })).toHaveValue(draftText);
    await expect(page.getByText(/Unsaved changes/)).toBeVisible();

    // Leaving for the patient record and returning keeps the draft too.
    await page.getByRole("main").getByRole("link", { name: "Patient record" }).click();
    await page.waitForURL(new RegExp(`/doctor/patients/`));
    await page.goBack();
    await page.waitForURL(new RegExp(`/doctor/consultation/${APPT_ACTIVE}`));
    await expect(page.getByRole("textbox", { name: "Consultation transcript" })).toHaveValue(draftText);

    // A failed save keeps the draft and shows the reason.
    await page.route("**/api/doctor/transcripts", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              code: "transcript_unavailable",
              message: "The transcript service is unavailable right now.",
            }),
          })
        : route.continue(),
    );
    await page.getByRole("button", { name: "Save Version" }).click();
    await expect(page.getByText("The transcript was not saved")).toBeVisible();
    await expect(page.getByText(/unavailable right now/)).toBeVisible();
    await expect(editor).toHaveValue(draftText);
    await expect(page.getByText(/Unsaved changes/)).toBeVisible();
    await page.unroute("**/api/doctor/transcripts");

    // A reload is the one action that discards the draft, so it must warn.
    const dialogInfo = new Promise<string>((resolve) => {
      page.once("dialog", async (dialog) => {
        const info = `${dialog.type()}|${dialog.message()}`;
        resolve(info);
        await dialog.accept();
      });
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    expect((await dialogInfo).startsWith("beforeunload|")).toBe(true);

    // After reload the authoritative server state is restored: no transcript yet.
    await expect(page.getByText("Consultation Transcript")).toBeVisible();
    await expect(page.getByText("Not created").first()).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Consultation transcript" })).toHaveValue("");
  });

  test("FINAL-RECORDING — failed save keeps the recording, navigation warns, no auto-restart", async ({ page }) => {
    await page.context().grantPermissions(["microphone"]);
    await page.goto(`/doctor/consultation/${APPT_ACTIVE}`);
    await expect(page.getByText("Consultation Recording")).toBeVisible();

    await page.getByRole("button", { name: "Start Recording" }).click();
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.getByText("Stopped — not saved")).toBeVisible();

    // A failed metadata save must keep the audio in the tab and allow a retry.
    await page.route("**/api/doctor/consultations/*/recordings", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              code: "storage_unavailable",
              message: "Recording metadata could not be stored right now.",
            }),
          })
        : route.continue(),
    );
    await page.getByRole("button", { name: "Save recording metadata" }).click();
    await expect(page.getByText("Metadata was not saved")).toBeVisible();
    await expect(page.getByText(/captured audio is still in this tab/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Save recording metadata" })).toBeEnabled();
    await page.unroute("**/api/doctor/consultations/*/recordings");

    // In-app navigation away from unsaved audio must ask first.
    let confirmMessage = "";
    page.once("dialog", async (dialog) => {
      confirmMessage = dialog.message();
      await dialog.dismiss();
    });
    await page
      .getByRole("navigation", { name: "Doctor navigation" })
      .getByRole("link", { name: "Overview" })
      .click();
    await expect(page).toHaveURL(new RegExp(`/doctor/consultation/${APPT_ACTIVE}`));
    expect(confirmMessage).toContain("recording");
    expect(confirmMessage).toContain("not been saved");
    await expect(page.getByRole("button", { name: "Save recording metadata" })).toBeVisible();

    // Deliberately leaving discards it; returning must not restart the mic.
    page.once("dialog", async (dialog) => dialog.accept());
    await page
      .getByRole("navigation", { name: "Doctor navigation" })
      .getByRole("link", { name: "Overview" })
      .click();
    await page.waitForURL(/\/doctor\/dashboard/);

    await page.goto(`/doctor/consultation/${APPT_ACTIVE}`);
    await expect(page.getByText("Consultation Recording")).toBeVisible();
    await expect(page.getByRole("button", { name: "Start Recording" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
    await expect(page.getByText("Recording…")).toHaveCount(0);

    // A refresh restores the persisted step and never reopens the microphone.
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByText("Consultation Recording")).toBeVisible();
    await expect(page.getByRole("button", { name: "Start Recording" })).toBeVisible();
    await expect(page.getByText("Recording…")).toHaveCount(0);
  });

  test("FINAL-CONTEXT — list state returns, quick search opens the right patient, switching isolates context", async ({ page }) => {
    await page.goto("/doctor/patients");
    const listSearch = page.getByPlaceholder(/Search for patients/);
    await listSearch.fill("E2E Patient C");
    await expect(page.getByText(/1 patient matching/)).toBeVisible();

    // Open the chart through the existing quick profile and return.
    await page.getByRole("button", { name: "View", exact: true }).filter({ visible: true }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: "Open Full Profile" }).click();
    await page.waitForURL(new RegExp(`/doctor/patients/${PATIENT_C}`));
    await expect(page.getByRole("heading", { name: "E2E Patient C" })).toBeVisible();

    await page.getByRole("button", { name: "My Patients" }).click();
    await page.waitForURL(/\/doctor\/patients$/);
    await expect(page.getByPlaceholder(/Search for patients/)).toHaveValue("E2E Patient C");
    await expect(page.getByText(/1 patient matching/)).toBeVisible();

    // Filters are part of the same list context.
    await page.getByRole("button", { name: /^Filters/ }).click();
    const filterPanel = page.getByRole("dialog", { name: "Filter patients" });
    await filterPanel.getByLabel("Filter by Hypertension").check({ force: true });
    await filterPanel.getByRole("button", { name: "Apply Filters" }).click();
    await expect(page.getByText("Condition: Hypertension")).toBeVisible();

    // Topbar quick search opens the authorized patient.
    const topSearch = page.getByRole("combobox", { name: /Find one of your patients/ });
    await topSearch.fill("E2E Patient C");
    const option = page.getByRole("option").filter({ hasText: "E2E Patient C" }).first();
    await expect(option).toBeVisible();
    await option.click();
    await page.waitForURL(new RegExp(`/doctor/patients/${PATIENT_C}`));
    await expect(page.getByRole("heading", { name: "E2E Patient C" })).toBeVisible();

    // Returning again restores both the search and the applied filter.
    await page.getByRole("button", { name: "My Patients" }).click();
    await page.waitForURL(/\/doctor\/patients$/);
    await expect(page.getByPlaceholder(/Search for patients/)).toHaveValue("E2E Patient C");
    await expect(page.getByText("Condition: Hypertension")).toBeVisible();

    // Switching patients resets the previous patient's tab and identity.
    await page.goto(`/doctor/patients/${PATIENT_C}?tab=history`);
    await expect(page.getByRole("tab", { name: "Medical History", exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await topSearch.fill("E2E Fourth");
    const fourth = page.getByRole("option").filter({ hasText: "E2E Fourth Patient" }).first();
    await expect(fourth).toBeVisible();
    await fourth.click();
    await page.waitForURL(new RegExp(PATIENT_D));
    await expect(page.getByRole("heading", { name: "E2E Fourth Patient" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Overview", exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("heading", { name: "E2E Patient C" })).toHaveCount(0);
  });

  test("FINAL-SCHEDULE-STATE — appointment search survives opening a patient and returning", async ({ page }) => {
    await page.goto("/doctor/appointments");
    const search = page.getByPlaceholder(/Search for patients, MRN/);
    await search.fill("Synthetic blood-pressure");
    await expect(page.getByText("Synthetic blood-pressure review").first()).toBeVisible();

    await page
      .getByRole("button", { name: "More actions" })
      .filter({ visible: true })
      .first()
      .click();
    await page.getByRole("button", { name: "Open patient record", exact: true }).click();
    await page.waitForURL(new RegExp(`/doctor/patients/`));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await page
      .getByRole("navigation", { name: "Doctor navigation" })
      .getByRole("link", { name: "Appointments" })
      .click();
    await page.waitForURL(/\/doctor\/appointments/);
    await expect(page.getByPlaceholder(/Search for patients, MRN/)).toHaveValue("Synthetic blood-pressure");
    await expect(page.getByText("Synthetic blood-pressure review").first()).toBeVisible();
  });

  test("FINAL-MEDICAL-AI — patient context is honest and a typed question never follows another patient", async ({ page }) => {
    await page.goto(`/doctor/medical-ai?patient=${PATIENT_A}`);
    await expect(page.getByText("Back to patient record")).toBeVisible();
    // Patient A has a recorded date of birth, so the honest context shows the
    // computed age (or "Age not recorded" if DOB is absent) — never "null years".
    await expect(page.getByText(/female · (Age not recorded|\d+ years)/).first()).toBeVisible();
    await expect(page.getByText(/null years/)).toHaveCount(0);
    await expect(page.getByText("Powered by RAG Technology")).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/medical-ai-context.png`, fullPage: true });

    const composer = page.getByRole("textbox", { name: "Question" });
    await composer.fill("Draft question written for patient A only");
    await expect(composer).toHaveValue(/patient A only/);

    await page.getByRole("button", { name: "Change Patient" }).click();
    const picker = page.getByRole("dialog");
    await expect(picker).toBeVisible();
    await picker
      .locator("li", { hasText: "E2E Patient C" })
      .getByRole("button", { name: /Select Patient/ })
      .click();

    await expect(page).toHaveURL(new RegExp(`/doctor/medical-ai\\?patient=${PATIENT_C}`));
    await expect(page.getByText("E2E Patient C").first()).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Question" })).toHaveValue("");
  });

  test("FINAL-AI-ASYNC — a pending Medical AI request does not block independent navigation", async ({ page }) => {
    await page.route("**/api/doctor/patients/*/rag/ask", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await route
        .fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            code: "rag_unavailable",
            message: "The Medical AI service is temporarily unavailable.",
          }),
        })
        .catch(() => undefined);
    });

    await page.goto(`/doctor/medical-ai?patient=${PATIENT_A}`);
    const composer = page.getByRole("textbox", { name: "Question" });
    await composer.fill("Synthetic slow question");
    await page.getByRole("button", { name: "Send question" }).click();
    await expect(page.getByText("Searching patient records…")).toBeVisible();

    // The patient record link stays usable while the request is still pending.
    await page.getByRole("link", { name: "Back to patient record" }).click();
    await page.waitForURL(new RegExp(`/doctor/patients/${PATIENT_A}`));
    await expect(page.getByRole("heading", { name: "E2E Patient", exact: true })).toBeVisible();
    await page.unroute("**/api/doctor/patients/*/rag/ask");
  });

  test("FINAL-REPORTS — review failures stay in the dialog and generation can be retried", async ({ page }) => {
    // 1. A failed report review shows the reason inside the still-open dialog.
    await page.route("**/api/doctor/report-versions/*/review", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          code: "report_review_failed",
          message: "The report review could not be saved right now.",
        }),
      }),
    );
    await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=reports`);
    const draftCard = page.locator("article", { hasText: "Structured Clinical Profile" }).first();
    await expect(draftCard).toBeVisible();
    await draftCard.getByRole("button", { name: "Review" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: /Approve Report/ }).click();
    await expect(dialog.getByText("The report action could not be completed")).toBeVisible();
    await expect(dialog.getByText(/could not be saved right now/)).toBeVisible();
    await expect(dialog).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/report-review-error.png`, fullPage: true });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.unroute("**/api/doctor/report-versions/*/review");

    // 2. A failed generation request leaves the button retryable.
    let attempts = 0;
    await page.route("**/api/doctor/transcript-versions/*/regenerate", (route) => {
      attempts += 1;
      if (attempts === 1) {
        return route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            code: "dispatch_paused",
            message: "Report generation is not configured in this deployment.",
          }),
        });
      }
      return route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ queued: true, duplicate: false }),
      });
    });

    await page.goto(`/doctor/consultation/${APPT_FINAL_GEN}?step=reports`);
    await expect(page.getByRole("button", { name: "Generate reports" })).toBeEnabled();
    await page.getByRole("button", { name: "Generate reports" }).click();
    await expect(page.getByText("Report generation could not be started")).toBeVisible();
    await expect(page.getByText(/not configured in this deployment/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Generate reports" })).toBeEnabled();

    await page.getByRole("button", { name: "Generate reports" }).click();
    await expect(page.getByText("Generation requested")).toBeVisible();
    await expect(page.getByRole("button", { name: "Requested" })).toBeDisabled();
    expect(attempts).toBe(2);
    await page.screenshot({ path: `${SHOTS}/report-generation-requested.png`, fullPage: true });
    await page.unroute("**/api/doctor/transcript-versions/*/regenerate");
  });

  test("FINAL-AVAILABILITY — dirty editor warns, failed save keeps input, and a real edit saves", async ({ page }) => {
    await page.goto("/doctor/availability");
    await expect(page.getByRole("heading", { name: "Availability" })).toBeVisible();
    await page.getByRole("button", { name: "Add window" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.locator("#av-start").fill("15:00");

    // 1. A reload with unsaved edits warns; dismissing keeps the input.
    const dialogInfo = new Promise<string>((resolve) => {
      page.once("dialog", async (browserDialog) => {
        const info = `${browserDialog.type()}|${browserDialog.message()}`;
        resolve(info);
        await browserDialog.dismiss();
      });
    });
    await page.evaluate(() => window.location.reload()).catch(() => undefined);
    expect((await dialogInfo).startsWith("beforeunload|")).toBe(true);
    await expect(dialog.locator("#av-start")).toHaveValue("15:00");
    await expect(dialog.getByText("Unsaved changes")).toBeVisible();
    page.once("dialog", async (confirm) => confirm.accept());
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // 2. A failed save keeps the edited value and shows the reason.
    await page.getByRole("button", { name: /^Edit .* window$/ }).first().click();
    dialog = page.getByRole("dialog");
    const slot = dialog.locator("#av-slot");
    const originalSlot = await slot.inputValue();
    const failedSlot = originalSlot === "40" ? "45" : "40";
    await slot.fill(failedSlot);
    await page.route("**/api/doctor/availability/*", (route) =>
      route.request().method() === "PATCH"
        ? route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              code: "availability_unavailable",
              message: "The availability window could not be saved right now.",
            }),
          })
        : route.continue(),
    );
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog.getByRole("alert")).toContainText(/could not be saved right now/);
    await expect(slot).toHaveValue(failedSlot);
    await expect(dialog.getByText("Unsaved changes")).toBeVisible();
    await page.unroute("**/api/doctor/availability/*");
    page.once("dialog", async (confirm) => confirm.accept());
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // 3. A real edit saves and can be restored to its original value.
    await page.getByRole("button", { name: /^Edit .* window$/ }).first().click();
    dialog = page.getByRole("dialog");
    await dialog.locator("#av-slot").fill(failedSlot);
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Availability window updated.")).toBeVisible();
    await expect(page.getByText(new RegExp(`\\b${failedSlot} min`)).first()).toBeVisible();

    await page.getByRole("button", { name: /^Edit .* window$/ }).first().click();
    dialog = page.getByRole("dialog");
    await dialog.locator("#av-slot").fill(originalSlot);
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Availability window updated.")).toBeVisible();
    await expect(page.getByText(new RegExp(`\\b${originalSlot} min`)).first()).toBeVisible();
  });
});
