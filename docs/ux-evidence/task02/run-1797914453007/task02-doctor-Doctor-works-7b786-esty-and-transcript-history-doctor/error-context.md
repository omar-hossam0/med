# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-doctor.spec.ts >> Doctor workspace — read-only checks >> CON — four-phase consultation, persisted step, recording honesty and transcript history
- Location: e2e\doctor\task02-doctor.spec.ts:269:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('link', { name: 'Medical AI' })
Expected: visible
Error: strict mode violation: getByRole('link', { name: 'Medical AI' }) resolved to 2 elements:
    1) <a href="/doctor/medical-ai" class="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] text-[#5B6B7C] hover:bg-[#F5FAFA] dark:text-foreground-secondary dark:hover:bg-surface-hover">…</a> aka getByRole('navigation', { name: 'Doctor navigation' }).getByRole('link', { name: 'Medical AI' })
    2) <a href="/doctor/medical-ai?patient=bb605ff9-8b5a-4379-af46-01532f0a7c39" class="font-semibold text-[#0A9189] hover:underline dark:text-primary-dark">Medical AI</a> aka getByRole('main').getByRole('link', { name: 'Medical AI' })

Call log:
  - Expect "toBeVisible" getByRole('link', { name: 'Medical AI' }) with timeout 12000ms
  - waiting for getByRole('link', { name: 'Medical AI' })

