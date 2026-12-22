# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-doctor.spec.ts >> Doctor workspace — stateful clinical journey >> JOURNEY — reception check-in → queue → start → consent → complete
- Location: e2e\doctor\task02-doctor.spec.ts:407:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('button', { name: /Continue to Recording/ })
Expected: visible
Timeout: 12000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('button', { name: /Continue to Recording/ }) with timeout 12000ms
  - waiting for getByRole('button', { name: /Continue to Recording/ })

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
  - link "Consultation Workspace":
    - /url: /doctor/consultation
  - paragraph: Every action here is saved to this consultation on the server.
  - paragraph: E2E Patient
  - paragraph: Synthetic check-in journey visit
  - paragraph: Synthetic check-in journey visit
  - text: in progress
  - link "Patient record":
    - /url: /doctor/patients/aa3a1077-ec22-4e33-a870-13d368d808a3
  - link "Medical records":
    - /url: /doctor/patients/aa3a1077-ec22-4e33-a870-13d368d808a3?tab=records&section=documents
  - link "Medical AI":
    - /url: /doctor/medical-ai?patient=aa3a1077-ec22-4e33-a870-13d368d808a3
  - text: Opening these leaves this consultation saved exactly as it is.
  - navigation "Consultation phases":
    - list:
      - listitem:
        - button "Consultation & Recording"
      - listitem:
        - button "Transcript Review"
      - listitem:
        - button "Reports & Medical Records" [disabled]
      - listitem:
        - button "Finish Consultation" [disabled]
  - tablist "Steps in this phase":
    - text: Transcript Review
    - tab "Transcript" [selected]
  - heading "Consultation Transcript" [level=2]
  - text: Not created
  - paragraph: Write the transcript, save it as a version, then approve that version. Approval is what unlocks the Reports step.
  - textbox "Consultation transcript":
    - /placeholder: "Doctor: … Patient: …"
  - paragraph: Speech-to-text is not enabled in this deployment. This text is stored verbatim as a transcript version attributed to you; no model was used to produce it.
  - button "Back"
  - button "Save Version" [disabled]
  - button "Approve Transcript" [disabled]
  - heading "Transcript Status" [level=3]
  - text: Draft
  - list:
    - listitem: Transcript saved as a version.
    - listitem: No unsaved changes.
    - listitem: Approved by you.
  - paragraph: Version history
  - paragraph: No version yet
