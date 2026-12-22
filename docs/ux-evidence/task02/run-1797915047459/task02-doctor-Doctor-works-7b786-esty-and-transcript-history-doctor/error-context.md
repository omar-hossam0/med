# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-doctor.spec.ts >> Doctor workspace — read-only checks >> CON — four-phase consultation, persisted step, recording honesty and transcript history
- Location: e2e\doctor\task02-doctor.spec.ts:277:3

# Error details

```
Test timeout of 60000ms exceeded.
```

```
Error: locator.click: Test timeout of 60000ms exceeded.
Call log:
  - waiting for getByRole('tab', { name: 'Transcript' })

```

# Page snapshot

```yaml
- generic [active] [ref=f1e1]:
  - generic [ref=f1e3]:
    - complementary [ref=f1e4]:
      - generic [ref=f1e5]:
        - link "Medora Doctor Portal" [ref=f1e7] [cursor=pointer]:
          - /url: /doctor/dashboard
          - img "Medora Healthcare" [ref=f1e9]
        - navigation "Doctor navigation" [ref=f1e10]:
          - generic [ref=f1e11]:
            - paragraph [ref=f1e12]: Workspace
            - list [ref=f1e13]:
              - listitem [ref=f1e14]:
                - link "Overview" [ref=f1e15] [cursor=pointer]:
                  - /url: /doctor/dashboard
              - listitem [ref=f1e22]:
                - link "Appointments" [ref=f1e23] [cursor=pointer]:
                  - /url: /doctor/appointments
              - listitem [ref=f1e27]:
                - link "Waiting Queue" [ref=f1e28] [cursor=pointer]:
                  - /url: /doctor/waiting-queue
          - generic [ref=f1e33]:
            - paragraph [ref=f1e34]: Clinical
            - list [ref=f1e35]:
              - listitem [ref=f1e36]:
                - link "My Patients" [ref=f1e37] [cursor=pointer]:
                  - /url: /doctor/patients
              - listitem [ref=f1e44]:
                - link "Consultations" [ref=f1e45] [cursor=pointer]:
                  - /url: /doctor/consultation
              - listitem [ref=f1e52]:
                - link "Medical AI" [ref=f1e53] [cursor=pointer]:
                  - /url: /doctor/medical-ai
          - generic [ref=f1e65]:
            - paragraph [ref=f1e66]: Management
            - list [ref=f1e67]:
              - listitem [ref=f1e68]:
                - link "My Availability" [ref=f1e69] [cursor=pointer]:
                  - /url: /doctor/availability
    - generic [ref=f1e74]:
      - banner [ref=f1e75]:
        - generic [ref=f1e76]:
          - combobox "Find one of your patients by name or patient ID" [ref=f1e77]
          - generic [aria-hidden]: ⌘ K
        - generic [ref=f1e78]:
          - button "Switch to Dark Mode" [ref=f1e79] [cursor=pointer]
          - button "Notifications" [ref=f1e84] [cursor=pointer]
          - button "Dr. E2E Doctor — account menu" [ref=f1e88] [cursor=pointer]:
            - generic [aria-hidden] [ref=f1e89]: ED
            - generic [ref=f1e90]:
              - generic [ref=f1e91]: Dr. E2E Doctor
              - generic [ref=f1e92]: Cardiology
      - main [ref=f1e95]:
        - generic [ref=f1e97]:
          - generic [ref=f1e98]:
            - link "Consultation Workspace" [ref=f1e99] [cursor=pointer]:
              - /url: /doctor/consultation
            - paragraph [ref=f1e102]: Every action here is saved to this consultation on the server.
          - generic [ref=f1e103]:
            - generic [ref=f1e104]:
              - generic [aria-hidden] [ref=f1e105]: EN
              - generic [ref=f1e106]:
                - paragraph [ref=f1e107]: E2E New Patient
                - paragraph [ref=f1e108]: 36 years · female · Synthetic new-patient consultation
              - generic [ref=f1e109]:
                - paragraph [ref=f1e111]: Synthetic new-patient consultation
                - generic [ref=f1e112]: in progress
            - generic [ref=f1e114]:
              - link "Patient record" [ref=f1e115] [cursor=pointer]:
                - /url: /doctor/patients/bb605ff9-8b5a-4379-af46-01532f0a7c39
              - link "Medical records" [ref=f1e116] [cursor=pointer]:
                - /url: /doctor/patients/bb605ff9-8b5a-4379-af46-01532f0a7c39?tab=records&section=documents
              - link "Medical AI" [ref=f1e117] [cursor=pointer]:
                - /url: /doctor/medical-ai?patient=bb605ff9-8b5a-4379-af46-01532f0a7c39
              - generic [ref=f1e118]: Opening these leaves this consultation saved exactly as it is.
          - generic [ref=f1e119]:
            - navigation "Consultation phases" [ref=f1e120]:
              - list [ref=f1e121]:
                - listitem [ref=f1e122]:
                  - button "Consultation & Recording" [ref=f1e123] [cursor=pointer]
                - listitem [ref=f1e126]:
                  - button "Transcript Review" [ref=f1e128] [cursor=pointer]:
                    - generic [aria-hidden] [ref=f1e129]: "2"
                - listitem [ref=f1e131]:
                  - button "Reports & Medical Records" [disabled] [ref=f1e133]
                - listitem [ref=f1e138]:
                  - button "Finish Consultation" [disabled] [ref=f1e140]
            - tablist "Steps in this phase" [ref=f1e145]:
              - generic [ref=f1e146]: Consultation & Recording
              - tab "Consent" [ref=f1e147] [cursor=pointer]
              - tab "Recording" [selected] [ref=f1e148] [cursor=pointer]
          - generic [ref=f1e149]:
            - generic [ref=f1e150]:
              - generic [ref=f1e153]:
                - generic [ref=f1e154]:
                  - heading "Consultation Recording" [level=2] [ref=f1e155]
                  - generic [ref=f1e156]: Ready
                - paragraph [ref=f1e157]: Audio is captured in this browser tab. Saving stores the recording metadata on the consultation; the captured audio stays in this tab.
              - generic [ref=f1e158]:
                - generic [ref=f1e159]:
                  - generic [ref=f1e160]:
                    - generic [ref=f1e161]: Ready to record
                    - generic [ref=f1e163]: Microphone not opened
                  - img "Microphone level idle" [ref=f1e164]
                  - paragraph [ref=f1e237]: 00:00:00
                - button "Start Recording" [ref=f1e239] [cursor=pointer]
                - generic [ref=f1e243]:
                  - paragraph [ref=f1e244]:
                    - generic [ref=f1e247]: Audio never leaves this tab. Saving registers provider, MIME type, size and duration so the consultation records that a recording exists; an unsaved recording is discarded on reload.
                  - paragraph [ref=f1e248]:
                    - generic [ref=f1e251]: Speech-to-text is not enabled in this deployment, so the transcript is written or pasted by you in the next phase.
              - generic [ref=f1e252]:
                - button "Back to consent" [ref=f1e253] [cursor=pointer]
                - button "Continue to Transcript" [ref=f1e256] [cursor=pointer]
            - generic [ref=f1e259]:
              - generic [ref=f1e260]:
                - heading "Patient Snapshot" [level=3] [ref=f1e261]
                - button "View profile" [ref=f1e262] [cursor=pointer]
              - list [ref=f1e263]:
                - listitem [ref=f1e264]:
                  - generic [ref=f1e268]:
                    - generic [ref=f1e269]: Patient
                    - generic [ref=f1e270]: E2E New Patient · 36y · female
                - listitem [ref=f1e271]:
                  - generic [ref=f1e275]:
                    - generic [ref=f1e276]: Active allergies
                    - generic [ref=f1e277]: None recorded
                - listitem [ref=f1e278]:
                  - generic [ref=f1e282]:
                    - generic [ref=f1e283]: Visit reason
                    - generic [ref=f1e284]: Synthetic new-patient consultation
                - listitem [ref=f1e285]:
                  - generic [ref=f1e290]:
                    - generic [ref=f1e291]: Transcript
                    - generic [ref=f1e292]: Not created
              - paragraph [ref=f1e294]: Read-only snapshot from the consultation record. Opening the full profile does not change this consultation.
  - alert [ref=f1e295]
```

