# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-doctor.spec.ts >> Doctor workspace — stateful clinical journey >> JOURNEY — reception check-in → queue → start → consent → complete
- Location: e2e\doctor\task02-doctor.spec.ts:420:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('Consultation Completed')
Expected: visible
Timeout: 12000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByText('Consultation Completed') with timeout 12000ms
  - waiting for getByText('Consultation Completed')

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
  - paragraph: E2E Patient C
  - paragraph: 35 years · male · Synthetic report-review visit
  - paragraph: Synthetic report-review visit
  - text: in progress
  - link "Patient record":
    - /url: /doctor/patients/e2e00000-0000-4000-8000-0000000000c3
  - link "Medical records":
    - /url: /doctor/patients/e2e00000-0000-4000-8000-0000000000c3?tab=records&section=documents
  - link "Medical AI":
    - /url: /doctor/medical-ai?patient=e2e00000-0000-4000-8000-0000000000c3
  - text: Opening these leaves this consultation saved exactly as it is.
  - navigation "Consultation phases":
    - list:
      - listitem:
        - button "Consultation & Recording"
      - listitem:
        - button "Transcript Review"
      - listitem:
        - button "Reports & Medical Records"
      - listitem:
        - button "Finish Consultation" [disabled]
  - tablist "Steps in this phase":
    - text: Finish Consultation
    - tab "Follow-up" [disabled]
    - tab "Finish & Summary" [selected]
  - heading "Consultation ended — review pending" [level=1]
  - paragraph: Some required clinical work is still open. Nothing pending has been marked as done.
  - list:
    - listitem: Transcript Approved
    - listitem: Reports 1/1 approved
    - listitem: Medical Record No proposals
    - listitem: Follow-up No recommendation
    - listitem: Patient summary Optional Published to patient
  - paragraph: Still open before the visit is fully documented
  - list:
    - listitem:
      - text: "Medical Record: No proposals"
      - button "Open stage"
    - listitem:
      - text: "Follow-up: No recommendation"
      - button "Open stage"
  - paragraph: You can still complete the visit; open work stays visible in the consultation workspace for follow-up.
  - button "View Consultation Summary"
  - button "Complete Consultation"
  - paragraph: E2E Patient C · Consultation e2e00000 · Synthetic report-review visit
  - paragraph: Publishing the patient summary is optional and can be done before or after completing the visit — it never happens automatically.
