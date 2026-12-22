# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-doctor.spec.ts >> Doctor workspace — stateful clinical journey >> JOURNEY — reception check-in → queue → start → consent → complete
- Location: e2e\doctor\task02-doctor.spec.ts:421:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('tr').filter({ hasText: 'Synthetic check-in journey visit' }).first().getByText('Waiting').first()
Expected: visible
Timeout: 12000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" locator('tr').filter({ hasText: 'Synthetic check-in journey visit' }).first().getByText('Waiting').first() with timeout 12000ms
  - waiting for locator('tr').filter({ hasText: 'Synthetic check-in journey visit' }).first().getByText('Waiting').first()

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
  - button "Dr. E2E Doctor — account menu": Dr. E2E Doctor Cardiology
- main:
  - heading "Waiting Queue" [level=1]
  - paragraph: Track today's checked-in patients, see who is waiting, and start the next consultation.
  - button "Refresh"
  - list:
    - listitem:
      - button "1 Waiting"
    - listitem:
      - button "2 In Consultation"
    - listitem:
      - button "2 Completed"
    - listitem:
      - button "6 Expected"
  - heading "Today's Queue" [level=2]
  - paragraph: 5 patients in this view · ordered by scheduled time
  - textbox "Search waiting queue":
    - /placeholder: Search queue...
  - button "Call next"
  - tablist "Queue filter":
    - tab "All (5)" [selected]
    - tab "Waiting (1)"
    - tab "In Progress (2)"
    - tab "Completed (2)"
    - tab "Expected (6)"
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
      - row "— E2E Fourth Patient Female · 36 07:30 In room Synthetic active consultation In Progress Open patient record for E2E Fourth Patient Details Open":
        - cell "—"
        - cell "E2E Fourth Patient Female · 36":
          - paragraph: E2E Fourth Patient
          - paragraph: Female · 36
        - cell "07:30"
        - cell "In room"
        - cell "Synthetic active consultation"
        - cell "In Progress"
        - cell "Open patient record for E2E Fourth Patient Details Open":
          - button "Open patient record for E2E Fourth Patient"
          - button "Details"
          - button "Open"
      - row "— E2E Patient Not recorded · Age not recorded 08:28 In room Synthetic check-in journey visit In Progress Open patient record for E2E Patient Details Open":
        - cell "—"
        - cell "E2E Patient Not recorded · Age not recorded":
          - paragraph: E2E Patient
          - paragraph: Not recorded · Age not recorded
        - cell "08:28"
        - cell "In room"
        - cell "Synthetic check-in journey visit"
        - cell "In Progress"
        - cell "Open patient record for E2E Patient Details Open":
          - button "Open patient record for E2E Patient"
          - button "Details"
          - button "Open"
      - row "1 E2E Patient Not recorded · Age not recorded 07:23 44 min Synthetic blood-pressure review Waiting Open patient record for E2E Patient Details Start":
        - cell "1"
        - cell "E2E Patient Not recorded · Age not recorded":
          - paragraph: E2E Patient
          - paragraph: Not recorded · Age not recorded
        - cell "07:23"
        - cell "44 min"
        - cell "Synthetic blood-pressure review"
        - cell "Waiting"
        - cell "Open patient record for E2E Patient Details Start":
          - button "Open patient record for E2E Patient"
          - button "Details"
          - button "Start"
      - row "— E2E Patient Not recorded · Age not recorded 06:43 — Synthetic morning follow-up Completed Open patient record for E2E Patient Details":
        - cell "—"
        - cell "E2E Patient Not recorded · Age not recorded":
          - paragraph: E2E Patient
          - paragraph: Not recorded · Age not recorded
        - cell "06:43"
        - cell "—"
        - cell "Synthetic morning follow-up"
        - cell "Completed"
        - cell "Open patient record for E2E Patient Details":
          - button "Open patient record for E2E Patient"
          - button "Details"
      - row "— E2E Patient C Male · 35 06:58 — Synthetic report-review visit Completed Open patient record for E2E Patient C Details":
        - cell "—"
        - cell "E2E Patient C Male · 35":
          - paragraph: E2E Patient C
          - paragraph: Male · 35
        - cell "06:58"
        - cell "—"
        - cell "Synthetic report-review visit"
        - cell "Completed"
        - cell "Open patient record for E2E Patient C Details":
          - button "Open patient record for E2E Patient C"
          - button "Details"
  - paragraph: Queue order follows the scheduled appointment time; the waiting column is measured from the recorded check-in time. Check-in and no-show status are managed by reception; starting a consultation updates the appointment on the server.
  - heading "Now Serving" [level=2]
  - text: Live
  - paragraph: E2E Fourth Patient
  - paragraph: Children's Clinic
  - paragraph: Synthetic active consultation
  - button "Open consultation"
  - paragraph: "Next: E2E Patient · 07:23"
  - button "Call"
  - heading "Queue Flow" [level=2]
  - list:
    - listitem: Checked in 1 then
    - listitem: In consultation 2 then
    - listitem: Completed 2 then
    - listitem: Expected later 6
  - paragraph: Calling a patient is a local prompt only. Reception confirms check-in, and no-show is recorded by staff — the doctor portal does not change those states.