```

# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - generic [ref=e3]:
    - complementary [ref=e4]:
      - generic [ref=e5]:
        - link "Medora Doctor Portal" [ref=e7] [cursor=pointer]:
          - /url: /doctor/dashboard
          - img "Medora Healthcare" [ref=e9]
        - navigation "Doctor navigation" [ref=e10]:
          - generic [ref=e11]:
            - paragraph [ref=e12]: Workspace
            - list [ref=e13]:
              - listitem [ref=e14]:
                - link "Overview" [ref=e15] [cursor=pointer]:
                  - /url: /doctor/dashboard
              - listitem [ref=e22]:
                - link "Appointments" [ref=e23] [cursor=pointer]:
                  - /url: /doctor/appointments
              - listitem [ref=e27]:
                - link "Waiting Queue" [ref=e28] [cursor=pointer]:
                  - /url: /doctor/waiting-queue
          - generic [ref=e33]:
            - paragraph [ref=e34]: Clinical
            - list [ref=e35]:
              - listitem [ref=e36]:
                - link "My Patients" [ref=e37] [cursor=pointer]:
                  - /url: /doctor/patients
              - listitem [ref=e44]:
                - link "Consultations" [ref=e45] [cursor=pointer]:
                  - /url: /doctor/consultation
              - listitem [ref=e52]:
                - link "Medical AI" [ref=e53] [cursor=pointer]:
                  - /url: /doctor/medical-ai
          - generic [ref=e65]:
            - paragraph [ref=e66]: Management
            - list [ref=e67]:
              - listitem [ref=e68]:
                - link "My Availability" [ref=e69] [cursor=pointer]:
                  - /url: /doctor/availability
    - generic [ref=e74]:
      - banner [ref=e75]:
        - generic [ref=e76]:
          - combobox "Find one of your patients by name or patient ID" [ref=e77]
          - generic [aria-hidden]: ⌘ K
        - generic [ref=e78]:
          - button "Switch to Dark Mode" [ref=e79] [cursor=pointer]
          - button "Notifications" [ref=e84] [cursor=pointer]
          - button "Dr. E2E Doctor — account menu" [ref=e88] [cursor=pointer]:
            - generic [aria-hidden] [ref=e89]: ED
            - generic [ref=e90]:
              - generic [ref=e91]: Dr. E2E Doctor
              - generic [ref=e92]: Cardiology
      - main [ref=e95]:
        - generic [ref=e97]:
          - generic [ref=e98]:
            - link "Consultation Workspace" [ref=e99] [cursor=pointer]:
              - /url: /doctor/consultation
            - paragraph [ref=e102]: Every action here is saved to this consultation on the server.
          - generic [ref=e103]:
            - generic [ref=e104]:
              - generic [aria-hidden] [ref=e105]: EN
              - generic [ref=e106]:
                - paragraph [ref=e107]: E2E New Patient
                - paragraph [ref=e108]: 36 years · female · Synthetic new-patient consultation
              - generic [ref=e109]:
                - paragraph [ref=e111]: Synthetic new-patient consultation
                - generic [ref=e112]: in progress
            - generic [ref=e114]:
              - link "Patient record" [ref=e115] [cursor=pointer]:
                - /url: /doctor/patients/bb605ff9-8b5a-4379-af46-01532f0a7c39
              - link "Medical records" [ref=e116] [cursor=pointer]:
                - /url: /doctor/patients/bb605ff9-8b5a-4379-af46-01532f0a7c39?tab=records&section=documents
              - link "Medical AI" [ref=e117] [cursor=pointer]:
                - /url: /doctor/medical-ai?patient=bb605ff9-8b5a-4379-af46-01532f0a7c39
              - generic [ref=e118]: Opening these leaves this consultation saved exactly as it is.
          - generic [ref=e119]:
            - navigation "Consultation phases" [ref=e120]:
              - list [ref=e121]:
                - listitem [ref=e122]:
                  - button "Consultation & Recording" [ref=e123] [cursor=pointer]
                - listitem [ref=e126]:
                  - button "Transcript Review" [ref=e128] [cursor=pointer]:
                    - generic [aria-hidden] [ref=e129]: "2"
                - listitem [ref=e131]:
                  - button "Reports & Medical Records" [disabled] [ref=e133]
                - listitem [ref=e138]:
                  - button "Finish Consultation" [disabled] [ref=e140]
            - tablist "Steps in this phase" [ref=e145]:
              - generic [ref=e146]: Consultation & Recording
              - tab "Consent" [ref=e147] [cursor=pointer]
              - tab "Recording" [selected] [ref=e148] [cursor=pointer]
          - generic [ref=e149]:
            - generic [ref=e150]:
              - generic [ref=e153]:
                - generic [ref=e154]:
                  - heading "Consultation Recording" [level=2] [ref=e155]
                  - generic [ref=e156]: Ready
                - paragraph [ref=e157]: Audio is captured in this browser tab. Saving stores the recording metadata on the consultation; the captured audio stays in this tab.
              - generic [ref=e158]:
                - generic [ref=e159]:
                  - generic [ref=e160]:
                    - generic [ref=e161]: Ready to record
                    - generic [ref=e163]: Microphone not opened
                  - img "Microphone level idle" [ref=e164]
                  - paragraph [ref=e237]: 00:00:00
                - button "Start Recording" [ref=e239] [cursor=pointer]
                - generic [ref=e243]:
                  - paragraph [ref=e244]:
                    - generic [ref=e247]: Audio never leaves this tab. Saving registers provider, MIME type, size and duration so the consultation records that a recording exists; an unsaved recording is discarded on reload.
                  - paragraph [ref=e248]:
                    - generic [ref=e251]: Speech-to-text is not enabled in this deployment, so the transcript is written or pasted by you in the next phase.
              - generic [ref=e252]:
                - button "Back to consent" [ref=e253] [cursor=pointer]
                - button "Continue to Transcript" [ref=e256] [cursor=pointer]
            - generic [ref=e259]:
              - generic [ref=e260]:
                - heading "Patient Snapshot" [level=3] [ref=e261]
                - button "View profile" [ref=e262] [cursor=pointer]
              - list [ref=e263]:
                - listitem [ref=e264]:
                  - generic [ref=e268]:
                    - generic [ref=e269]: Patient
                    - generic [ref=e270]: E2E New Patient · 36y · female
                - listitem [ref=e271]:
                  - generic [ref=e275]:
                    - generic [ref=e276]: Active allergies
                    - generic [ref=e277]: None recorded
                - listitem [ref=e278]:
                  - generic [ref=e282]:
                    - generic [ref=e283]: Visit reason
                    - generic [ref=e284]: Synthetic new-patient consultation
                - listitem [ref=e285]:
                  - generic [ref=e290]:
                    - generic [ref=e291]: Transcript
                    - generic [ref=e292]: Not created
              - paragraph [ref=e294]: Read-only snapshot from the consultation record. Opening the full profile does not change this consultation.
  - alert [ref=e295]
```

# Test source

