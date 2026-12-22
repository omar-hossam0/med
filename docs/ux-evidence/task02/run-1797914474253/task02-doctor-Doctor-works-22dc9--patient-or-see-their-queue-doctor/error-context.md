# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-doctor.spec.ts >> Doctor workspace — read-only checks >> SEC — Doctor B cannot open Doctor A's patient or see their queue
- Location: e2e\doctor\task02-doctor.spec.ts:380:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator:  getByText('E2E Patient C').first()
Expected: visible
Received: hidden
Timeout:  12000ms

Call log:
  - Expect "toBeVisible" getByText('E2E Patient C').first() with timeout 12000ms
  - waiting for getByText('E2E Patient C').first()
    25 × locator resolved to <p class="truncate text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">E2E Patient C</p>
       - unexpected value "hidden"

```

```yaml
- complementary:
  - link "Medora Doctor Portal":
    - /url: /doctor/dashboard
    - img "Medora Healthcare"
  - navigation "Doctor navigation":
    - paragraph: Workspace
    - list:
      - listitem:
        - link "Overview":
          - /url: /doctor/dashboard
      - listitem:
        - link "Appointments":
          - /url: /doctor/appointments
      - listitem:
        - link "Waiting Queue":
          - /url: /doctor/waiting-queue
    - paragraph: Clinical
    - list:
      - listitem:
        - link "My Patients":
          - /url: /doctor/patients
      - listitem:
        - link "Consultations":
          - /url: /doctor/consultation
      - listitem:
        - link "Medical AI":
          - /url: /doctor/medical-ai
    - paragraph: Management
    - list:
      - listitem:
        - link "My Availability":
          - /url: /doctor/availability
- banner:
  - combobox "Find one of your patients by name or patient ID"
  - button "Switch to Dark Mode"
  - button "Notifications":
    - img
  - button "Dr. E2E Second — account menu": Dr. E2E Second Dermatology
- main:
  - heading "Waiting Queue" [level=1]
  - paragraph: Track today's checked-in patients, see who is waiting, and start the next consultation.
  - button "Refresh"
  - list:
    - listitem:
      - button "1 Waiting"
    - listitem:
      - button "0 In Consultation"
    - listitem:
      - button "0 Completed"
    - listitem:
      - button "0 Expected"
  - heading "Today's Queue" [level=2]
  - paragraph: 1 patient in this view · ordered by scheduled time
  - textbox "Search waiting queue":
    - /placeholder: Search queue...
  - button "Call next"
  - tablist "Queue filter":
    - tab "All (1)" [selected]
    - tab "Waiting (1)"
    - tab "In Progress (0)"
    - tab "Completed (0)"
    - tab "Expected (0)"
  - table:
    - rowgroup:
      - row "# Patient Scheduled Waiting Reason Status Actions":
        - columnheader "#"
        - columnheader "Patient"
        - columnheader "Scheduled"
        - columnheader "Waiting"
        - columnheader "Reason"
        - columnheader "Status"
        - columnheader "Actions"
    - rowgroup:
      - row "1 E2E Patient C Male · 35 06:29 12 min Synthetic second-doctor visit Waiting Open patient record for E2E Patient C Details Start":
        - cell "1"
        - cell "E2E Patient C Male · 35":
          - paragraph: E2E Patient C
          - paragraph: Male · 35
        - cell "06:29"
        - cell "12 min"
        - cell "Synthetic second-doctor visit"
        - cell "Waiting"
        - cell "Open patient record for E2E Patient C Details Start":
          - button "Open patient record for E2E Patient C"
          - button "Details"
          - button "Start"
  - paragraph: Queue order follows the scheduled appointment time; the waiting column is measured from the recorded check-in time. Check-in and no-show status are managed by reception; starting a consultation updates the appointment on the server.
  - heading "Now Serving" [level=2]
  - text: Live
  - paragraph: No consultation in progress
  - paragraph: Start the next waiting patient to begin.
  - paragraph: "Next: E2E Patient C · 06:29"
  - button "Call"
  - heading "Queue Flow" [level=2]
  - list:
    - listitem: Checked in 1 then
    - listitem: In consultation 0 then
    - listitem: Completed 0 then
    - listitem: Expected later 0
  - paragraph: Calling a patient is a local prompt only. Reception confirms check-in, and no-show is recorded by staff — the doctor portal does not change those states.