# Test source

```ts
  206 |     await expect(page.getByText(/Nothing here is read from or written to PostgreSQL/)).toHaveCount(0);
  207 | 
  208 |     // Medical history shows the real structured medication rows.
  209 |     await page.getByRole("tab", { name: "Medical History", exact: true }).click();
  210 |     await expect(page.getByText("Metformin").first()).toBeVisible();
  211 |     await expect(page.getByText("Atorvastatin").first()).toBeVisible();
  212 | 
  213 |     // Legacy `?tab=labs` deep link lands on Medical Records → Lab results.
  214 |     await page.goto(`/doctor/patients/${PATIENT_A}?tab=labs`);
  215 |     await expect(page.getByText("Available Results")).toBeVisible();
  216 |     await expect(page.getByText("Hemoglobin").first()).toBeVisible();
  217 |     await expect(page.getByText("White Blood Cells").first()).toBeVisible();
  218 |     await expect(page.getByText("High").first()).toBeVisible();
  219 | 
  220 |     // Uploaded documents empty state is explicit.
  221 |     await page.goto(`/doctor/patients/${PATIENT_A}?tab=documents`);
  222 |     await expect(page.getByText("Patient-uploaded documents")).toBeVisible();
  223 |     await expect(page.getByText("This patient has not uploaded any documents.")).toBeVisible();
  224 | 
  225 |     // Previous visits lists the real consultations for this patient.
  226 |     await page.getByRole("tab", { name: "Previous Visits", exact: true }).click();
  227 |     await expect(page.getByText("Consultation History")).toBeVisible();
  228 | 
  229 |     // Refresh keeps the section; switching patients resets context.
  230 |     await page.goto(`/doctor/patients/${PATIENT_B}?tab=history`);
  231 |     await expect(page.getByRole("heading", { name: "E2E New Patient" })).toBeVisible();
  232 |     await expect(page.getByRole("tab", { name: "Medical History", exact: true })).toHaveAttribute(
  233 |       "aria-selected",
  234 |       "true",
  235 |     );
  236 |     await page.reload();
  237 |     await expect(page.getByRole("heading", { name: "E2E New Patient" })).toBeVisible();
  238 |     await expect(page.getByRole("tab", { name: "Medical History", exact: true })).toHaveAttribute(
  239 |       "aria-selected",
  240 |       "true",
  241 |     );
  242 |   });
  243 | 
  244 |   test("AI — contextual patient, evidence readiness, suggestions and honest unavailable state", async ({ page }) => {
  245 |     await page.goto(`/doctor/patients/${PATIENT_A}`);
  246 |     await page.getByRole("button", { name: "Ask Medical AI" }).click();
  247 |     await page.waitForURL(new RegExp(`/doctor/medical-ai\\?patient=${PATIENT_A}`));
  248 | 
  249 |     await expect(page.getByText("Back to patient record")).toBeVisible();
  250 |     await expect(page.getByText("E2E Patient").first()).toBeVisible();
  251 |     // Readiness is stated honestly (this patient has no indexed documents).
  252 |     await expect(page.getByText(/0 ready/)).toBeVisible();
  253 |     await expect(page.getByText(/No documents are ready for Medical AI yet/)).toBeVisible();
  254 | 
  255 |     // A suggestion fills the composer instead of sending immediately.
  256 |     const suggestion = page.getByRole("button", { name: /What medications are recorded in this patient's documents\?/ });
  257 |     await suggestion.click();
  258 |     const composer = page.getByRole("textbox", { name: "Question" });
  259 |     await expect(composer).toHaveValue(/What medications are recorded/);
  260 |     await expect(page.getByText("Searching patient records…")).toHaveCount(0);
  261 | 
  262 |     // Submitting while the RAG service is unavailable yields a clear error, not a fake answer.
  263 |     await page.getByRole("button", { name: "Send question" }).click();
  264 |     await expect(page.getByRole("button", { name: "Retry" })).toBeVisible({ timeout: 20_000 });
  265 |     await expect(page.getByText(/unavailable|not configured|could not be completed|did not respond/i).first()).toBeVisible();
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
> 306 |     await page.getByRole("tab", { name: "Transcript" }).click();
      |                                                         ^ Error: locator.click: Test timeout of 60000ms exceeded.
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
```