- alert
```

# Test source

```ts
  336 |     await expect(page.getByText("Weekly schedule")).toBeVisible();
  337 |     await expect(page.getByText(/active window/).first()).toBeVisible();
  338 | 
  339 |     await page.getByRole("button", { name: "Add window" }).click();
  340 |     const dialog = page.getByRole("dialog");
  341 |     await expect(dialog).toBeVisible();
  342 |     await dialog.locator("#av-start").fill("15:00");
  343 |     await dialog.locator("#av-end").fill("14:00");
  344 |     // Choose a location through the custom select if it is open.
  345 |     const locationTrigger = dialog.getByRole("combobox").or(dialog.getByRole("button", { name: /Choose a location/i })).first();
  346 |     if (await locationTrigger.count()) {
  347 |       await locationTrigger.click().catch(() => {});
  348 |       await page.getByRole("option").first().click().catch(() => {});
  349 |     }
  350 |     await dialog.getByRole("button", { name: "Add window" }).click();
  351 |     await expect(dialog.getByRole("alert").first()).toBeVisible();
  352 |     await expect(dialog.getByText("Unsaved changes")).toBeVisible();
  353 |     await dialog.getByRole("button", { name: "Cancel" }).click();
  354 |   });
  355 | 
  356 |   test("UX — responsive sweep, dark theme and dialog accessibility", async ({ page }) => {
  357 |     const pages = [
  358 |       "/doctor/dashboard",
  359 |       "/doctor/appointments",
  360 |       "/doctor/waiting-queue",
  361 |       "/doctor/patients",
  362 |       `/doctor/patients/${PATIENT_A}`,
  363 |       `/doctor/medical-ai?patient=${PATIENT_A}`,
  364 |       "/doctor/consultation",
  365 |       `/doctor/consultation/${APPT_ACTIVE}`,
  366 |       "/doctor/availability",
  367 |     ];
  368 | 
  369 |     // Each page is loaded once; resizing the viewport re-lays it out without
  370 |     // re-fetching, so the sweep does not burn the clinical read rate limit.
  371 |     for (const url of pages) {
  372 |       await page.setViewportSize({ width: 1280, height: 900 });
  373 |       await page.goto(url, { waitUntil: "domcontentloaded" });
  374 |       await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  375 |       await page.waitForTimeout(400);
  376 |       for (const width of [390, 768, 1024, 1280, 1440]) {
  377 |         await page.setViewportSize({ width, height: 900 });
  378 |         await page.waitForTimeout(220);
  379 |         const overflow = await noHorizontalOverflow(page);
  380 |         expect(overflow, `${url} overflows by ${overflow}px at ${width}px`).toBeLessThanOrEqual(1);
  381 |       }
  382 |     }
  383 | 
  384 |     // Dark theme renders with no overflow.
  385 |     await page.setViewportSize({ width: 1280, height: 800 });
  386 |     await page.evaluate(() => localStorage.setItem("medora-theme", "dark"));
  387 |     await page.goto("/doctor/dashboard");
  388 |     await page.reload();
  389 |     await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  390 |     expect(await noHorizontalOverflow(page)).toBeLessThanOrEqual(1);
  391 |     await page.screenshot({ path: `${SHOTS}/dashboard-dark-verify.png`, fullPage: true });
  392 | 
  393 |     // Dialogs close with Escape and restore focus.
  394 |     await page.evaluate(() => localStorage.setItem("medora-theme", "light"));
  395 |     await page.goto("/doctor/patients");
  396 |     const trigger = page.getByRole("button", { name: "View", exact: true }).filter({ visible: true }).first();
  397 |     await trigger.click();
  398 |     await expect(page.getByRole("dialog")).toBeVisible();
  399 |     await page.keyboard.press("Escape");
  400 |     await expect(page.getByRole("dialog")).toHaveCount(0);
  401 |   });
  402 | 
  403 |   test("SEC — Doctor B cannot open Doctor A's patient or see their queue", async ({ browser }) => {
  404 |     const { context, page } = await signInAs(browser, DOCTOR_B_EMAIL, /\/doctor\/dashboard/);
  405 |     try {
  406 |       await page.goto(`/doctor/patients/${PATIENT_A}`);
  407 |       await expect(page.getByText("This record could not be opened")).toBeVisible();
  408 |       await expect(page.getByRole("heading", { name: "E2E Patient" })).toHaveCount(0);
  409 | 
  410 |       // Doctor B's queue shows their own waiting patient only.
  411 |       await page.goto("/doctor/waiting-queue");
  412 |       await expect(page.getByText("E2E Patient C").filter({ visible: true }).first()).toBeVisible();
  413 |       await expect(page.getByText("Synthetic blood-pressure review")).toHaveCount(0);
  414 |     } finally {
  415 |       await context.close();
  416 |     }
  417 |   });
  418 | });
  419 | 
  420 | test.describe("Doctor workspace — stateful clinical journey", () => {
  421 |   test("JOURNEY — reception check-in → queue → start → consent → complete", async ({ browser, page }) => {
  422 |     // 1. Receptionist checks the confirmed patient in through the real endpoint.
  423 |     const { context: staffContext, csrfToken } = await apiContext(STAFF_EMAIL);
  424 |     const checkIn = await staffContext.post(`/api/staff/appointments/${APPT_CONFIRM}/check-in`, {
  425 |       headers: { "x-csrf-token": csrfToken },
  426 |       data: { version: 1 },
  427 |     });
  428 |     // Already checked in on a repeat run is fine (409) — the queue assertion below is what matters.
  429 |     expect([200, 409]).toContain(checkIn.status());
  430 |     await staffContext.dispose();
  431 | 
  432 |     // 2. Doctor A sees the checked-in patient in the waiting queue.
  433 |     await page.goto("/doctor/waiting-queue");
  434 |     await expect(page.getByText("Synthetic check-in journey visit").filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  435 |     const row = page.locator("tr", { hasText: "Synthetic check-in journey visit" }).first();
> 436 |     await expect(row.getByText("Waiting").first()).toBeVisible();
      |                                                    ^ Error: expect(locator).toBeVisible() failed
  437 |     await expect(row.getByRole("button", { name: /^Start$/ })).toBeVisible();
  438 | 
  439 |     // 3. Start the consultation from the queue; it opens the consultation runner.
  440 |     await row.getByRole("button", { name: /^Start$/ }).click();
  441 |     await page.waitForURL(new RegExp(`/doctor/consultation/${APPT_CONFIRM}`), { timeout: 30_000 });
  442 |     await expect(page.getByText("E2E Patient").first()).toBeVisible();
  443 | 
  444 |     // 4. Consent: nothing is pre-selected and recording consent gates the primary action.
  445 |     const recordButton = page.getByRole("button", { name: /Record Consent/ });
  446 |     if (await recordButton.count()) {
  447 |       await expect(recordButton).toBeDisabled();
  448 |       await page.getByText("I consent to audio recording of this consultation.").click();
  449 |       await expect(recordButton).toBeEnabled();
  450 |       await recordButton.click();
  451 |       // Consent is saved and the runner advances to the recording step.
  452 |       await expect(page.getByText("Consultation Recording").first()).toBeVisible({ timeout: 15_000 });
  453 |       await expect(page.getByText("Recording metadata is stored").or(page.getByRole("button", { name: "Start Recording" })).first()).toBeVisible();
  454 |     }
  455 | 
  456 |     // 5. Starting twice does not create a second consultation.
  457 |     const { context: doctorApi } = await apiFromPage(page);
  458 |     const list = await doctorApi.get(`/api/doctor/consultations?appointment_id=${APPT_CONFIRM}`);
  459 |     const listBody = await list.json();
  460 |     expect(listBody.consultations.length).toBe(1);
  461 |     await doctorApi.dispose();
  462 | 
  463 |     // 6. Leave the consultation for the review fixture: approve + publish its summary.
  464 |     await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=reports`);
  465 |     const summaryCard = page.locator("article", { hasText: "Patient Visit Summary" }).first();
  466 |     await expect(summaryCard).toBeVisible();
  467 |     const reviewButton = summaryCard.getByRole("button", { name: /^(Review|View)$/ });
  468 |     await reviewButton.click();
  469 | 
  470 |     const reviewDialog = page.getByRole("dialog");
  471 |     const approve = reviewDialog.getByRole("button", { name: /Approve Report/ });
  472 |     if (await approve.count()) {
  473 |       await approve.click();
  474 |       await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });
  475 |     } else {
  476 |       await page.keyboard.press("Escape");
  477 |     }
  478 | 
  479 |     // Re-open to publish (the dialog closes after a successful action).
  480 |     await summaryCard.getByRole("button", { name: /^(Review|View)$/ }).click();
  481 |     const publish = page.getByRole("dialog").getByRole("button", { name: /Publish to Patient/ });
  482 |     if (await publish.count()) {
  483 |       await publish.click();
  484 |       await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });
  485 |     } else {
  486 |       await page.keyboard.press("Escape");
  487 |     }
  488 |     await expect(summaryCard.getByText("Published to patient").first()).toBeVisible();
  489 | 
  490 |     // 7. Finish: completion summary and confirmation.
  491 |     await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=completed`);
  492 |     await expect(
  493 |       page.getByRole("heading", { name: /Consultation Completed|Ready to complete the consultation|Consultation ended/ }),
  494 |     ).toBeVisible({ timeout: 25_000 });
  495 |     const completeButton = page.getByRole("button", { name: "Complete Consultation" });
  496 |     if (await completeButton.count()) {
  497 |       await completeButton.click();
  498 |       await expect(page.getByRole("heading", { name: "Consultation Completed" })).toBeVisible({ timeout: 25_000 });
  499 |     } else {
  500 |       await expect(page.getByRole("heading", { name: "Consultation Completed" })).toBeVisible();
  501 |     }
  502 |     await expect(page.getByText("Visit completed — choose where to go next")).toBeVisible();
  503 |     await expect(page.getByRole("link", { name: "Waiting Queue" }).first()).toBeVisible();
  504 |     await expect(page.getByRole("link", { name: "Dashboard" }).first()).toBeVisible();
  505 |     await page.screenshot({ path: `${SHOTS}/consultation-completed.png`, fullPage: true });
  506 | 
  507 |     // 8. The appointment is completed on the server and the dashboard reflects it.
  508 |     await page.goto("/doctor/appointments?tab=completed");
  509 |     await expect(page.getByText("Synthetic report-review visit").first()).toBeVisible();
  510 |     await page.goto("/doctor/dashboard");
  511 |     await expect(page.getByText("Completed", { exact: false }).first()).toBeVisible();
  512 |   });
  513 | });
  514 | 
```