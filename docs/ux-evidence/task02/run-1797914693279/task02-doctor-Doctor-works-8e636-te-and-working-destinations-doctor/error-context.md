# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-doctor.spec.ts >> Doctor workspace — read-only checks >> NAV — grouped sidebar, nested active state and working destinations
- Location: e2e\doctor\task02-doctor.spec.ts:103:3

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
- generic [active] [ref=f10e1]:
  - generic [ref=f10e3]:
    - complementary [ref=f10e4]:
      - generic [ref=f10e5]:
        - link "Medora Doctor Portal" [ref=f10e7] [cursor=pointer]:
          - /url: /doctor/dashboard
          - img "Medora Healthcare" [ref=f10e9]
        - navigation "Doctor navigation" [ref=f10e10]:
          - generic [ref=f10e11]:
            - paragraph [ref=f10e12]: Workspace
            - list [ref=f10e13]:
              - listitem [ref=f10e14]:
                - link "Overview" [ref=f10e15] [cursor=pointer]:
                  - /url: /doctor/dashboard
              - listitem [ref=f10e22]:
                - link "Appointments" [ref=f10e23] [cursor=pointer]:
                  - /url: /doctor/appointments
              - listitem [ref=f10e27]:
                - link "Waiting Queue" [ref=f10e28] [cursor=pointer]:
                  - /url: /doctor/waiting-queue
          - generic [ref=f10e33]:
            - paragraph [ref=f10e34]: Clinical
            - list [ref=f10e35]:
              - listitem [ref=f10e36]:
                - link "My Patients" [ref=f10e37] [cursor=pointer]:
                  - /url: /doctor/patients
              - listitem [ref=f10e45]:
                - link "Consultations" [ref=f10e46] [cursor=pointer]:
                  - /url: /doctor/consultation
              - listitem [ref=f10e52]:
                - link "Medical AI" [ref=f10e53] [cursor=pointer]:
                  - /url: /doctor/medical-ai
          - generic [ref=f10e65]:
            - paragraph [ref=f10e66]: Management
            - list [ref=f10e67]:
              - listitem [ref=f10e68]:
                - link "My Availability" [ref=f10e69] [cursor=pointer]:
                  - /url: /doctor/availability
    - generic [ref=f10e74]:
      - banner [ref=f10e75]:
        - generic [ref=f10e76]:
          - combobox "Find one of your patients by name or patient ID" [ref=f10e77]
          - generic [aria-hidden]: ⌘ K
        - generic [ref=f10e78]:
          - button "Switch to Dark Mode" [ref=f10e79] [cursor=pointer]
          - button "Notifications" [ref=f10e84] [cursor=pointer]
          - button "Dr. E2E Doctor — account menu" [ref=f10e88] [cursor=pointer]:
            - generic [aria-hidden] [ref=f10e89]: ED
            - generic [ref=f10e90]:
              - generic [ref=f10e91]: Dr. E2E Doctor
              - generic [ref=f10e92]: Cardiology
      - main [ref=f10e95]:
        - generic [ref=f10e97]:
          - button "Back to My Patients" [ref=f10e98] [cursor=pointer]
          - generic [ref=f10e101]:
            - paragraph [ref=f10e102]: This record could not be opened
            - paragraph [ref=f10e103]: The patient is not part of your accessible patient list, or the record could not be loaded.
            - button "Retry" [ref=f10e104] [cursor=pointer]
  - alert [ref=f10e105]
```

# Test source

```ts
  39  |   await page.waitForURL(landing, { timeout: 40_000 });
  40  |   return { context, page };
  41  | }
  42  | 
  43  | /** Authenticated API context for a second role (receptionist check-in). */
  44  | async function apiContext(email: string) {
  45  |   const context = await playwrightRequest.newContext({ baseURL: BASE });
  46  |   const response = await context.post("/api/auth/login", {
  47  |     data: { email, password: PASSWORD },
  48  |   });
  49  |   expect(response.ok(), `login failed for ${email}`).toBeTruthy();
  50  |   const body = await response.json();
  51  |   return { context, csrfToken: body.csrfToken as string };
  52  | }
  53  | 
  54  | async function noHorizontalOverflow(page: Page) {
  55  |   return page.evaluate(
  56  |     () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  57  |   );
  58  | }
  59  | 
  60  | test.describe("Doctor workspace — read-only checks", () => {
  61  |   test("DASH — clinical priorities, real counters and shortcuts", async ({ page }) => {
  62  |     await page.goto("/doctor/dashboard");
  63  |     await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  64  | 
  65  |     // Active consultation card lists the in-progress encounter(s) with Resume.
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
> 139 |     await page.getByRole("button", { name: "Ask Medical AI" }).click();
      |                                                                ^ Error: locator.click: Test timeout of 60000ms exceeded.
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
  238 |     await page.getByRole("button", { name: "Ask Medical AI" }).click();
  239 |     await page.waitForURL(new RegExp(`/doctor/medical-ai\\?patient=${PATIENT_A}`));
```