- alert
```

# Test source

```ts
  396 |     await trigger.click();
  397 |     await expect(page.getByRole("dialog")).toBeVisible();
  398 |     await page.keyboard.press("Escape");
  399 |     await expect(page.getByRole("dialog")).toHaveCount(0);
  400 |   });
  401 | 
  402 |   test("SEC — Doctor B cannot open Doctor A's patient or see their queue", async ({ browser }) => {
  403 |     const { context, page } = await signInAs(browser, DOCTOR_B_EMAIL, /\/doctor\/dashboard/);
  404 |     try {
  405 |       await page.goto(`/doctor/patients/${PATIENT_A}`);
  406 |       await expect(page.getByText("This record could not be opened")).toBeVisible();
  407 |       await expect(page.getByRole("heading", { name: "E2E Patient" })).toHaveCount(0);
  408 | 
  409 |       // Doctor B's queue shows their own waiting patient only.
  410 |       await page.goto("/doctor/waiting-queue");
  411 |       await expect(page.getByText("E2E Patient C").filter({ visible: true }).first()).toBeVisible();
  412 |       await expect(page.getByText("Synthetic blood-pressure review")).toHaveCount(0);
  413 |     } finally {
  414 |       await context.close();
  415 |     }
  416 |   });
  417 | });
  418 | 
  419 | test.describe("Doctor workspace — stateful clinical journey", () => {
  420 |   test("JOURNEY — reception check-in → queue → start → consent → complete", async ({ browser, page }) => {
  421 |     // 1. Receptionist checks the confirmed patient in through the real endpoint.
  422 |     const { context: staffContext, csrfToken } = await apiContext(STAFF_EMAIL);
  423 |     const checkIn = await staffContext.post(`/api/staff/appointments/${APPT_CONFIRM}/check-in`, {
  424 |       headers: { "x-csrf-token": csrfToken },
  425 |       data: { version: 1 },
  426 |     });
  427 |     // Already checked in on a repeat run is fine (409) — the queue assertion below is what matters.
  428 |     expect([200, 409]).toContain(checkIn.status());
  429 |     await staffContext.dispose();
  430 | 
  431 |     // 2. Doctor A sees the checked-in patient in the waiting queue.
  432 |     await page.goto("/doctor/waiting-queue");
  433 |     await expect(page.getByText("Synthetic check-in journey visit").filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  434 |     const row = page.locator("tr", { hasText: "Synthetic check-in journey visit" }).first();
  435 |     await expect(row.getByText("Waiting").first()).toBeVisible();
  436 |     await expect(row.getByRole("button", { name: /^Start$/ })).toBeVisible();
  437 | 
  438 |     // 3. Start the consultation from the queue; it opens the consultation runner.
  439 |     await row.getByRole("button", { name: /^Start$/ }).click();
  440 |     await page.waitForURL(new RegExp(`/doctor/consultation/${APPT_CONFIRM}`), { timeout: 30_000 });
  441 |     await expect(page.getByText("E2E Patient").first()).toBeVisible();
  442 | 
  443 |     // 4. Consent: nothing is pre-selected and recording consent gates the primary action.
  444 |     const recordButton = page.getByRole("button", { name: /Record Consent/ });
  445 |     if (await recordButton.count()) {
  446 |       await expect(recordButton).toBeDisabled();
  447 |       await page.getByText("I consent to audio recording of this consultation.").click();
  448 |       await expect(recordButton).toBeEnabled();
  449 |       await recordButton.click();
  450 |       // Consent is saved and the runner advances to the recording step.
  451 |       await expect(page.getByText("Consultation Recording").first()).toBeVisible({ timeout: 15_000 });
  452 |       await expect(page.getByText("Recording metadata is stored").or(page.getByRole("button", { name: "Start Recording" })).first()).toBeVisible();
  453 |     }
  454 | 
  455 |     // 5. Starting twice does not create a second consultation.
  456 |     const { context: doctorApi } = await apiFromPage(page);
  457 |     const list = await doctorApi.get(`/api/doctor/consultations?appointment_id=${APPT_CONFIRM}`);
  458 |     const listBody = await list.json();
  459 |     expect(listBody.consultations.length).toBe(1);
  460 |     await doctorApi.dispose();
  461 | 
  462 |     // 6. Leave the consultation for the review fixture: approve + publish its summary.
  463 |     await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=reports`);
  464 |     const summaryCard = page.locator("article", { hasText: "Patient Visit Summary" }).first();
  465 |     await expect(summaryCard).toBeVisible();
  466 |     const reviewButton = summaryCard.getByRole("button", { name: /^(Review|View)$/ });
  467 |     await reviewButton.click();
  468 | 
  469 |     const reviewDialog = page.getByRole("dialog");
  470 |     const approve = reviewDialog.getByRole("button", { name: /Approve Report/ });
  471 |     if (await approve.count()) {
  472 |       await approve.click();
  473 |       await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });
  474 |     } else {
  475 |       await page.keyboard.press("Escape");
  476 |     }
  477 | 
  478 |     // Re-open to publish (the dialog closes after a successful action).
  479 |     await summaryCard.getByRole("button", { name: /^(Review|View)$/ }).click();
  480 |     const publish = page.getByRole("dialog").getByRole("button", { name: /Publish to Patient/ });
  481 |     if (await publish.count()) {
  482 |       await publish.click();
  483 |       await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });
  484 |     } else {
  485 |       await page.keyboard.press("Escape");
  486 |     }
  487 |     await expect(summaryCard.getByText("Published to patient").first()).toBeVisible();
  488 | 
  489 |     // 7. Finish: completion summary and confirmation.
  490 |     await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=completed`);
  491 |     const completeButton = page.getByRole("button", { name: /^Complete Consultation$/ });
  492 |     if (await completeButton.count()) {
  493 |       await completeButton.click();
  494 |       await expect(page.getByText("Consultation Completed")).toBeVisible({ timeout: 20_000 });
  495 |     } else {
> 496 |       await expect(page.getByText("Consultation Completed")).toBeVisible();
      |                                                              ^ Error: expect(locator).toBeVisible() failed
  497 |     }
  498 |     await expect(page.getByText("Visit completed — choose where to go next")).toBeVisible();
  499 |     await expect(page.getByRole("link", { name: "Waiting Queue" }).first()).toBeVisible();
  500 |     await expect(page.getByRole("link", { name: "Dashboard" }).first()).toBeVisible();
  501 |     await page.screenshot({ path: `${SHOTS}/consultation-completed.png`, fullPage: true });
  502 | 
  503 |     // 8. The appointment is completed on the server and the dashboard reflects it.
  504 |     await page.goto("/doctor/appointments?tab=completed");
  505 |     await expect(page.getByText("Synthetic report-review visit").first()).toBeVisible();
  506 |     await page.goto("/doctor/dashboard");
  507 |     await expect(page.getByText("Completed", { exact: false }).first()).toBeVisible();
  508 |   });
  509 | });
  510 | 
```