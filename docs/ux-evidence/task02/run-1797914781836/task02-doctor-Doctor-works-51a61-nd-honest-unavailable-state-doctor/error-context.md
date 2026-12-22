# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-doctor.spec.ts >> Doctor workspace — read-only checks >> AI — contextual patient, evidence readiness, suggestions and honest unavailable state
- Location: e2e\doctor\task02-doctor.spec.ts:236:3

# Error details

```
Test timeout of 60000ms exceeded.
```

```
Error: locator.click: Test timeout of 60000ms exceeded.
Call log:
  - waiting for getByRole('button', { name: 'Ask Medical AI' })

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
              - listitem [ref=e45]:
                - link "Consultations" [ref=e46] [cursor=pointer]:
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
          - button "Back to My Patients" [ref=e98] [cursor=pointer]
          - generic [ref=e101]:
            - paragraph [ref=e102]: This record could not be opened
            - paragraph [ref=e103]: The patient is not part of your accessible patient list, or the record could not be loaded.
            - button "Retry" [ref=e104] [cursor=pointer]
  - alert [ref=e105]
```

# Test source

```ts
  138 |     await page.goto(`/doctor/patients/${PATIENT_A}`);
  139 |     await page.getByRole("button", { name: "Ask Medical AI" }).click();
  140 |     await page.waitForURL(/\/doctor\/medical-ai\?patient=/);
  141 |     await page.goBack();
  142 |     await page.waitForURL(new RegExp(`/doctor/patients/${PATIENT_A}`));
  143 |     await page.goForward();
  144 |     await page.waitForURL(/\/doctor\/medical-ai\?patient=/);
  145 |   });
  146 | 
  147 |   test("APT — tabs, filters, no-results recovery and honest appointment actions", async ({ page }) => {
  148 |     await page.goto("/doctor/appointments");
  149 |     await expect(page.getByRole("heading", { name: "Appointments" })).toBeVisible();
  150 |     for (const tab of ["Today", "Upcoming", "In Progress", "Completed", "Cancelled", "Follow-ups"]) {
  151 |       await expect(page.getByRole("button", { name: new RegExp(`^${tab} \\(`) }).first()).toBeVisible();
  152 |     }
  153 | 
  154 |     // Search that matches nothing shows a distinct no-results state with a reset.
  155 |     const search = page.getByPlaceholder(/Search/i).first();
  156 |     await search.fill("zzzz-no-such-patient");
  157 |     await expect(page.getByText("No appointments found")).toBeVisible();
  158 |     await page.getByRole("button", { name: /Clear search & filters/i }).click();
  159 |     await expect(page.getByText("No appointments found")).toHaveCount(0);
  160 | 
  161 |     // Today's list shows the seeded waiting patient; opening details shows the
  162 |     // real patient and no receptionist-only actions.
  163 |     await expect(page.getByText("E2E Patient").filter({ visible: true }).first()).toBeVisible();
  164 |     await page.getByRole("button", { name: "View", exact: true }).filter({ visible: true }).first().click();
  165 |     const dialog = page.getByRole("dialog");
  166 |     await expect(dialog.getByText("Appointment Details")).toBeVisible();
  167 |     await expect(dialog.getByText(/Patient ID: PT-/)).toBeVisible();
  168 |     await expect(dialog.getByRole("button", { name: "Mark Arrived" })).toHaveCount(0);
  169 |     await expect(dialog.getByRole("button", { name: "Cancel Appointment" })).toHaveCount(0);
  170 |     await expect(dialog.getByRole("button", { name: "Reschedule" })).toHaveCount(0);
  171 |     await expect(dialog.getByText(/handled by the reception desk/i).first()).toBeVisible();
  172 |     await page.keyboard.press("Escape");
  173 |   });
  174 | 
  175 |   test("PAT — authorized directory, search, chart tabs and legacy deep links", async ({ page }) => {
  176 |     await page.goto("/doctor/patients");
  177 |     await expect(page.getByText(/under your care/).first()).toBeVisible();
  178 |     await expect(page.getByText("E2E Patient").first()).toBeVisible();
  179 |     // Identifiers are labelled as patient IDs, never as a medical record number.
  180 |     await expect(page.getByText(/Patient ID: PT-/).first()).toBeVisible();
  181 |     await expect(page.getByText(/MRN:/).first()).toHaveCount(0);
  182 | 
  183 |     const search = page.getByPlaceholder(/Search/i).first();
  184 |     await search.fill("zzzz-no-such-patient");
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
> 238 |     await page.getByRole("button", { name: "Ask Medical AI" }).click();
      |                                                                ^ Error: locator.click: Test timeout of 60000ms exceeded.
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
  250 |     const composer = page.getByRole("textbox", { name: "Question" });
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
  284 |     const main = page.getByRole("main");
  285 |     await expect(main.getByRole("link", { name: "Patient record" })).toBeVisible();
  286 |     await expect(main.getByRole("link", { name: "Medical AI" })).toBeVisible();
  287 | 
  288 |     // Honest transcription state (disabled in this deployment) and no fake spinner.
  289 |     await expect(page.getByText(/Speech-to-text is not enabled in this deployment/)).toBeVisible();
  290 |     await expect(page.getByText(/Transcribing audio…/)).toHaveCount(0);
  291 | 
  292 |     // Refresh restores the same step from the server snapshot.
  293 |     await page.reload();
  294 |     await expect(page.getByText("Consultation Recording")).toBeVisible();
  295 |     await expect(page.getByRole("tab", { name: "Recording" })).toHaveAttribute("aria-selected", "true");
  296 | 
  297 |     // Transcript phase: approved version + version history.
  298 |     await page.getByRole("tab", { name: "Transcript" }).click();
  299 |     await expect(page.getByText("Consultation Transcript")).toBeVisible();
  300 |     await expect(page.getByText(/Approved · v1/).first()).toBeVisible();
  301 |     await expect(page.getByText("Version history")).toBeVisible();
  302 |     await expect(page.getByText("v1").first()).toBeVisible();
  303 |     await page.screenshot({ path: `${SHOTS}/consultation-transcript.png`, fullPage: true });
  304 |   });
  305 | 
  306 |   test("REP — report review on the report-stage consultation", async ({ page }) => {
  307 |     await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=reports`);
  308 |     await expect(page.getByText("E2E Patient C").first()).toBeVisible();
  309 |     await expect(page.getByText("Patient Visit Summary").first()).toBeVisible();
  310 |     // Report 3 stays unavailable by product decision.
  311 |     await expect(page.getByText(/Not available yet/).first()).toBeVisible();
  312 |     await page.screenshot({ path: `${SHOTS}/consultation-reports.png`, fullPage: true });
  313 |   });
  314 | 
  315 |   test("AVL — weekly schedule, validation and unsaved-change guard", async ({ page }) => {
  316 |     await page.goto("/doctor/availability");
  317 |     await expect(page.getByRole("heading", { name: "Availability" })).toBeVisible();
  318 |     await expect(page.getByText("Weekly schedule")).toBeVisible();
  319 |     await expect(page.getByText(/active window/).first()).toBeVisible();
  320 | 
  321 |     await page.getByRole("button", { name: "Add window" }).click();
  322 |     const dialog = page.getByRole("dialog");
  323 |     await expect(dialog).toBeVisible();
  324 |     await dialog.locator("#av-start").fill("15:00");
  325 |     await dialog.locator("#av-end").fill("14:00");
  326 |     // Choose a location through the custom select if it is open.
  327 |     const locationTrigger = dialog.getByRole("combobox").or(dialog.getByRole("button", { name: /Choose a location/i })).first();
  328 |     if (await locationTrigger.count()) {
  329 |       await locationTrigger.click().catch(() => {});
  330 |       await page.getByRole("option").first().click().catch(() => {});
  331 |     }
  332 |     await dialog.getByRole("button", { name: "Add window" }).click();
  333 |     await expect(dialog.getByRole("alert").first()).toBeVisible();
  334 |     await expect(dialog.getByText("Unsaved changes")).toBeVisible();
  335 |     await dialog.getByRole("button", { name: "Cancel" }).click();
  336 |   });
  337 | 
  338 |   test("UX — responsive sweep, dark theme and dialog accessibility", async ({ page }) => {
```