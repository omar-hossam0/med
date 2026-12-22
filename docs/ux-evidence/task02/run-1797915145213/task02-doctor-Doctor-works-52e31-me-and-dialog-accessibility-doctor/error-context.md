# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-doctor.spec.ts >> Doctor workspace — read-only checks >> UX — responsive sweep, dark theme and dialog accessibility
- Location: e2e\doctor\task02-doctor.spec.ts:346:3

# Error details

```
Error: /doctor/consultation/e2e00000-0000-4000-8000-000000000203 overflows by 20px at 390px

expect(received).toBeLessThanOrEqual(expected)

Expected: <= 1
Received:    20
```

# Page snapshot

```yaml
- generic [active] [ref=f7e1]:
  - generic [ref=f7e3]:
    - generic [aria-hidden]:
      - generic:
        - generic:
          - button
          - generic:
            - link:
              - /url: /doctor/dashboard
          - navigation:
            - generic:
              - paragraph: Workspace
              - list:
                - listitem:
                  - link:
                    - /url: /doctor/dashboard
                    - generic: Overview
                - listitem:
                  - link:
                    - /url: /doctor/appointments
                    - generic: Appointments
                - listitem:
                  - link:
                    - /url: /doctor/waiting-queue
                    - generic: Waiting Queue
            - generic:
              - paragraph: Clinical
              - list:
                - listitem:
                  - link:
                    - /url: /doctor/patients
                    - generic: My Patients
                - listitem:
                  - link:
                    - /url: /doctor/consultation
                    - generic: Consultations
                - listitem:
                  - link:
                    - /url: /doctor/medical-ai
                    - generic: Medical AI
            - generic:
              - paragraph: Management
              - list:
                - listitem:
                  - link:
                    - /url: /doctor/availability
                    - generic: My Availability
    - generic [ref=f7e4]:
      - banner [ref=f7e5]:
        - button "Open menu" [ref=f7e6] [cursor=pointer]
        - combobox "Find one of your patients by name or patient ID" [ref=f7e9]
        - generic [ref=f7e10]:
          - button "Switch to Dark Mode" [ref=f7e11] [cursor=pointer]
          - button "Notifications" [ref=f7e16] [cursor=pointer]
          - button "Dr. E2E Doctor — account menu" [ref=f7e20] [cursor=pointer]:
            - generic [aria-hidden] [ref=f7e21]: ED
            - generic [ref=f7e22]:
              - generic [ref=f7e23]: Dr. E2E Doctor
              - generic [ref=f7e24]: Cardiology
      - main [ref=f7e25]:
        - generic [ref=f7e27]:
          - generic [ref=f7e28]:
            - link "Consultation Workspace" [ref=f7e29] [cursor=pointer]:
              - /url: /doctor/consultation
            - paragraph [ref=f7e32]: Every action here is saved to this consultation on the server.
          - generic [ref=f7e33]:
            - generic [ref=f7e34]:
              - generic [aria-hidden] [ref=f7e35]: EN
              - generic [ref=f7e36]:
                - paragraph [ref=f7e37]: E2E New Patient
                - paragraph [ref=f7e38]: 36 years · female · Synthetic new-patient consultation
              - generic [ref=f7e39]: in progress
            - generic [ref=f7e42]:
              - link "Patient record" [ref=f7e43] [cursor=pointer]:
                - /url: /doctor/patients/bb605ff9-8b5a-4379-af46-01532f0a7c39
              - link "Medical records" [ref=f7e44] [cursor=pointer]:
                - /url: /doctor/patients/bb605ff9-8b5a-4379-af46-01532f0a7c39?tab=records&section=documents
              - link "Medical AI" [ref=f7e45] [cursor=pointer]:
                - /url: /doctor/medical-ai?patient=bb605ff9-8b5a-4379-af46-01532f0a7c39
              - generic [ref=f7e46]: Opening these leaves this consultation saved exactly as it is.
          - generic [ref=f7e47]:
            - navigation "Consultation phases" [ref=f7e48]:
              - list [ref=f7e49]:
                - listitem [ref=f7e50]:
                  - button "Recording" [ref=f7e51] [cursor=pointer]
                - listitem [ref=f7e54]:
                  - button "Transcript" [ref=f7e56] [cursor=pointer]:
                    - generic [aria-hidden] [ref=f7e57]: "2"
                - listitem [ref=f7e59]:
                  - button "Reports" [disabled] [ref=f7e61]
                - listitem [ref=f7e66]:
                  - button "Finish" [disabled] [ref=f7e68]
            - tablist "Steps in this phase" [ref=f7e73]:
              - generic [ref=f7e74]: Consultation & Recording
              - tab "Consent" [ref=f7e75] [cursor=pointer]
              - tab "Recording" [selected] [ref=f7e76] [cursor=pointer]
          - generic [ref=f7e77]:
            - generic [ref=f7e78]:
              - generic [ref=f7e81]:
                - generic [ref=f7e82]:
                  - heading "Consultation Recording" [level=2] [ref=f7e83]
                  - generic [ref=f7e84]: Ready
                - paragraph [ref=f7e85]: Audio is captured in this browser tab. Saving stores the recording metadata on the consultation; the captured audio stays in this tab.
              - generic [ref=f7e86]:
                - generic [ref=f7e87]:
                  - generic [ref=f7e88]:
                    - generic [ref=f7e89]: Ready to record
                    - generic [ref=f7e91]: Microphone not opened
                  - img "Microphone level idle" [ref=f7e92]
                  - paragraph [ref=f7e165]: 00:00:00
                - button "Start Recording" [ref=f7e167] [cursor=pointer]
                - generic [ref=f7e171]:
                  - paragraph [ref=f7e172]:
                    - generic [ref=f7e175]: Audio never leaves this tab. Saving registers provider, MIME type, size and duration so the consultation records that a recording exists; an unsaved recording is discarded on reload.
                  - paragraph [ref=f7e176]:
                    - generic [ref=f7e179]: Speech-to-text is not enabled in this deployment, so the transcript is written or pasted by you in the next phase.
              - generic [ref=f7e180]:
                - button "Back to consent" [ref=f7e181] [cursor=pointer]
                - button "Continue to Transcript" [ref=f7e184] [cursor=pointer]
            - generic [ref=f7e187]:
              - generic [ref=f7e188]:
                - heading "Patient Snapshot" [level=3] [ref=f7e189]
                - button "View profile" [ref=f7e190] [cursor=pointer]
              - list [ref=f7e191]:
                - listitem [ref=f7e192]:
                  - generic [ref=f7e196]:
                    - generic [ref=f7e197]: Patient
                    - generic [ref=f7e198]: E2E New Patient · 36y · female
                - listitem [ref=f7e199]:
                  - generic [ref=f7e203]:
                    - generic [ref=f7e204]: Active allergies
                    - generic [ref=f7e205]: None recorded
                - listitem [ref=f7e206]:
                  - generic [ref=f7e210]:
                    - generic [ref=f7e211]: Visit reason
                    - generic [ref=f7e212]: Synthetic new-patient consultation
                - listitem [ref=f7e213]:
                  - generic [ref=f7e218]:
                    - generic [ref=f7e219]: Transcript
                    - generic [ref=f7e220]: Not created
              - paragraph [ref=f7e222]: Read-only snapshot from the consultation record. Opening the full profile does not change this consultation.
  - alert [ref=f7e223]
```

