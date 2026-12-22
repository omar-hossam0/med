# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-doctor.spec.ts >> Doctor workspace — read-only checks >> UX — responsive sweep, dark theme and dialog accessibility
- Location: e2e\doctor\task02-doctor.spec.ts:337:3

# Error details

```
Error: /doctor/consultation/e2e00000-0000-4000-8000-000000000203 overflows by 117px at 390px

expect(received).toBeLessThanOrEqual(expected)

Expected: <= 1
Received:    117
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
  257 |     await expect(page.getByText(/unavailable|not configured|could not be completed|did not respond/i).first()).toBeVisible();
  258 | 
  259 |     // Returning to the chart keeps the patient context.
  260 |     await page.getByRole("link", { name: "Back to patient record" }).click();
  261 |     await page.waitForURL(new RegExp(`/doctor/patients/${PATIENT_A}`));
  262 | 
  263 |     // An unauthorized patient id in the URL is rejected explicitly.
  264 |     await page.goto("/doctor/medical-ai?patient=00000000-0000-4000-8000-000000000000");
  265 |     await expect(page.getByText(/not one of your authorized patients/i)).toBeVisible();
  266 |     await page.screenshot({ path: `${SHOTS}/medical-ai-invalid-patient.png`, fullPage: true });
  267 |   });
  268 | 
  269 |   test("CON — four-phase consultation, persisted step, recording honesty and transcript history", async ({ page }) => {
  270 |     await page.goto(`/doctor/consultation/${APPT_ACTIVE}`);
  271 |     await expect(page.getByText("E2E New Patient").first()).toBeVisible();
  272 | 
  273 |     // Four user-facing phases, phase 1 active with its sub-steps.
  274 |     const phases = page.getByRole("navigation", { name: "Consultation phases" });
  275 |     await expect(phases.getByText("Consultation & Recording")).toBeVisible();
  276 |     await expect(phases.getByText("Transcript Review")).toBeVisible();
  277 |     await expect(phases.getByText("Reports & Medical Records")).toBeVisible();
  278 |     await expect(phases.getByText("Finish Consultation")).toBeVisible();
  279 |     await expect(page.getByRole("tab", { name: "Consent" })).toBeVisible();
  280 |     await expect(page.getByRole("tab", { name: "Recording" })).toHaveAttribute("aria-selected", "true");
  281 | 
  282 |     // The false "demo session" copy is gone; the header links back into context.
  283 |     await expect(page.getByText(/Demo session — consent, transcript and reports stay in this browser tab/)).toHaveCount(0);
  284 |     await expect(page.getByRole("link", { name: "Patient record" })).toBeVisible();
  285 |     await expect(page.getByRole("link", { name: "Medical AI" })).toBeVisible();
  286 | 
  287 |     // Honest transcription state (disabled in this deployment) and no fake spinner.
  288 |     await expect(page.getByText(/Speech-to-text is not enabled in this deployment/)).toBeVisible();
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
> 357 |         expect(overflow, `${url} overflows by ${overflow}px at ${width}px`).toBeLessThanOrEqual(1);
      |                                                                             ^ Error: /doctor/consultation/e2e00000-0000-4000-8000-000000000203 overflows by 117px at 390px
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
  389 |       await expect(page.getByText("E2E Patient C").first()).toBeVisible();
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
```