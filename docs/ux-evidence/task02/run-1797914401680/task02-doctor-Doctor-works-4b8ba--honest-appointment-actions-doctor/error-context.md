# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-doctor.spec.ts >> Doctor workspace — read-only checks >> APT — tabs, filters, no-results recovery and honest appointment actions
- Location: e2e\doctor\task02-doctor.spec.ts:147:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('dialog').getByText('Appointment Details')
Expected: visible
Timeout: 12000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('dialog').getByText('Appointment Details') with timeout 12000ms
  - waiting for getByRole('dialog').getByText('Appointment Details')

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
  - button "AI Scheduling Reviews No recommendations awaiting review" [expanded]
  - button "Pending" [pressed]
  - button "All"
  - paragraph: AI classification is decision support, not a diagnosis. Approval does not book the appointment.
  - paragraph: No pending recommendations. Select All to see previous decisions.
  - list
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
  - button "Today (12)" [pressed]
  - button "Upcoming (9)"
  - button "In Progress (0)"
  - button "Completed (3)"
  - button "Cancelled (10)"
  - button "Follow-ups (0)"
  - checkbox "Select all appointments"
  - text: Time Patient Visit Type Status Actions
  - list:
    - listitem:
      - checkbox "Select E2E Patient"
      - text: 5:44 AM
      - 'button "E2E Patient ID: PT-AA3A10"'
      - text: Follow-up Completed
      - button "View"
      - button "More actions":
        - img
    - listitem:
      - checkbox "Select E2E Patient C"
      - text: 5:59 AM
      - 'button "E2E Patient C ID: PT-E2E000"'
      - text: Review Upcoming
      - button "View"
      - button "More actions":
        - img
    - listitem:
      - checkbox "Select E2E Patient"
      - text: 6:24 AM
      - 'button "E2E Patient ID: PT-AA3A10"'
      - text: Review Upcoming
      - button "View"
      - button "More actions":
        - img
    - listitem:
      - checkbox "Select E2E New Patient"
      - text: 6:31 AM
      - 'button "E2E New Patient ID: PT-BB605F"'
      - text: New Patient Upcoming
      - button "View"
      - button "More actions":
        - img
    - listitem:
      - checkbox "Select E2E Patient"
      - text: 7:29 AM
      - 'button "E2E Patient ID: PT-AA3A10"'
      - text: Check-up Upcoming
      - button "View"
      - button "More actions":
        - img
    - listitem:
      - checkbox "Select E2E Patient"
      - text: 9:00 AM
      - 'button "E2E Patient ID: PT-AA3A10"'
      - text: Check-up Requested
      - button "View"
      - button "More actions":
        - img
    - listitem:
      - checkbox "Select E2E Patient"
      - text: 9:30 AM
      - 'button "E2E Patient ID: PT-AA3A10"'
      - text: Check-up Requested
      - button "View"
      - button "More actions":
        - img
    - listitem:
      - checkbox "Select E2E Patient"
      - text: 10:00 AM
      - 'button "E2E Patient ID: PT-AA3A10"'
      - text: New Patient Requested
      - button "View"
      - button "More actions":
        - img
    - listitem:
      - checkbox "Select E2E Patient"
      - text: 10:30 AM
      - 'button "E2E Patient ID: PT-AA3A10"'
      - text: Check-up Requested
      - button "View"
      - button "More actions":
        - img
    - listitem:
      - checkbox "Select E2E Patient"
      - text: 11:00 AM
      - 'button "E2E Patient ID: PT-AA3A10"'
      - text: Check-up Requested
      - button "View"
      - button "More actions":
        - img
    - listitem:
      - checkbox "Select E2E Patient"
      - text: 11:30 AM
      - 'button "E2E Patient ID: PT-AA3A10"'
      - text: Check-up Requested
      - button "View"
      - button "More actions":
        - img
    - listitem:
      - checkbox "Select E2E Patient"
      - text: 12:00 PM
      - 'button "E2E Patient ID: PT-AA3A10"'
      - text: Follow-up Cancelled
      - button "View"
      - button "More actions":
        - img
  - paragraph: Appointments are read from the database. Starting or completing a consultation saves the new status to the server. Check-in, rescheduling and cancellation are handled by the reception desk.
- alert
```

# Test source

```ts
  66  |     const active = page.locator("section", { hasText: "consultations in progress" }).first();
  67  |     await expect(active).toBeVisible();
  68  |     await expect(active.getByText("E2E Patient C").first()).toBeVisible();
  69  |     await expect(active.getByRole("link", { name: /Resume Consultation/ }).first()).toHaveAttribute(
  70  |       "href",
  71  |       `/doctor/consultation/${APPT_REVIEW}`,
  72  |     );
  73  |     // The persisted stage is shown, derived from the server snapshot.
  74  |     await expect(active.getByText(/Reports awaiting review|Next:/).first()).toBeVisible();
  75  | 
  76  |     // Next patient card: the checked-in patient with a start action.
  77  |     const next = page.locator("section", { hasText: "Next patient" }).first();
  78  |     await expect(next).toBeVisible();
  79  |     await expect(next.getByText("E2E Patient").first()).toBeVisible();
  80  |     await expect(next.getByRole("button", { name: "Start Consultation" })).toBeVisible();
  81  |     await expect(next.getByRole("link", { name: "View Patient" })).toHaveAttribute(
  82  |       "href",
  83  |       `/doctor/patients/${PATIENT_A}`,
  84  |     );
  85  | 
  86  |     // Summary cards are actionable and reflect server counters.
  87  |     await page.getByRole("button", { name: /Waiting Patients/ }).click();
  88  |     await page.waitForURL(/\/doctor\/waiting-queue/);
  89  |     await page.goto("/doctor/dashboard");
  90  |     await page.getByRole("button", { name: /Pending Reports/ }).click();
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
  163 |     await expect(page.getByText("E2E Patient").first()).toBeVisible();
  164 |     await page.getByRole("button", { name: "View" }).first().click();
  165 |     const dialog = page.getByRole("dialog");
> 166 |     await expect(dialog.getByText("Appointment Details")).toBeVisible();
      |                                                           ^ Error: expect(locator).toBeVisible() failed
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
```