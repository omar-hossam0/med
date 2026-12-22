# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-doctor.spec.ts >> Doctor workspace — read-only checks >> PAT — authorized directory, search, chart tabs and legacy deep links
- Location: e2e\doctor\task02-doctor.spec.ts:175:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('heading', { name: 'E2E Patient' })
Expected: visible
Timeout: 12000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('heading', { name: 'E2E Patient' }) with timeout 12000ms
  - waiting for getByRole('heading', { name: 'E2E Patient' })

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
  - button "Back to My Patients"
  - paragraph: This record could not be opened
  - paragraph: The patient is not part of your accessible patient list, or the record could not be loaded.
  - button "Retry"
- alert
```

# Test source

```ts
  91  |     await page.waitForURL(/\/doctor\/consultation\?tab=pending-review/);
  92  |     await page.goto("/doctor/dashboard");
  93  |     await page.getByRole("button", { name: /Today's Appointments/ }).click();
  94  |     await page.waitForURL(/\/doctor\/appointments\?tab=day/);
  95  | 
  96  |     await page.goto("/doctor/dashboard");
  97  |     const attention = page.locator("section", { hasText: "Requires attention" }).first();
  98  |     await expect(attention).toBeVisible();
  99  |     await expect(attention.getByText(/Reports awaiting approval|Patients waiting|Transcripts awaiting approval/).first()).toBeVisible();
  100 |     await page.screenshot({ path: `${SHOTS}/dashboard-populated.png`, fullPage: true });
  101 |   });
  102 | 
  103 |   test("NAV — grouped sidebar, nested active state and working destinations", async ({ page }) => {
  104 |     await page.goto("/doctor/dashboard");
  105 |     const nav = page.getByRole("navigation", { name: "Doctor navigation" });
  106 |     await expect(nav.getByText("Workspace", { exact: true })).toBeVisible();
  107 |     await expect(nav.getByText("Clinical", { exact: true })).toBeVisible();
  108 |     await expect(nav.getByText("Management", { exact: true })).toBeVisible();
  109 | 
  110 |     // No dead placeholders remain in the sidebar.
  111 |     await expect(nav.getByText("Profile", { exact: true })).toHaveCount(0);
  112 |     await expect(nav.getByText("Settings", { exact: true })).toHaveCount(0);
  113 |     await expect(nav.getByText("Contact Support")).toHaveCount(0);
  114 | 
  115 |     // Active state follows nested routes.
  116 |     await page.goto(`/doctor/patients/${PATIENT_A}`);
  117 |     await expect(nav.getByRole("link", { name: "My Patients" })).toHaveAttribute("aria-current", "page");
  118 |     await page.goto(`/doctor/consultation/${APPT_ACTIVE}`);
  119 |     await expect(nav.getByRole("link", { name: "Consultations" })).toHaveAttribute("aria-current", "page");
  120 | 
  121 |     // Every destination opens.
  122 |     for (const [label, url, heading] of [
  123 |       ["Overview", /\/doctor\/dashboard/, "Today's Schedule"],
  124 |       ["Appointments", /\/doctor\/appointments/, "Appointments"],
  125 |       ["Waiting Queue", /\/doctor\/waiting-queue/, "Today's Queue"],
  126 |       ["My Patients", /\/doctor\/patients/, "under your care"],
  127 |       ["Consultations", /\/doctor\/consultation/, "Consultation Queues"],
  128 |       ["Medical AI", /\/doctor\/medical-ai/, "Medical AI"],
  129 |       ["My Availability", /\/doctor\/availability/, "Availability"],
  130 |     ] as const) {
  131 |       await page.goto("/doctor/dashboard");
  132 |       await nav.getByRole("link", { name: label, exact: true }).click();
  133 |       await page.waitForURL(url);
  134 |       await expect(page.getByText(heading, { exact: false }).first()).toBeVisible();
  135 |     }
  136 | 
  137 |     // Browser back / forward keeps working between clinical pages.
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
> 191 |     await expect(page.getByRole("heading", { name: "E2E Patient" })).toBeVisible();
      |                                                                      ^ Error: expect(locator).toBeVisible() failed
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
```