- alert
```

# Test source

```ts
  289 |     await expect(page.getByText(/Transcribing audio…/)).toHaveCount(0);
  290 | 
  291 |     // Refresh restores the same step from the server snapshot.
  292 |     await page.reload();
  293 |     await expect(page.getByText("Consultation Recording")).toBeVisible();
  294 |     await expect(page.getByRole("tab", { name: "Recording" })).toHaveAttribute("aria-selected", "true");
  295 | 
  296 |     // Transcript phase: approved version + version history.
  297 |     await page.getByRole("tab", { name: "Transcript" }).click();
  298 |     await expect(page.getByText("Consultation Transcript")).toBeVisible();
  299 |     await expect(page.getByText(/Approved · v1/).first()).toBeVisible();
  300 |     await expect(page.getByText("Version history")).toBeVisible();
  301 |     await expect(page.getByText("v1").first()).toBeVisible();
  302 |     await page.screenshot({ path: `${SHOTS}/consultation-transcript.png`, fullPage: true });
  303 |   });
  304 | 
  305 |   test("REP — report review on the report-stage consultation", async ({ page }) => {
  306 |     await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=reports`);
  307 |     await expect(page.getByText("E2E Patient C").first()).toBeVisible();
  308 |     await expect(page.getByText("Patient Visit Summary").first()).toBeVisible();
  309 |     // Report 3 stays unavailable by product decision.
  310 |     await expect(page.getByText(/Not available yet/).first()).toBeVisible();
  311 |     await page.screenshot({ path: `${SHOTS}/consultation-reports.png`, fullPage: true });
  312 |   });
  313 | 
  314 |   test("AVL — weekly schedule, validation and unsaved-change guard", async ({ page }) => {
  315 |     await page.goto("/doctor/availability");
  316 |     await expect(page.getByRole("heading", { name: "Availability" })).toBeVisible();
  317 |     await expect(page.getByText("Weekly schedule")).toBeVisible();
  318 |     await expect(page.getByText(/active window/).first()).toBeVisible();
  319 | 
  320 |     await page.getByRole("button", { name: "Add window" }).click();
  321 |     const dialog = page.getByRole("dialog");
  322 |     await expect(dialog).toBeVisible();
  323 |     await dialog.locator("#av-start").fill("15:00");
  324 |     await dialog.locator("#av-end").fill("14:00");
  325 |     // Choose a location through the custom select if it is open.
  326 |     const locationTrigger = dialog.getByRole("combobox").or(dialog.getByRole("button", { name: /Choose a location/i })).first();
  327 |     if (await locationTrigger.count()) {
  328 |       await locationTrigger.click().catch(() => {});
  329 |       await page.getByRole("option").first().click().catch(() => {});
  330 |     }
  331 |     await dialog.getByRole("button", { name: "Add window" }).click();
  332 |     await expect(dialog.getByRole("alert").first()).toBeVisible();
  333 |     await expect(dialog.getByText("Unsaved changes")).toBeVisible();
  334 |     await dialog.getByRole("button", { name: "Cancel" }).click();
  335 |   });
  336 | 
  337 |   test("UX — responsive sweep, dark theme and dialog accessibility", async ({ page }) => {
  338 |     const pages = [
  339 |       "/doctor/dashboard",
  340 |       "/doctor/appointments",
  341 |       "/doctor/waiting-queue",
  342 |       "/doctor/patients",
  343 |       `/doctor/patients/${PATIENT_A}`,
  344 |       `/doctor/medical-ai?patient=${PATIENT_A}`,
  345 |       "/doctor/consultation",
  346 |       `/doctor/consultation/${APPT_ACTIVE}`,
  347 |       "/doctor/availability",
  348 |     ];
  349 | 
  350 |     for (const width of [390, 768, 1024, 1280, 1440]) {
  351 |       await page.setViewportSize({ width, height: 900 });
  352 |       for (const url of pages) {
  353 |         await page.goto(url, { waitUntil: "domcontentloaded" });
  354 |         await page.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => {});
  355 |         await page.waitForTimeout(400);
  356 |         const overflow = await noHorizontalOverflow(page);
  357 |         expect(overflow, `${url} overflows by ${overflow}px at ${width}px`).toBeLessThanOrEqual(1);
  358 |       }
  359 |     }
  360 | 
  361 |     // Dark theme renders with no overflow.
  362 |     await page.setViewportSize({ width: 1280, height: 800 });
  363 |     await page.evaluate(() => localStorage.setItem("medora-theme", "dark"));
  364 |     await page.goto("/doctor/dashboard");
  365 |     await page.reload();
  366 |     await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  367 |     expect(await noHorizontalOverflow(page)).toBeLessThanOrEqual(1);
  368 |     await page.screenshot({ path: `${SHOTS}/dashboard-dark-verify.png`, fullPage: true });
  369 | 
  370 |     // Dialogs close with Escape and restore focus.
  371 |     await page.evaluate(() => localStorage.setItem("medora-theme", "light"));
  372 |     await page.goto("/doctor/patients");
  373 |     const trigger = page.getByRole("button", { name: /^View$/ }).first();
  374 |     await trigger.click();
  375 |     await expect(page.getByRole("dialog")).toBeVisible();
  376 |     await page.keyboard.press("Escape");
  377 |     await expect(page.getByRole("dialog")).toHaveCount(0);
  378 |   });
  379 | 
  380 |   test("SEC — Doctor B cannot open Doctor A's patient or see their queue", async ({ browser }) => {
  381 |     const { context, page } = await signInAs(browser, DOCTOR_B_EMAIL, /\/doctor\/dashboard/);
  382 |     try {
  383 |       await page.goto(`/doctor/patients/${PATIENT_A}`);
  384 |       await expect(page.getByText("This record could not be opened")).toBeVisible();
  385 |       await expect(page.getByRole("heading", { name: "E2E Patient" })).toHaveCount(0);
  386 | 
  387 |       // Doctor B's queue shows their own waiting patient only.
  388 |       await page.goto("/doctor/waiting-queue");
> 389 |       await expect(page.getByText("E2E Patient C").first()).toBeVisible();
      |                                                             ^ Error: expect(locator).toBeVisible() failed
  390 |       await expect(page.getByText("Synthetic blood-pressure review")).toHaveCount(0);
  391 |     } finally {
  392 |       await context.close();
  393 |     }
  394 |   });
  395 | });
  396 | 
  397 | test.describe("Doctor workspace — stateful clinical journey", () => {
  398 |   test("JOURNEY — reception check-in → queue → start → consent → complete", async ({ browser, page }) => {
  399 |     // 1. Receptionist checks the confirmed patient in through the real endpoint.
  400 |     const { context: staffContext, csrfToken } = await apiContext(STAFF_EMAIL);
  401 |     const checkIn = await staffContext.post(`/api/staff/appointments/${APPT_CONFIRM}/check-in`, {
  402 |       headers: { "x-csrf-token": csrfToken },
  403 |       data: { version: 1 },
  404 |     });
  405 |     // Already checked in on a repeat run is fine (409) — the queue assertion below is what matters.
  406 |     expect([200, 409]).toContain(checkIn.status());
  407 |     await staffContext.dispose();
  408 | 
  409 |     // 2. Doctor A sees the checked-in patient in the waiting queue.
  410 |     await page.goto("/doctor/waiting-queue");
  411 |     await expect(page.getByText("Synthetic check-in journey visit").first()).toBeVisible({ timeout: 20_000 });
  412 |     const row = page.locator("tr", { hasText: "Synthetic check-in journey visit" }).first();
  413 |     await expect(row.getByText("Waiting").first()).toBeVisible();
  414 |     await expect(row.getByRole("button", { name: /^Start$/ })).toBeVisible();
  415 | 
  416 |     // 3. Start the consultation from the queue; it opens the consultation runner.
  417 |     await row.getByRole("button", { name: /^Start$/ }).click();
  418 |     await page.waitForURL(new RegExp(`/doctor/consultation/${APPT_CONFIRM}`), { timeout: 30_000 });
  419 |     await expect(page.getByText("E2E Patient").first()).toBeVisible();
  420 | 
  421 |     // 4. Consent: nothing is pre-selected and recording consent gates the primary action.
  422 |     const recordButton = page.getByRole("button", { name: /Record Consent/ });
  423 |     if (await recordButton.count()) {
  424 |       await expect(recordButton).toBeDisabled();
  425 |       await page.getByText("I consent to audio recording of this consultation.").click();
  426 |       await expect(recordButton).toBeEnabled();
  427 |       await recordButton.click();
  428 |       await expect(page.getByRole("button", { name: /Continue to Recording/ })).toBeVisible();
  429 |     }
  430 | 
  431 |     // 5. Starting twice does not create a second consultation.
  432 |     const { context: doctorApi, csrfToken: doctorCsrf } = await apiContext("e2e.doctor@medora.test");
  433 |     const list = await doctorApi.get(`/api/doctor/consultations?appointment_id=${APPT_CONFIRM}`);
  434 |     const listBody = await list.json();
  435 |     expect(listBody.consultations.length).toBe(1);
  436 |     await doctorApi.dispose();
  437 | 
  438 |     // 6. Leave the consultation for the review fixture: approve + publish its summary.
  439 |     await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=reports`);
  440 |     const summaryCard = page.locator("article", { hasText: "Patient Visit Summary" }).first();
  441 |     await expect(summaryCard).toBeVisible();
  442 |     const reviewButton = summaryCard.getByRole("button", { name: /^(Review|View)$/ });
  443 |     await reviewButton.click();
  444 | 
  445 |     const reviewDialog = page.getByRole("dialog");
  446 |     const approve = reviewDialog.getByRole("button", { name: /Approve Report/ });
  447 |     if (await approve.count()) {
  448 |       await approve.click();
  449 |       await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });
  450 |     } else {
  451 |       await page.keyboard.press("Escape");
  452 |     }
  453 | 
  454 |     // Re-open to publish (the dialog closes after a successful action).
  455 |     await summaryCard.getByRole("button", { name: /^(Review|View)$/ }).click();
  456 |     const publish = page.getByRole("dialog").getByRole("button", { name: /Publish to Patient/ });
  457 |     if (await publish.count()) {
  458 |       await publish.click();
  459 |       await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });
  460 |     } else {
  461 |       await page.keyboard.press("Escape");
  462 |     }
  463 |     await expect(summaryCard.getByText("Published to patient").first()).toBeVisible();
  464 | 
  465 |     // 7. Finish: completion summary and confirmation.
  466 |     await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=completed`);
  467 |     const completeButton = page.getByRole("button", { name: /^Complete Consultation$/ });
  468 |     if (await completeButton.count()) {
  469 |       await completeButton.click();
  470 |       await expect(page.getByText("Consultation Completed")).toBeVisible({ timeout: 20_000 });
  471 |     } else {
  472 |       await expect(page.getByText("Consultation Completed")).toBeVisible();
  473 |     }
  474 |     await expect(page.getByText("Visit completed — choose where to go next")).toBeVisible();
  475 |     await expect(page.getByRole("link", { name: "Waiting Queue" }).first()).toBeVisible();
  476 |     await expect(page.getByRole("link", { name: "Dashboard" }).first()).toBeVisible();
  477 |     await page.screenshot({ path: `${SHOTS}/consultation-completed.png`, fullPage: true });
  478 | 
  479 |     // 8. The appointment is completed on the server and the dashboard reflects it.
  480 |     await page.goto("/doctor/appointments?tab=completed");
  481 |     await expect(page.getByText("Synthetic report-review visit").first()).toBeVisible();
  482 |     await page.goto("/doctor/dashboard");
  483 |     await expect(page.getByText("Completed", { exact: false }).first()).toBeVisible();
  484 |   });
  485 | });
  486 | 
```