# Test source

```ts
  266 | 
  267 |     // Returning to the chart keeps the patient context.
  268 |     await page.getByRole("link", { name: "Back to patient record" }).click();
  269 |     await page.waitForURL(new RegExp(`/doctor/patients/${PATIENT_A}`));
  270 | 
  271 |     // An unauthorized patient id in the URL is rejected explicitly.
  272 |     await page.goto("/doctor/medical-ai?patient=00000000-0000-4000-8000-000000000000");
  273 |     await expect(page.getByText(/not one of your authorized patients/i)).toBeVisible();
  274 |     await page.screenshot({ path: `${SHOTS}/medical-ai-invalid-patient.png`, fullPage: true });
  275 |   });
  276 | 
  277 |   test("CON — four-phase consultation, persisted step, recording honesty and transcript history", async ({ page }) => {
  278 |     await page.goto(`/doctor/consultation/${APPT_ACTIVE}`);
  279 |     await expect(page.getByText("E2E New Patient").first()).toBeVisible();
  280 | 
  281 |     // Four user-facing phases, phase 1 active with its sub-steps.
  282 |     const phases = page.getByRole("navigation", { name: "Consultation phases" });
  283 |     await expect(phases.getByText("Consultation & Recording")).toBeVisible();
  284 |     await expect(phases.getByText("Transcript Review")).toBeVisible();
  285 |     await expect(phases.getByText("Reports & Medical Records")).toBeVisible();
  286 |     await expect(phases.getByText("Finish Consultation")).toBeVisible();
  287 |     await expect(page.getByRole("tab", { name: "Consent" })).toBeVisible();
  288 |     await expect(page.getByRole("tab", { name: "Recording" })).toHaveAttribute("aria-selected", "true");
  289 | 
  290 |     // The false "demo session" copy is gone; the header links back into context.
  291 |     await expect(page.getByText(/Demo session — consent, transcript and reports stay in this browser tab/)).toHaveCount(0);
  292 |     const main = page.getByRole("main");
  293 |     await expect(main.getByRole("link", { name: "Patient record" })).toBeVisible();
  294 |     await expect(main.getByRole("link", { name: "Medical AI" })).toBeVisible();
  295 | 
  296 |     // Honest transcription state (disabled in this deployment) and no fake spinner.
  297 |     await expect(page.getByText(/Speech-to-text is not enabled in this deployment/)).toBeVisible();
  298 |     await expect(page.getByText(/Transcribing audio…/)).toHaveCount(0);
  299 | 
  300 |     // Refresh restores the same step from the server snapshot.
  301 |     await page.reload();
  302 |     await expect(page.getByText("Consultation Recording")).toBeVisible();
  303 |     await expect(page.getByRole("tab", { name: "Recording" })).toHaveAttribute("aria-selected", "true");
  304 | 
  305 |     // Transcript phase: approved version + version history.
  306 |     await page.getByRole("tab", { name: "Transcript" }).click();
  307 |     await expect(page.getByText("Consultation Transcript")).toBeVisible();
  308 |     await expect(page.getByText(/Approved · v1/).first()).toBeVisible();
  309 |     await expect(page.getByText("Version history")).toBeVisible();
  310 |     await expect(page.getByText("v1").first()).toBeVisible();
  311 |     await page.screenshot({ path: `${SHOTS}/consultation-transcript.png`, fullPage: true });
  312 |   });
  313 | 
  314 |   test("REP — report review on the report-stage consultation", async ({ page }) => {
  315 |     await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=reports`);
  316 |     await expect(page.getByText("E2E Patient C").first()).toBeVisible();
  317 |     await expect(page.getByText("Patient Visit Summary").first()).toBeVisible();
  318 |     // Report 3 stays unavailable by product decision.
  319 |     await expect(page.getByText(/Not available yet/).first()).toBeVisible();
  320 |     await page.screenshot({ path: `${SHOTS}/consultation-reports.png`, fullPage: true });
  321 |   });
  322 | 
  323 |   test("AVL — weekly schedule, validation and unsaved-change guard", async ({ page }) => {
  324 |     await page.goto("/doctor/availability");
  325 |     await expect(page.getByRole("heading", { name: "Availability" })).toBeVisible();
  326 |     await expect(page.getByText("Weekly schedule")).toBeVisible();
  327 |     await expect(page.getByText(/active window/).first()).toBeVisible();
  328 | 
  329 |     await page.getByRole("button", { name: "Add window" }).click();
  330 |     const dialog = page.getByRole("dialog");
  331 |     await expect(dialog).toBeVisible();
  332 |     await dialog.locator("#av-start").fill("15:00");
  333 |     await dialog.locator("#av-end").fill("14:00");
  334 |     // Choose a location through the custom select if it is open.
  335 |     const locationTrigger = dialog.getByRole("combobox").or(dialog.getByRole("button", { name: /Choose a location/i })).first();
  336 |     if (await locationTrigger.count()) {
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
> 366 |         expect(overflow, `${url} overflows by ${overflow}px at ${width}px`).toBeLessThanOrEqual(1);
      |                                                                             ^ Error: /doctor/consultation/e2e00000-0000-4000-8000-000000000203 overflows by 20px at 390px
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
  437 |       await expect(page.getByRole("button", { name: /Continue to Recording/ })).toBeVisible();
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
```