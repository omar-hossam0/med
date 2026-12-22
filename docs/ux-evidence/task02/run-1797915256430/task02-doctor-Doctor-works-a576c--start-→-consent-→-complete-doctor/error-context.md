# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-doctor.spec.ts >> Doctor workspace — stateful clinical journey >> JOURNEY — reception check-in → queue → start → consent → complete
- Location: e2e\doctor\task02-doctor.spec.ts:416:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('E2E Patient').first()
Expected: visible
Timeout: 12000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByText('E2E Patient').first() with timeout 12000ms
  - waiting for getByText('E2E Patient').first()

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
  - paragraph: Preparing this consultation…
- alert: Medora — Smarter Healthcare for Healthier Lives
```

# Test source

```ts
  337 | 
  338 |     await page.getByRole("button", { name: "Add window" }).click();
  339 |     const dialog = page.getByRole("dialog");
  340 |     await expect(dialog).toBeVisible();
  341 |     await dialog.locator("#av-start").fill("15:00");
  342 |     await dialog.locator("#av-end").fill("14:00");
  343 |     // Choose a location through the custom select if it is open.
  344 |     const locationTrigger = dialog.getByRole("combobox").or(dialog.getByRole("button", { name: /Choose a location/i })).first();
  345 |     if (await locationTrigger.count()) {
  346 |       await locationTrigger.click().catch(() => {});
  347 |       await page.getByRole("option").first().click().catch(() => {});
  348 |     }
  349 |     await dialog.getByRole("button", { name: "Add window" }).click();
  350 |     await expect(dialog.getByRole("alert").first()).toBeVisible();
  351 |     await expect(dialog.getByText("Unsaved changes")).toBeVisible();
  352 |     await dialog.getByRole("button", { name: "Cancel" }).click();
  353 |   });
  354 | 
  355 |   test("UX — responsive sweep, dark theme and dialog accessibility", async ({ page }) => {
  356 |     const pages = [
  357 |       "/doctor/dashboard",
  358 |       "/doctor/appointments",
  359 |       "/doctor/waiting-queue",
  360 |       "/doctor/patients",
  361 |       `/doctor/patients/${PATIENT_A}`,
  362 |       `/doctor/medical-ai?patient=${PATIENT_A}`,
  363 |       "/doctor/consultation",
  364 |       `/doctor/consultation/${APPT_ACTIVE}`,
  365 |       "/doctor/availability",
  366 |     ];
  367 | 
  368 |     for (const width of [390, 768, 1024, 1280, 1440]) {
  369 |       await page.setViewportSize({ width, height: 900 });
  370 |       for (const url of pages) {
  371 |         await page.goto(url, { waitUntil: "domcontentloaded" });
  372 |         await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
  373 |         await page.waitForTimeout(250);
  374 |         const overflow = await noHorizontalOverflow(page);
  375 |         expect(overflow, `${url} overflows by ${overflow}px at ${width}px`).toBeLessThanOrEqual(1);
  376 |       }
  377 |     }
  378 | 
  379 |     // Dark theme renders with no overflow.
  380 |     await page.setViewportSize({ width: 1280, height: 800 });
  381 |     await page.evaluate(() => localStorage.setItem("medora-theme", "dark"));
  382 |     await page.goto("/doctor/dashboard");
  383 |     await page.reload();
  384 |     await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  385 |     expect(await noHorizontalOverflow(page)).toBeLessThanOrEqual(1);
  386 |     await page.screenshot({ path: `${SHOTS}/dashboard-dark-verify.png`, fullPage: true });
  387 | 
  388 |     // Dialogs close with Escape and restore focus.
  389 |     await page.evaluate(() => localStorage.setItem("medora-theme", "light"));
  390 |     await page.goto("/doctor/patients");
  391 |     const trigger = page.getByRole("button", { name: "View", exact: true }).filter({ visible: true }).first();
  392 |     await trigger.click();
  393 |     await expect(page.getByRole("dialog")).toBeVisible();
  394 |     await page.keyboard.press("Escape");
  395 |     await expect(page.getByRole("dialog")).toHaveCount(0);
  396 |   });
  397 | 
  398 |   test("SEC — Doctor B cannot open Doctor A's patient or see their queue", async ({ browser }) => {
  399 |     const { context, page } = await signInAs(browser, DOCTOR_B_EMAIL, /\/doctor\/dashboard/);
  400 |     try {
  401 |       await page.goto(`/doctor/patients/${PATIENT_A}`);
  402 |       await expect(page.getByText("This record could not be opened")).toBeVisible();
  403 |       await expect(page.getByRole("heading", { name: "E2E Patient" })).toHaveCount(0);
  404 | 
  405 |       // Doctor B's queue shows their own waiting patient only.
  406 |       await page.goto("/doctor/waiting-queue");
  407 |       await expect(page.getByText("E2E Patient C").filter({ visible: true }).first()).toBeVisible();
  408 |       await expect(page.getByText("Synthetic blood-pressure review")).toHaveCount(0);
  409 |     } finally {
  410 |       await context.close();
  411 |     }
  412 |   });
  413 | });
  414 | 
  415 | test.describe("Doctor workspace — stateful clinical journey", () => {
  416 |   test("JOURNEY — reception check-in → queue → start → consent → complete", async ({ browser, page }) => {
  417 |     // 1. Receptionist checks the confirmed patient in through the real endpoint.
  418 |     const { context: staffContext, csrfToken } = await apiContext(STAFF_EMAIL);
  419 |     const checkIn = await staffContext.post(`/api/staff/appointments/${APPT_CONFIRM}/check-in`, {
  420 |       headers: { "x-csrf-token": csrfToken },
  421 |       data: { version: 1 },
  422 |     });
  423 |     // Already checked in on a repeat run is fine (409) — the queue assertion below is what matters.
  424 |     expect([200, 409]).toContain(checkIn.status());
  425 |     await staffContext.dispose();
  426 | 
  427 |     // 2. Doctor A sees the checked-in patient in the waiting queue.
  428 |     await page.goto("/doctor/waiting-queue");
  429 |     await expect(page.getByText("Synthetic check-in journey visit").filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  430 |     const row = page.locator("tr", { hasText: "Synthetic check-in journey visit" }).first();
  431 |     await expect(row.getByText("Waiting").first()).toBeVisible();
  432 |     await expect(row.getByRole("button", { name: /^Start$/ })).toBeVisible();
  433 | 
  434 |     // 3. Start the consultation from the queue; it opens the consultation runner.
  435 |     await row.getByRole("button", { name: /^Start$/ }).click();
  436 |     await page.waitForURL(new RegExp(`/doctor/consultation/${APPT_CONFIRM}`), { timeout: 30_000 });
> 437 |     await expect(page.getByText("E2E Patient").first()).toBeVisible();
      |                                                         ^ Error: expect(locator).toBeVisible() failed
  438 | 
  439 |     // 4. Consent: nothing is pre-selected and recording consent gates the primary action.
  440 |     const recordButton = page.getByRole("button", { name: /Record Consent/ });
  441 |     if (await recordButton.count()) {
  442 |       await expect(recordButton).toBeDisabled();
  443 |       await page.getByText("I consent to audio recording of this consultation.").click();
  444 |       await expect(recordButton).toBeEnabled();
  445 |       await recordButton.click();
  446 |       // Consent is saved and the runner advances to the recording step.
  447 |       await expect(page.getByText("Consultation Recording").first()).toBeVisible({ timeout: 15_000 });
  448 |       await expect(page.getByText("Recording metadata is stored").or(page.getByRole("button", { name: "Start Recording" })).first()).toBeVisible();
  449 |     }
  450 | 
  451 |     // 5. Starting twice does not create a second consultation.
  452 |     const { context: doctorApi } = await apiFromPage(page);
  453 |     const list = await doctorApi.get(`/api/doctor/consultations?appointment_id=${APPT_CONFIRM}`);
  454 |     const listBody = await list.json();
  455 |     expect(listBody.consultations.length).toBe(1);
  456 |     await doctorApi.dispose();
  457 | 
  458 |     // 6. Leave the consultation for the review fixture: approve + publish its summary.
  459 |     await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=reports`);
  460 |     const summaryCard = page.locator("article", { hasText: "Patient Visit Summary" }).first();
  461 |     await expect(summaryCard).toBeVisible();
  462 |     const reviewButton = summaryCard.getByRole("button", { name: /^(Review|View)$/ });
  463 |     await reviewButton.click();
  464 | 
  465 |     const reviewDialog = page.getByRole("dialog");
  466 |     const approve = reviewDialog.getByRole("button", { name: /Approve Report/ });
  467 |     if (await approve.count()) {
  468 |       await approve.click();
  469 |       await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });
  470 |     } else {
  471 |       await page.keyboard.press("Escape");
  472 |     }
  473 | 
  474 |     // Re-open to publish (the dialog closes after a successful action).
  475 |     await summaryCard.getByRole("button", { name: /^(Review|View)$/ }).click();
  476 |     const publish = page.getByRole("dialog").getByRole("button", { name: /Publish to Patient/ });
  477 |     if (await publish.count()) {
  478 |       await publish.click();
  479 |       await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });
  480 |     } else {
  481 |       await page.keyboard.press("Escape");
  482 |     }
  483 |     await expect(summaryCard.getByText("Published to patient").first()).toBeVisible();
  484 | 
  485 |     // 7. Finish: completion summary and confirmation.
  486 |     await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=completed`);
  487 |     const completeButton = page.getByRole("button", { name: /^Complete Consultation$/ });
  488 |     if (await completeButton.count()) {
  489 |       await completeButton.click();
  490 |       await expect(page.getByText("Consultation Completed")).toBeVisible({ timeout: 20_000 });
  491 |     } else {
  492 |       await expect(page.getByText("Consultation Completed")).toBeVisible();
  493 |     }
  494 |     await expect(page.getByText("Visit completed — choose where to go next")).toBeVisible();
  495 |     await expect(page.getByRole("link", { name: "Waiting Queue" }).first()).toBeVisible();
  496 |     await expect(page.getByRole("link", { name: "Dashboard" }).first()).toBeVisible();
  497 |     await page.screenshot({ path: `${SHOTS}/consultation-completed.png`, fullPage: true });
  498 | 
  499 |     // 8. The appointment is completed on the server and the dashboard reflects it.
  500 |     await page.goto("/doctor/appointments?tab=completed");
  501 |     await expect(page.getByText("Synthetic report-review visit").first()).toBeVisible();
  502 |     await page.goto("/doctor/dashboard");
  503 |     await expect(page.getByText("Completed", { exact: false }).first()).toBeVisible();
  504 |   });
  505 | });
  506 | 
```