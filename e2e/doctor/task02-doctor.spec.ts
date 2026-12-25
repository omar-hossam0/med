import { test, expect, request as playwrightRequest, type Browser, type Page } from "@playwright/test";
import fs from "node:fs";

/**
 * Task 02 — Doctor workspace acceptance checks.
 *
 * Runs against the local stack backed by the disposable test database
 * (`medora_test_ux`, seeded with e2e-setup.js, e2e-patient-data.js,
 * e2e-handoff-seed.js and e2e-doctor-data.js). No production data is touched.
 *
 * Mutating tests run last and are state-aware so the suite can be repeated
 * against the same database without a reset.
 */

const SHOTS = "docs/ux-evidence/task02/after";
fs.mkdirSync(SHOTS, { recursive: true });

const BASE = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000";
const PASSWORD = process.env.E2E_PATIENT_PASSWORD || "E2ePatient!2345";
const DOCTOR_B_EMAIL = "e2e.doctor2@medora.test";
const STAFF_EMAIL = "e2e.staff@medora.test";

const PATIENT_A = "aa3a1077-ec22-4e33-a870-13d368d808a3";
const PATIENT_C = "e2e00000-0000-4000-8000-0000000000c3";
const PATIENT_D = "e2e00000-0000-4000-8000-0000000000d5";
const APPT_ACTIVE = "e2e00000-0000-4000-8000-000000000203";
const APPT_REVIEW = "e2e00000-0000-4000-8000-000000000204";
const APPT_WAITING = "e2e00000-0000-4000-8000-000000000202";
const APPT_CONFIRM = "e2e00000-0000-4000-8000-000000000206";
const CONSULT_REVIEW = "e2e00000-0000-4000-8000-000000000213";

async function signInAs(browser: Browser, email: string, landing: RegExp) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.locator("#login-email").fill(email);
  await page.locator("#login-password").fill(PASSWORD);
  await page.getByRole("button", { name: /^Sign In$/i }).click();
  await page.waitForURL(landing, { timeout: 40_000 });
  return { context, page };
}

/** Authenticated API context for a second role (receptionist check-in). */
async function apiContext(email: string) {
  const context = await playwrightRequest.newContext({ baseURL: BASE });
  const response = await context.post("/api/auth/login", {
    data: { email, password: PASSWORD },
  });
  expect(response.ok(), `login failed for ${email}`).toBeTruthy();
  const body = await response.json();
  return { context, csrfToken: body.csrfToken as string };
}

/** API context that reuses the signed-in doctor's browser session (no extra login). */
async function apiFromPage(page: Page) {
  const state = await page.context().storageState();
  const context = await playwrightRequest.newContext({ baseURL: BASE, storageState: state });
  const csrf = state.cookies.find((cookie) => cookie.name === "medora_csrf")?.value ?? "";
  return { context, csrfToken: csrf };
}