```ts
  185 |     await expect(page.getByText("No patients found")).toBeVisible();
  186 |     await page.getByRole("button", { name: /Clear search and filters/i }).click();
  187 |     await expect(page.getByText("E2E Patient").first()).toBeVisible();
  188 | 
  189 |     // Open the chart.
  190 |     await page.goto(`/doctor/patients/${PATIENT_A}`);
  191 |     await expect(page.getByRole("heading", { name: "E2E Patient" })).toBeVisible();
  192 |     await expect(page.getByText(/Patient ID: PT-/).first()).toBeVisible();
  193 |     await expect(page.getByText(/years|Age not recorded/).first()).toBeVisible();
  194 |     for (const tab of ["Overview", "Medical History", "Medical Records", "Previous Visits", "Follow-ups"]) {
  195 |       await expect(page.getByRole("tab", { name: tab, exact: true })).toBeVisible();
  196 |     }
  197 |     // The false "demo record" footer is gone.
  198 |     await expect(page.getByText(/Nothing here is read from or written to PostgreSQL/)).toHaveCount(0);
  199 | 
  200 |     // Medical history shows the real structured medication rows.
  201 |     await page.getByRole("tab", { name: "Medical History", exact: true }).click();
  202 |     await expect(page.getByText("Metformin").first()).toBeVisible();
  203 |     await expect(page.getByText("Atorvastatin").first()).toBeVisible();
  204 | 
  205 |     // Legacy `?tab=labs` deep link lands on Medical Records → Lab results.
  206 |     await page.goto(`/doctor/patients/${PATIENT_A}?tab=labs`);
  207 |     await expect(page.getByText("Available Results")).toBeVisible();
  208 |     await expect(page.getByText("Hemoglobin").first()).toBeVisible();
  209 |     await expect(page.getByText("White Blood Cells").first()).toBeVisible();
  210 |     await expect(page.getByText("High").first()).toBeVisible();
  211 | 
  212 |     // Uploaded documents empty state is explicit.
  213 |     await page.goto(`/doctor/patients/${PATIENT_A}?tab=documents`);
  214 |     await expect(page.getByText("Patient-uploaded documents")).toBeVisible();
  215 |     await expect(page.getByText("This patient has not uploaded any documents.")).toBeVisible();
  216 | 
  217 |     // Previous visits lists the real consultations for this patient.
  218 |     await page.getByRole("tab", { name: "Previous Visits", exact: true }).click();
  219 |     await expect(page.getByText("Consultation History")).toBeVisible();
  220 | 
  221 |     // Refresh keeps the section; switching patients resets context.
  222 |     await page.goto(`/doctor/patients/${PATIENT_B}?tab=history`);
  223 |     await expect(page.getByRole("heading", { name: "E2E New Patient" })).toBeVisible();
  224 |     await expect(page.getByRole("tab", { name: "Medical History", exact: true })).toHaveAttribute(
  225 |       "aria-selected",
  226 |       "true",
  227 |     );
  228 |     await page.reload();
  229 |     await expect(page.getByRole("heading", { name: "E2E New Patient" })).toBeVisible();
  230 |     await expect(page.getByRole("tab", { name: "Medical History", exact: true })).toHaveAttribute(
  231 |       "aria-selected",
  232 |       "true",
  233 |     );
  234 |   });
  235 | 
  236 |   test("AI — contextual patient, evidence readiness, suggestions and honest unavailable state", async ({ page }) => {
  237 |     await page.goto(`/doctor/patients/${PATIENT_A}`);
  238 |     await page.getByRole("button", { name: "Ask Medical AI" }).click();
  239 |     await page.waitForURL(new RegExp(`/doctor/medical-ai\\?patient=${PATIENT_A}`));
  240 | 
  241 |     await expect(page.getByText("Back to patient record")).toBeVisible();
  242 |     await expect(page.getByText("E2E Patient").first()).toBeVisible();
  243 |     // Readiness is stated honestly (this patient has no indexed documents).
  244 |     await expect(page.getByText(/0 ready/)).toBeVisible();
  245 |     await expect(page.getByText(/No documents are ready for Medical AI yet/)).toBeVisible();
  246 | 
  247 |     // A suggestion fills the composer instead of sending immediately.
  248 |     const suggestion = page.getByRole("button", { name: /What medications are recorded in this patient's documents\?/ });
  249 |     await suggestion.click();
  250 |     const composer = page.getByLabel("Question");
  251 |     await expect(composer).toHaveValue(/What medications are recorded/);
  252 |     await expect(page.getByText("Searching patient records…")).toHaveCount(0);
  253 | 
  254 |     // Submitting while the RAG service is unavailable yields a clear error, not a fake answer.
  255 |     await page.getByRole("button", { name: "Send question" }).click();
  256 |     await expect(page.getByRole("button", { name: "Retry" })).toBeVisible({ timeout: 20_000 });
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
> 285 |     await expect(page.getByRole("link", { name: "Medical AI" })).toBeVisible();
      |                                                                  ^ Error: expect(locator).toBeVisible() failed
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
```