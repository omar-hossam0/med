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

Locator: getByText('Synthetic report-review visit').first()
Expected: visible
Timeout: 12000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByText('Synthetic report-review visit').first() with timeout 12000ms
  - waiting for getByText('Synthetic report-review visit').first()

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
  - button "AI Scheduling Reviews No recommendations awaiting review"
  - heading "Appointments" [level=1]
  - paragraph: Your clinic schedule, patient context and the clinical action for each visit.
  - text: Tue, Dec 22, 2026
  - button "Previous day":
    - img
  - button "Next day":
    - img
  - button "Today"
  - heading "December 2026" [level=2]
  - button "Previous month":
    - img
  - button "Next month":
    - img
  - text: Sun Mon Tue Wed Thu Fri Sat
  - button "2026-12-01": "1"
  - button "2026-12-02": "2"
  - button "2026-12-03": "3"
  - button "2026-12-04": "4"
  - button "2026-12-05": "5"
  - button "2026-12-06": "6"
  - button "2026-12-07": "7"
  - button "2026-12-08": "8"
  - button "2026-12-09": "9"
  - button "2026-12-10": "10"
  - button "2026-12-11": "11"
  - button "2026-12-12": "12"
  - button "2026-12-13": "13"
  - button "2026-12-14": "14"
  - button "2026-12-15": "15"
  - button "2026-12-16": "16"
  - button "2026-12-17": "17"
  - button "2026-12-18": "18"
  - button "2026-12-19": "19"
  - button "2026-12-20": "20"
  - button "2026-12-21": "21"
  - button "2026-12-22" [pressed]: "22"
  - button "2026-12-23": "23"
  - button "2026-12-24": "24"
  - button "2026-12-25": "25"
  - button "2026-12-26": "26"
  - button "2026-12-27": "27"
  - button "2026-12-28": "28"
  - button "2026-12-29": "29"
  - button "2026-12-30": "30"
  - button "2026-12-31": "31"
  - textbox "Search appointments":
    - /placeholder: Search for patients, MRN, or appointment notes...
  - button "Filters"
  - button "Today (12)"
  - button "Upcoming (9)"
  - button "In Progress (0)"
  - button "Completed (4)" [pressed]
  - button "Cancelled (10)"
  - button "Follow-ups (0)"
  - checkbox "Select all appointments"
  - text: Time Patient Visit Type Status Actions
  - list:
    - listitem:
      - checkbox "Select E2E Patient"
      - text: 11:00 AM Dec 8, 2026
      - 'button "E2E Patient ID: PT-AA3A10"'
      - text: Consultation Completed
      - button "View"
      - button "More actions":
        - img
    - listitem:
      - checkbox "Select E2E Patient"
      - text: 11:00 AM Dec 15, 2026
      - 'button "E2E Patient ID: PT-AA3A10"'
      - text: Follow-up Completed
      - button "View"
      - button "More actions":
        - img
    - listitem:
      - checkbox "Select E2E Patient"
      - text: 6:03 AM Dec 22, 2026
      - 'button "E2E Patient ID: PT-AA3A10"'
      - text: Follow-up Completed
      - button "View"
      - button "More actions":
        - img
    - listitem:
      - checkbox "Select E2E Patient C"
      - text: 6:18 AM Dec 22, 2026
      - 'button "E2E Patient C ID: PT-E2E000"'
      - text: Review Completed
      - button "View"
      - button "More actions":
        - img
  - paragraph: Appointments are read from the database. Starting or completing a consultation saves the new status to the server. Check-in, rescheduling and cancellation are handled by the reception desk.
- alert
```

# Test source

```ts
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
  491 |     await expect(
  492 |       page.getByRole("heading", { name: /Consultation Completed|Ready to complete the consultation|Consultation ended/ }),
  493 |     ).toBeVisible({ timeout: 25_000 });
  494 |     const completeButton = page.getByRole("button", { name: "Complete Consultation" });
  495 |     if (await completeButton.count()) {
  496 |       await completeButton.click();
  497 |       await expect(page.getByRole("heading", { name: "Consultation Completed" })).toBeVisible({ timeout: 25_000 });
  498 |     } else {
  499 |       await expect(page.getByRole("heading", { name: "Consultation Completed" })).toBeVisible();
  500 |     }
  501 |     await expect(page.getByText("Visit completed — choose where to go next")).toBeVisible();
  502 |     await expect(page.getByRole("link", { name: "Waiting Queue" }).first()).toBeVisible();
  503 |     await expect(page.getByRole("link", { name: "Dashboard" }).first()).toBeVisible();
  504 |     await page.screenshot({ path: `${SHOTS}/consultation-completed.png`, fullPage: true });
  505 | 
  506 |     // 8. The appointment is completed on the server and the dashboard reflects it.
  507 |     await page.goto("/doctor/appointments?tab=completed");
> 508 |     await expect(page.getByText("Synthetic report-review visit").first()).toBeVisible();
      |                                                                           ^ Error: expect(locator).toBeVisible() failed
  509 |     await page.goto("/doctor/dashboard");
  510 |     await expect(page.getByText("Completed", { exact: false }).first()).toBeVisible();
  511 |   });
  512 | });
  513 | 
```