- alert: Medora — Smarter Healthcare for Healthier Lives
```

# Test source

```ts
  337 |       await locationTrigger.click().catch(() => {});
  338 |       await page.getByRole("option").first().click().catch(() => {});
  339 |     }
  340 |     await dialog.getByRole("button", { name: "Add window" }).click();
  341 |     await expect(dialog.getByRole("alert").first()).toBeVisible();
  342 |     await expect(dialog.getByText("Unsaved changes")).toBeVisible();
  343 |     await dialog.getByRole("button", { name: "Cancel" }).click();
  344 |   });
  345 | 
  346 |   test("UX — responsive sweep, dark theme and dialog accessibility", async ({ page }) => {
  347 |     const pages = [
  348 |       "/doctor/dashboard",
  349 |       "/doctor/appointments",
  350 |       "/doctor/waiting-queue",
  351 |       "/doctor/patients",
  352 |       `/doctor/patients/${PATIENT_A}`,
  353 |       `/doctor/medical-ai?patient=${PATIENT_A}`,
  354 |       "/doctor/consultation",
  355 |       `/doctor/consultation/${APPT_ACTIVE}`,
  356 |       "/doctor/availability",
  357 |     ];
  358 | 
  359 |     for (const width of [390, 768, 1024, 1280, 1440]) {
  360 |       await page.setViewportSize({ width, height: 900 });
  361 |       for (const url of pages) {
  362 |         await page.goto(url, { waitUntil: "domcontentloaded" });
  363 |         await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
  364 |         await page.waitForTimeout(250);
  365 |         const overflow = await noHorizontalOverflow(page);
  366 |         expect(overflow, `${url} overflows by ${overflow}px at ${width}px`).toBeLessThanOrEqual(1);
  367 |       }
  368 |     }
  369 | 
  370 |     // Dark theme renders with no overflow.
  371 |     await page.setViewportSize({ width: 1280, height: 800 });
  372 |     await page.evaluate(() => localStorage.setItem("medora-theme", "dark"));
  373 |     await page.goto("/doctor/dashboard");
  374 |     await page.reload();
  375 |     await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  376 |     expect(await noHorizontalOverflow(page)).toBeLessThanOrEqual(1);
  377 |     await page.screenshot({ path: `${SHOTS}/dashboard-dark-verify.png`, fullPage: true });
  378 | 
  379 |     // Dialogs close with Escape and restore focus.
  380 |     await page.evaluate(() => localStorage.setItem("medora-theme", "light"));
  381 |     await page.goto("/doctor/patients");
  382 |     const trigger = page.getByRole("button", { name: "View", exact: true }).filter({ visible: true }).first();
  383 |     await trigger.click();
  384 |     await expect(page.getByRole("dialog")).toBeVisible();
  385 |     await page.keyboard.press("Escape");
  386 |     await expect(page.getByRole("dialog")).toHaveCount(0);
  387 |   });
  388 | 
  389 |   test("SEC — Doctor B cannot open Doctor A's patient or see their queue", async ({ browser }) => {
  390 |     const { context, page } = await signInAs(browser, DOCTOR_B_EMAIL, /\/doctor\/dashboard/);
  391 |     try {
  392 |       await page.goto(`/doctor/patients/${PATIENT_A}`);
  393 |       await expect(page.getByText("This record could not be opened")).toBeVisible();
  394 |       await expect(page.getByRole("heading", { name: "E2E Patient" })).toHaveCount(0);
  395 | 
  396 |       // Doctor B's queue shows their own waiting patient only.
  397 |       await page.goto("/doctor/waiting-queue");
  398 |       await expect(page.getByText("E2E Patient C").filter({ visible: true }).first()).toBeVisible();
  399 |       await expect(page.getByText("Synthetic blood-pressure review")).toHaveCount(0);
  400 |     } finally {
  401 |       await context.close();
  402 |     }
  403 |   });
  404 | });
  405 | 
  406 | test.describe("Doctor workspace — stateful clinical journey", () => {
  407 |   test("JOURNEY — reception check-in → queue → start → consent → complete", async ({ browser, page }) => {
  408 |     // 1. Receptionist checks the confirmed patient in through the real endpoint.
  409 |     const { context: staffContext, csrfToken } = await apiContext(STAFF_EMAIL);
  410 |     const checkIn = await staffContext.post(`/api/staff/appointments/${APPT_CONFIRM}/check-in`, {
  411 |       headers: { "x-csrf-token": csrfToken },
  412 |       data: { version: 1 },
  413 |     });
  414 |     // Already checked in on a repeat run is fine (409) — the queue assertion below is what matters.
  415 |     expect([200, 409]).toContain(checkIn.status());
  416 |     await staffContext.dispose();
  417 | 
  418 |     // 2. Doctor A sees the checked-in patient in the waiting queue.
  419 |     await page.goto("/doctor/waiting-queue");
  420 |     await expect(page.getByText("Synthetic check-in journey visit").filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  421 |     const row = page.locator("tr", { hasText: "Synthetic check-in journey visit" }).first();
  422 |     await expect(row.getByText("Waiting").first()).toBeVisible();
  423 |     await expect(row.getByRole("button", { name: /^Start$/ })).toBeVisible();
  424 | 
  425 |     // 3. Start the consultation from the queue; it opens the consultation runner.
  426 |     await row.getByRole("button", { name: /^Start$/ }).click();
  427 |     await page.waitForURL(new RegExp(`/doctor/consultation/${APPT_CONFIRM}`), { timeout: 30_000 });
  428 |     await expect(page.getByText("E2E Patient").first()).toBeVisible();
  429 | 
  430 |     // 4. Consent: nothing is pre-selected and recording consent gates the primary action.
  431 |     const recordButton = page.getByRole("button", { name: /Record Consent/ });
  432 |     if (await recordButton.count()) {
  433 |       await expect(recordButton).toBeDisabled();
  434 |       await page.getByText("I consent to audio recording of this consultation.").click();
  435 |       await expect(recordButton).toBeEnabled();
  436 |       await recordButton.click();
> 437 |       await expect(page.getByRole("button", { name: /Continue to Recording/ })).toBeVisible();
      |                                                                                 ^ Error: expect(locator).toBeVisible() failed
  438 |     }
  439 | 
  440 |     // 5. Starting twice does not create a second consultation.
  441 |     const { context: doctorApi } = await apiFromPage(page);
  442 |     const list = await doctorApi.get(`/api/doctor/consultations?appointment_id=${APPT_CONFIRM}`);
  443 |     const listBody = await list.json();
  444 |     expect(listBody.consultations.length).toBe(1);
  445 |     await doctorApi.dispose();
  446 | 
  447 |     // 6. Leave the consultation for the review fixture: approve + publish its summary.
  448 |     await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=reports`);
  449 |     const summaryCard = page.locator("article", { hasText: "Patient Visit Summary" }).first();
  450 |     await expect(summaryCard).toBeVisible();
  451 |     const reviewButton = summaryCard.getByRole("button", { name: /^(Review|View)$/ });
  452 |     await reviewButton.click();
  453 | 
  454 |     const reviewDialog = page.getByRole("dialog");
  455 |     const approve = reviewDialog.getByRole("button", { name: /Approve Report/ });
  456 |     if (await approve.count()) {
  457 |       await approve.click();
  458 |       await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });
  459 |     } else {
  460 |       await page.keyboard.press("Escape");
  461 |     }
  462 | 
  463 |     // Re-open to publish (the dialog closes after a successful action).
  464 |     await summaryCard.getByRole("button", { name: /^(Review|View)$/ }).click();
  465 |     const publish = page.getByRole("dialog").getByRole("button", { name: /Publish to Patient/ });
  466 |     if (await publish.count()) {
  467 |       await publish.click();
  468 |       await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });
  469 |     } else {
  470 |       await page.keyboard.press("Escape");
  471 |     }
  472 |     await expect(summaryCard.getByText("Published to patient").first()).toBeVisible();
  473 | 
  474 |     // 7. Finish: completion summary and confirmation.
  475 |     await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=completed`);
  476 |     const completeButton = page.getByRole("button", { name: /^Complete Consultation$/ });
  477 |     if (await completeButton.count()) {
  478 |       await completeButton.click();
  479 |       await expect(page.getByText("Consultation Completed")).toBeVisible({ timeout: 20_000 });
  480 |     } else {
  481 |       await expect(page.getByText("Consultation Completed")).toBeVisible();
  482 |     }
  483 |     await expect(page.getByText("Visit completed — choose where to go next")).toBeVisible();
  484 |     await expect(page.getByRole("link", { name: "Waiting Queue" }).first()).toBeVisible();
  485 |     await expect(page.getByRole("link", { name: "Dashboard" }).first()).toBeVisible();
  486 |     await page.screenshot({ path: `${SHOTS}/consultation-completed.png`, fullPage: true });
  487 | 
  488 |     // 8. The appointment is completed on the server and the dashboard reflects it.
  489 |     await page.goto("/doctor/appointments?tab=completed");
  490 |     await expect(page.getByText("Synthetic report-review visit").first()).toBeVisible();
  491 |     await page.goto("/doctor/dashboard");
  492 |     await expect(page.getByText("Completed", { exact: false }).first()).toBeVisible();
  493 |   });
  494 | });
  495 | 
```