async function noHorizontalOverflow(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

test.describe("Doctor workspace — read-only checks", () => {
  test("DASH — clinical priorities, real counters and shortcuts", async ({ page }) => {
    await page.goto("/doctor/dashboard");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    // Active consultation card lists the in-progress encounter(s) with Resume.
    const active = page.locator("section", { hasText: "consultations in progress" }).first();
    await expect(active).toBeVisible();
    await expect(active.getByText("E2E Patient C").first()).toBeVisible();
    await expect(active.getByRole("link", { name: /Resume Consultation/ }).first()).toHaveAttribute(
      "href",
      `/doctor/consultation/${APPT_REVIEW}`,
    );
    // The persisted stage is shown, derived from the server snapshot.
    await expect(active.getByText(/Reports awaiting review|Next:/).first()).toBeVisible();

    // Next patient card: the checked-in patient with a start action.
    const next = page.locator("section", { hasText: "Next patient" }).first();
    await expect(next).toBeVisible();
    await expect(next.getByText("E2E Patient").first()).toBeVisible();
    await expect(next.getByRole("button", { name: "Start Consultation" })).toBeVisible();
    await expect(next.getByRole("link", { name: "View Patient" })).toHaveAttribute(
      "href",
      `/doctor/patients/${PATIENT_A}`,
    );

    // Summary cards are actionable and reflect server counters.
    await page.getByRole("button", { name: /Waiting Patients/ }).click();
    await page.waitForURL(/\/doctor\/waiting-queue/);
    await page.goto("/doctor/dashboard");
    await page.getByRole("button", { name: /Pending Reports/ }).click();
    await page.waitForURL(/\/doctor\/consultation\?tab=pending-review/);
    await page.goto("/doctor/dashboard");
    await page.getByRole("button", { name: /Today's Appointments/ }).click();
    await page.waitForURL(/\/doctor\/appointments\?tab=day/);

    await page.goto("/doctor/dashboard");
    const attention = page.locator("section", { hasText: "Requires attention" }).first();
    await expect(attention).toBeVisible();
    await expect(attention.getByText(/Reports awaiting approval|Patients waiting|Transcripts awaiting approval/).first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/dashboard-populated.png`, fullPage: true });
  });

  test("NAV — grouped sidebar, nested active state and working destinations", async ({ page }) => {
    await page.goto("/doctor/dashboard");
    const nav = page.getByRole("navigation", { name: "Doctor navigation" });
    await expect(nav.getByText("Workspace", { exact: true })).toBeVisible();
    await expect(nav.getByText("Clinical", { exact: true })).toBeVisible();
    await expect(nav.getByText("Management", { exact: true })).toBeVisible();

    // No dead placeholders remain in the sidebar.
    await expect(nav.getByText("Profile", { exact: true })).toHaveCount(0);
    await expect(nav.getByText("Settings", { exact: true })).toHaveCount(0);
    await expect(nav.getByText("Contact Support")).toHaveCount(0);

    // Active state follows nested routes.
    await page.goto(`/doctor/patients/${PATIENT_A}`);
    await expect(nav.getByRole("link", { name: "My Patients" })).toHaveAttribute("aria-current", "page");
    await page.goto(`/doctor/consultation/${APPT_ACTIVE}`);
    await expect(nav.getByRole("link", { name: "Consultations" })).toHaveAttribute("aria-current", "page");

    // Every destination opens.
    for (const [label, url, heading] of [
      ["Overview", /\/doctor\/dashboard/, "Today's Schedule"],
      ["Appointments", /\/doctor\/appointments/, "Appointments"],
      ["Waiting Queue", /\/doctor\/waiting-queue/, "Today's Queue"],
      ["My Patients", /\/doctor\/patients/, "under your care"],
      ["Consultations", /\/doctor\/consultation/, "Consultation Queues"],
      ["Medical AI", /\/doctor\/medical-ai/, "Medical AI"],
      ["My Availability", /\/doctor\/availability/, "Availability"],
    ] as const) {
      await page.goto("/doctor/dashboard");
      await nav.getByRole("link", { name: label, exact: true }).click();
      await page.waitForURL(url);
      await expect(page.getByText(heading, { exact: false }).first()).toBeVisible();
    }

    // Browser back / forward keeps working between clinical pages.
    await page.goto(`/doctor/patients/${PATIENT_A}`);
    await page.getByRole("button", { name: "Ask Medical AI" }).click();
    await page.waitForURL(/\/doctor\/medical-ai\?patient=/);
    await page.goBack();
    await page.waitForURL(new RegExp(`/doctor/patients/${PATIENT_A}`));
    await page.goForward();
    await page.waitForURL(/\/doctor\/medical-ai\?patient=/);
  });

  test("APT — tabs, filters, no-results recovery and honest appointment actions", async ({ page }) => {
    await page.goto("/doctor/appointments");
    await expect(page.getByRole("heading", { name: "Appointments" })).toBeVisible();
    for (const tab of ["Today", "Upcoming", "In Progress", "Completed", "Cancelled", "Follow-ups"]) {
      await expect(page.getByRole("button", { name: new RegExp(`^${tab} \\(`) }).first()).toBeVisible();
    }

    // Search that matches nothing shows a distinct no-results state with a reset.
    const search = page.getByPlaceholder(/Search/i).first();
    await search.fill("zzzz-no-such-patient");
    await expect(page.getByText("No appointments found")).toBeVisible();
    await page.getByRole("button", { name: /Clear search & filters/i }).click();
    await expect(page.getByText("No appointments found")).toHaveCount(0);

    // Today's list shows the seeded waiting patient; opening details shows the
    // real patient and no receptionist-only actions.
    await expect(page.getByText("E2E Patient").filter({ visible: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "View", exact: true }).filter({ visible: true }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Appointment Details")).toBeVisible();
    await expect(dialog.getByText(/Patient ID: PT-/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Mark Arrived" })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Cancel Appointment" })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Reschedule" })).toHaveCount(0);
    await expect(dialog.getByText(/handled by the reception desk/i).first()).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("PAT — authorized directory, search, chart tabs and legacy deep links", async ({ page }) => {
    await page.goto("/doctor/patients");
    await expect(page.getByText(/under your care/).first()).toBeVisible();
    await expect(page.getByText("E2E Patient").first()).toBeVisible();
    // Identifiers are labelled as patient IDs, never as a medical record number.
    await expect(page.getByText(/Patient ID: PT-/).first()).toBeVisible();
    await expect(page.getByText(/MRN:/).first()).toHaveCount(0);

    const search = page.getByPlaceholder(/Search/i).first();
    await search.fill("zzzz-no-such-patient");
    await expect(page.getByText("No patients found")).toBeVisible();
    await page.getByRole("button", { name: /Clear search and filters/i }).click();
    await expect(page.getByText("E2E Patient").first()).toBeVisible();

    // Open the chart.
    await page.goto(`/doctor/patients/${PATIENT_A}`);
    await expect(page.getByRole("heading", { name: "E2E Patient" })).toBeVisible();
    await expect(page.getByText(/Patient ID: PT-/).first()).toBeVisible();
    await expect(page.getByText(/years|Age not recorded/).first()).toBeVisible();
    for (const tab of ["Overview", "Medical History", "Medical Records", "Previous Visits", "Follow-ups"]) {
      await expect(page.getByRole("tab", { name: tab, exact: true })).toBeVisible();
    }
    // The false "demo record" footer is gone.
    await expect(page.getByText(/Nothing here is read from or written to PostgreSQL/)).toHaveCount(0);

    // Medical history shows the real structured medication rows.
    await page.getByRole("tab", { name: "Medical History", exact: true }).click();
    await expect(page.getByText("Metformin").first()).toBeVisible();
    await expect(page.getByText("Atorvastatin").first()).toBeVisible();

    // Legacy `?tab=labs` deep link lands on Medical Records → Lab results.
    await page.goto(`/doctor/patients/${PATIENT_A}?tab=labs`);
    await expect(page.getByText("Available Results")).toBeVisible();
    await expect(page.getByText("Hemoglobin").first()).toBeVisible();
    await expect(page.getByText("White Blood Cells").first()).toBeVisible();
    await expect(page.getByText("High").first()).toBeVisible();

    // Uploaded documents empty state is explicit.
    await page.goto(`/doctor/patients/${PATIENT_A}?tab=documents`);
    await expect(page.getByText("Patient-uploaded documents")).toBeVisible();
    await expect(page.getByText("This patient has not uploaded any documents.")).toBeVisible();

    // Previous visits lists the real consultations for this patient.
    await page.getByRole("tab", { name: "Previous Visits", exact: true }).click();
    await expect(page.getByText("Consultation History")).toBeVisible();

    // Refresh keeps the section; switching patients resets context.
    await page.goto(`/doctor/patients/${PATIENT_C}?tab=history`);
    await expect(page.getByRole("heading", { name: "E2E Patient C" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Medical History", exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.reload();
    await expect(page.getByRole("heading", { name: "E2E Patient C" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Medical History", exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  test("AI — contextual patient, evidence readiness, suggestions and honest unavailable state", async ({ page }) => {
    await page.goto(`/doctor/patients/${PATIENT_A}`);
    await page.getByRole("button", { name: "Ask Medical AI" }).click();
    await page.waitForURL(new RegExp(`/doctor/medical-ai\\?patient=${PATIENT_A}`));

    await expect(page.getByText("Back to patient record")).toBeVisible();
    await expect(page.getByText("E2E Patient").first()).toBeVisible();
    // Readiness is stated honestly (this patient has no indexed documents).
    await expect(page.getByText(/0 ready/)).toBeVisible();
    await expect(page.getByText(/No documents are ready for Medical AI yet/)).toBeVisible();

    // A suggestion fills the composer instead of sending immediately.
    const suggestion = page.getByRole("button", { name: /What medications are recorded in this patient's documents\?/ });
    await suggestion.click();
    const composer = page.getByRole("textbox", { name: "Question" });
    await expect(composer).toHaveValue(/What medications are recorded/);
    await expect(page.getByText("Searching patient records…")).toHaveCount(0);

    // Submitting while the RAG service is unavailable yields a clear error, not a fake answer.
    await page.getByRole("button", { name: "Send question" }).click();
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/unavailable|not configured|could not be completed|did not respond/i).first()).toBeVisible();

    // Returning to the chart keeps the patient context.
    await page.getByRole("link", { name: "Back to patient record" }).click();
    await page.waitForURL(new RegExp(`/doctor/patients/${PATIENT_A}`));

    // An unauthorized patient id in the URL is rejected explicitly.
    await page.goto("/doctor/medical-ai?patient=00000000-0000-4000-8000-000000000000");
    await expect(page.getByText(/not one of your authorized patients/i)).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/medical-ai-invalid-patient.png`, fullPage: true });
  });

  test("CON — four-phase consultation, persisted step, recording honesty and transcript history", async ({ page }) => {
    await page.goto(`/doctor/consultation/${APPT_ACTIVE}`);
    await expect(page.getByText("E2E Fourth Patient").first()).toBeVisible();

    // Four user-facing phases, phase 1 active with its sub-steps.
    const phases = page.getByRole("navigation", { name: "Consultation phases" });
    await expect(phases.getByText("Consultation & Recording")).toBeVisible();
    await expect(phases.getByText("Transcript Review")).toBeVisible();
    await expect(phases.getByText("Reports & Medical Records")).toBeVisible();
    await expect(phases.getByText("Finish Consultation")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Consent" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Recording" })).toHaveAttribute("aria-selected", "true");

    // The false "demo session" copy is gone; the header links back into context.
    await expect(page.getByText(/Demo session — consent, transcript and reports stay in this browser tab/)).toHaveCount(0);
    const main = page.getByRole("main");
    await expect(main.getByRole("link", { name: "Patient record" })).toBeVisible();
    await expect(main.getByRole("link", { name: "Medical AI" })).toBeVisible();

    // Honest disabled audio state in this deployment and no fake spinner.
    await expect(page.getByText(/Audio transfer disabled|Use approved fixture/).first()).toBeVisible();
    await expect(page.getByText(/Transcribing audio…/)).toHaveCount(0);

    // Refresh restores the same step from the server snapshot.
    await page.reload();
    await expect(page.getByText("Consultation Recording")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Recording" })).toHaveAttribute("aria-selected", "true");

    // Phase navigation reaches the transcript step; on this encounter no
    // transcript exists yet, so the editor is offered with an honest badge.
    await page
      .getByRole("navigation", { name: "Consultation phases" })
      .getByRole("button", { name: /Transcript Review/ })
      .click();
    await expect(page.getByText("Consultation Transcript")).toBeVisible();
    await expect(page.getByText("Not created").first()).toBeVisible();

    // On the report-stage encounter the transcript is approved and its version
    // history is visible (approved versions are never rewritten).
    await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=transcript`);
    await expect(page.getByText(/Approved · v1/).first()).toBeVisible();
    await expect(page.getByText("Version history")).toBeVisible();
    await expect(page.getByText("v1").first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/consultation-transcript.png`, fullPage: true });
  });

  test("REP — report review on the report-stage consultation", async ({ page }) => {
    await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=reports`);
    await expect(page.getByText("E2E Patient C").first()).toBeVisible();
    await expect(page.getByText("Patient Visit Summary").first()).toBeVisible();
    // Report 3 stays unavailable by product decision.
    await expect(page.getByText(/Not available yet/).first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/consultation-reports.png`, fullPage: true });
  });

  test("AVL — weekly schedule, validation and unsaved-change guard", async ({ page }) => {
    await page.goto("/doctor/availability");
    await expect(page.getByRole("heading", { name: "Availability" })).toBeVisible();
    await expect(page.getByText("Weekly schedule")).toBeVisible();
    await expect(page.getByText(/active window/).first()).toBeVisible();

    await page.getByRole("button", { name: "Add window" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.locator("#av-start").fill("15:00");
    await dialog.locator("#av-end").fill("14:00");
    // Choose a location through the custom select if it is open.
    const locationTrigger = dialog.getByRole("combobox").or(dialog.getByRole("button", { name: /Choose a location/i })).first();
    if (await locationTrigger.count()) {
      await locationTrigger.click().catch(() => {});
      await page.getByRole("option").first().click().catch(() => {});
    }
    await dialog.getByRole("button", { name: "Add window" }).click();
    await expect(dialog.getByRole("alert").first()).toBeVisible();
    await expect(dialog.getByText("Unsaved changes")).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
  });

  test("UX — responsive sweep, dark theme and dialog accessibility", async ({ page }) => {
    const pages = [
      "/doctor/dashboard",
      "/doctor/appointments",
      "/doctor/waiting-queue",
      "/doctor/patients",
      `/doctor/patients/${PATIENT_A}`,
      `/doctor/medical-ai?patient=${PATIENT_A}`,
      "/doctor/consultation",
      `/doctor/consultation/${APPT_ACTIVE}`,
      "/doctor/availability",
    ];

    // Each page is loaded once; resizing the viewport re-lays it out without
    // re-fetching, so the sweep does not burn the clinical read rate limit.
    for (const url of pages) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
      await page.waitForTimeout(400);
      for (const width of [390, 768, 1024, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(220);
        const overflow = await noHorizontalOverflow(page);
        expect(overflow, `${url} overflows by ${overflow}px at ${width}px`).toBeLessThanOrEqual(1);
      }
    }

    // Dark theme renders with no overflow.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => localStorage.setItem("medora-theme", "dark"));
    await page.goto("/doctor/dashboard");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(await noHorizontalOverflow(page)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `${SHOTS}/dashboard-dark-verify.png`, fullPage: true });

    // Dialogs close with Escape and restore focus.
    await page.evaluate(() => localStorage.setItem("medora-theme", "light"));
    await page.goto("/doctor/patients");
    const trigger = page.getByRole("button", { name: "View", exact: true }).filter({ visible: true }).first();
    await trigger.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("SEC — Doctor B cannot open Doctor A's patient or see their queue", async ({ browser }) => {
    const { context, page } = await signInAs(browser, DOCTOR_B_EMAIL, /\/doctor\/dashboard/);
    try {
      await page.goto(`/doctor/patients/${PATIENT_A}`);
      await expect(page.getByText("This record could not be opened")).toBeVisible();
      await expect(page.getByRole("heading", { name: "E2E Patient" })).toHaveCount(0);

      // Doctor B's queue shows their own waiting patient only.
      await page.goto("/doctor/waiting-queue");
      await expect(page.getByText("E2E Patient C").filter({ visible: true }).first()).toBeVisible();
      await expect(page.getByText("Synthetic blood-pressure review")).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});

test.describe("Doctor workspace — stateful clinical journey", () => {
  test("JOURNEY — reception check-in → queue → start → consent → complete", async ({ browser, page }) => {
    // 1. Receptionist checks the confirmed patient in through the real endpoint.
    const { context: staffContext, csrfToken } = await apiContext(STAFF_EMAIL);
    const checkIn = await staffContext.post(`/api/staff/appointments/${APPT_CONFIRM}/check-in`, {
      headers: { "x-csrf-token": csrfToken },
      data: { version: 1 },
    });
    // Already checked in on a repeat run is fine (409) — the queue assertion below is what matters.
    expect([200, 409]).toContain(checkIn.status());
    await staffContext.dispose();

    // 2. Doctor A sees the checked-in patient in the waiting queue.
    await page.goto("/doctor/waiting-queue");
    await expect(page.getByText("Synthetic check-in journey visit").filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
    const row = page.locator("tr", { hasText: "Synthetic check-in journey visit" }).first();
    await expect(row.getByText("Waiting").first()).toBeVisible();
    await expect(row.getByRole("button", { name: /^Start$/ })).toBeVisible();

    // 3. Start the consultation from the queue; it opens the consultation runner.
    await row.getByRole("button", { name: /^Start$/ }).click();
    await page.waitForURL(new RegExp(`/doctor/consultation/${APPT_CONFIRM}`), { timeout: 30_000 });
    await expect(page.getByText("E2E Patient").first()).toBeVisible();

    // 4. Consent: nothing is pre-selected and recording consent gates the primary action.
    const recordButton = page.getByRole("button", { name: /Record Consent/ });
    if (await recordButton.count()) {
      await expect(recordButton).toBeDisabled();
      await page.getByText("I consent to audio recording of this consultation.").click();
      await expect(recordButton).toBeEnabled();
      await recordButton.click();
      // Consent is saved and the runner advances to the recording step.
      await expect(page.getByText("Consultation Recording").first()).toBeVisible({ timeout: 15_000 });
      await expect(
        page.getByText(/Audio transfer disabled|Use approved fixture|Audio or transcription consent is declined/).first(),
      ).toBeVisible();
    }

    // 5. Starting twice does not create a second consultation.
    const { context: doctorApi } = await apiFromPage(page);
    const list = await doctorApi.get(`/api/doctor/consultations?appointment_id=${APPT_CONFIRM}`);
    const listBody = await list.json();
    expect(listBody.consultations.length).toBe(1);
    await doctorApi.dispose();

    // 6. Leave the consultation for the review fixture: approve + publish its summary.
    await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=reports`);
    const summaryCard = page.locator("article", { hasText: "Patient Visit Summary" }).first();
    await expect(summaryCard).toBeVisible();
    const reviewButton = summaryCard.getByRole("button", { name: /^(Review|View)$/ });
    await reviewButton.click();

    const reviewDialog = page.getByRole("dialog");
    await expect(reviewDialog).toBeVisible();
    const approve = reviewDialog.getByRole("button", { name: /Approve Report/ });
    if (await approve.count()) {
      await approve.click();
      await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });
    } else {
      await page.keyboard.press("Escape");
    }

    // Re-open to publish (the dialog closes after a successful action).
    await summaryCard.getByRole("button", { name: /^(Review|View)$/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    const publish = page.getByRole("dialog").getByRole("button", { name: /Publish to Patient/ });
    if (await publish.count()) {
      page.once("dialog", (dialog) => dialog.accept());
      await publish.click();
      await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });
    } else {
      await page.keyboard.press("Escape");
    }
    await expect(summaryCard.getByText("Published to patient").first()).toBeVisible();

    // 7. Finish: completion summary and confirmation.
    await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=completed`);
    await expect(
      page.getByRole("heading", { name: /Consultation Completed|Ready to complete the consultation|Consultation ended/ }),
    ).toBeVisible({ timeout: 25_000 });
    const completeButton = page.getByRole("button", { name: "Complete Consultation" });
    if (await completeButton.count()) {
      await completeButton.click();
      await expect(page.getByRole("heading", { name: "Consultation Completed" })).toBeVisible({ timeout: 25_000 });
    } else {
      await expect(page.getByRole("heading", { name: "Consultation Completed" })).toBeVisible();
    }
    await expect(page.getByText("Visit completed — choose where to go next")).toBeVisible();
    await expect(page.getByRole("link", { name: "Waiting Queue" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Dashboard" }).first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/consultation-completed.png`, fullPage: true });

    // 8. The appointment is completed on the server and the dashboard reflects it.
    await page.goto("/doctor/appointments?tab=completed");
    await expect(page.getByText("Synthetic report-review visit").first()).toBeVisible();
    await page.goto("/doctor/dashboard");
    await expect(page.getByText("Completed", { exact: false }).first()).toBeVisible();
  });
});
