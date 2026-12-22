# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-doctor.spec.ts >> Doctor workspace — read-only checks >> DASH — clinical priorities, real counters and shortcuts
- Location: e2e\doctor\task02-doctor.spec.ts:70:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('section').filter({ hasText: 'consultations in progress' }).first().getByText('E2E Patient C').first()
Expected: visible
Timeout: 12000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" locator('section').filter({ hasText: 'consultations in progress' }).first().getByText('E2E Patient C').first() with timeout 12000ms
  - waiting for locator('section').filter({ hasText: 'consultations in progress' }).first().getByText('E2E Patient C').first()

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
  - heading "Good morning, Dr. E2E Doctor" [level=1]
  - paragraph: Here's your clinical overview for today — manage your appointments, patients, reports, and follow-ups.
  - text: Tue, Dec 22, 2026
  - heading "2 consultations in progress" [level=2]
  - paragraph: Pick up exactly where the consultation was left.
  - list:
    - listitem:
      - paragraph: E2E Patient
      - text: In progress Consent recorded
      - paragraph: Synthetic check-in journey visit · started 07:39 AM
      - paragraph: "Next: Record the consultation or write the transcript"
      - link "Resume Consultation":
        - /url: /doctor/consultation/e2e00000-0000-4000-8000-000000000206
    - listitem:
      - paragraph: E2E Fourth Patient
      - text: In progress Consent recorded
      - paragraph: Synthetic active consultation · started 07:30 AM
      - paragraph: "Next: Record the consultation or write the transcript"
      - link "Resume Consultation":
        - /url: /doctor/consultation/e2e00000-0000-4000-8000-000000000203
  - heading "Next patient" [level=2]
  - paragraph: Checked in and waiting to be seen.
  - paragraph: E2E Patient
  - paragraph: PT-AA3A10 · Synthetic blood-pressure review
  - text: Waiting 07:23 · 30 min Children's Clinic
  - button "Start Consultation"
  - link "View Patient":
    - /url: /doctor/patients/aa3a1077-ec22-4e33-a870-13d368d808a3
  - img "A patient consulting with a smiling doctor in a bright Medora clinic"
  - paragraph: Doctor Workspace
  - heading "Manage Today's Care with Efficiency" [level=2]
  - paragraph: Review your schedule, consult with patients, access clinical records, create prescriptions, and complete follow-ups — all in one place.
  - button "Start Consultation"
  - button "11 Today's Appointments"
  - button "1 Waiting Patients"
  - button "1 Pending Reports"
  - button "0 Follow-ups"
  - heading "Today's Schedule" [level=2]
  - button "View Full Schedule"
  - list:
    - listitem:
      - button "6:43 AM E2E Patient y · Synthetic morning follow-up Completed"
    - listitem:
      - button "6:58 AM E2E Patient C 35 y · Synthetic report-review visit Completed"
    - listitem:
      - button "7:23 AM E2E Patient y · Synthetic blood-pressure review Waiting"
    - listitem:
      - button "7:30 AM E2E Fourth Patient 36 y · Synthetic active consultation In Progress"
  - heading "Appointment Status (Today)" [level=2]
  - 'img "11 appointments: Completed 2, In Progress 2, Waiting 1, Upcoming 6"'
  - paragraph: "11"
  - paragraph: Appointments
  - list:
    - listitem: Completed 2 18%
    - listitem: In Progress 2 18%
    - listitem: Waiting 1 9%
    - listitem: Upcoming 6 55%
  - heading "Recent Patients" [level=2]
  - button "View All"
  - list:
    - listitem:
      - 'button "E2E Patient C Last visit: Dec 22, 2026"'
    - listitem:
      - 'button "E2E Patient Last visit: Dec 22, 2026"'
  - heading "Quick Actions" [level=2]
  - list:
    - listitem:
      - button "Start Consultation"
    - listitem:
      - button "View Patient Record"
    - listitem:
      - button "Review Pending Reports"
    - listitem:
      - button "Review Lab Results"
    - listitem:
      - button "View Follow-ups"
  - heading "Requires attention" [level=2]
  - paragraph: Outstanding clinical decisions and work.
  - list:
    - listitem:
      - link "Patients waiting to be seen 1":
        - /url: /doctor/waiting-queue
    - listitem:
      - link "Reports awaiting approval 1":
        - /url: /doctor/consultation?tab=pending-review
  - paragraph: Today's schedule, counters and consultation stages are read from the database.
- alert
```

# Test source

```ts
  1   | import { test, expect, request as playwrightRequest, type Browser, type Page } from "@playwright/test";
  2   | import fs from "node:fs";
  3   | 
  4   | /**
  5   |  * Task 02 — Doctor workspace acceptance checks.
  6   |  *
  7   |  * Runs against the local stack backed by the disposable test database
  8   |  * (`medora_test_ux`, seeded with e2e-setup.js, e2e-patient-data.js,
  9   |  * e2e-handoff-seed.js and e2e-doctor-data.js). No production data is touched.
  10  |  *
  11  |  * Mutating tests run last and are state-aware so the suite can be repeated
  12  |  * against the same database without a reset.
  13  |  */
  14  | 
  15  | const SHOTS = "docs/ux-evidence/task02/after";
  16  | fs.mkdirSync(SHOTS, { recursive: true });
  17  | 
  18  | const BASE = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000";
  19  | const PASSWORD = process.env.E2E_PATIENT_PASSWORD || "E2ePatient!2345";
  20  | const DOCTOR_B_EMAIL = "e2e.doctor2@medora.test";
  21  | const STAFF_EMAIL = "e2e.staff@medora.test";
  22  | 
  23  | const PATIENT_A = "aa3a1077-ec22-4e33-a870-13d368d808a3";
  24  | const PATIENT_C = "e2e00000-0000-4000-8000-0000000000c3";
  25  | const PATIENT_D = "e2e00000-0000-4000-8000-0000000000d5";
  26  | const APPT_ACTIVE = "e2e00000-0000-4000-8000-000000000203";
  27  | const APPT_REVIEW = "e2e00000-0000-4000-8000-000000000204";
  28  | const APPT_WAITING = "e2e00000-0000-4000-8000-000000000202";
  29  | const APPT_CONFIRM = "e2e00000-0000-4000-8000-000000000206";
  30  | const CONSULT_REVIEW = "e2e00000-0000-4000-8000-000000000213";
  31  | 
  32  | async function signInAs(browser: Browser, email: string, landing: RegExp) {
  33  |   const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  34  |   const page = await context.newPage();
  35  |   await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  36  |   await page.waitForLoadState("networkidle").catch(() => {});
  37  |   await page.locator("#login-email").fill(email);
  38  |   await page.locator("#login-password").fill(PASSWORD);
  39  |   await page.getByRole("button", { name: /^Sign In$/i }).click();
  40  |   await page.waitForURL(landing, { timeout: 40_000 });
  41  |   return { context, page };
  42  | }
  43  | 
  44  | /** Authenticated API context for a second role (receptionist check-in). */
  45  | async function apiContext(email: string) {
  46  |   const context = await playwrightRequest.newContext({ baseURL: BASE });
  47  |   const response = await context.post("/api/auth/login", {
  48  |     data: { email, password: PASSWORD },
  49  |   });
  50  |   expect(response.ok(), `login failed for ${email}`).toBeTruthy();
  51  |   const body = await response.json();
  52  |   return { context, csrfToken: body.csrfToken as string };
  53  | }
  54  | 
  55  | /** API context that reuses the signed-in doctor's browser session (no extra login). */
  56  | async function apiFromPage(page: Page) {
  57  |   const state = await page.context().storageState();
  58  |   const context = await playwrightRequest.newContext({ baseURL: BASE, storageState: state });
  59  |   const csrf = state.cookies.find((cookie) => cookie.name === "medora_csrf")?.value ?? "";
  60  |   return { context, csrfToken: csrf };
  61  | }
  62  | 
  63  | async function noHorizontalOverflow(page: Page) {
  64  |   return page.evaluate(
  65  |     () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  66  |   );
  67  | }
  68  | 
  69  | test.describe("Doctor workspace — read-only checks", () => {
  70  |   test("DASH — clinical priorities, real counters and shortcuts", async ({ page }) => {
  71  |     await page.goto("/doctor/dashboard");
  72  |     await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  73  | 
  74  |     // Active consultation card lists the in-progress encounter(s) with Resume.
  75  |     const active = page.locator("section", { hasText: "consultations in progress" }).first();
  76  |     await expect(active).toBeVisible();
> 77  |     await expect(active.getByText("E2E Patient C").first()).toBeVisible();
      |                                                             ^ Error: expect(locator).toBeVisible() failed
  78  |     await expect(active.getByRole("link", { name: /Resume Consultation/ }).first()).toHaveAttribute(
  79  |       "href",
  80  |       `/doctor/consultation/${APPT_REVIEW}`,
  81  |     );
  82  |     // The persisted stage is shown, derived from the server snapshot.
  83  |     await expect(active.getByText(/Reports awaiting review|Next:/).first()).toBeVisible();
  84  | 
  85  |     // Next patient card: the checked-in patient with a start action.
  86  |     const next = page.locator("section", { hasText: "Next patient" }).first();
  87  |     await expect(next).toBeVisible();
  88  |     await expect(next.getByText("E2E Patient").first()).toBeVisible();
  89  |     await expect(next.getByRole("button", { name: "Start Consultation" })).toBeVisible();
  90  |     await expect(next.getByRole("link", { name: "View Patient" })).toHaveAttribute(
  91  |       "href",
  92  |       `/doctor/patients/${PATIENT_A}`,
  93  |     );
  94  | 
  95  |     // Summary cards are actionable and reflect server counters.
  96  |     await page.getByRole("button", { name: /Waiting Patients/ }).click();
  97  |     await page.waitForURL(/\/doctor\/waiting-queue/);
  98  |     await page.goto("/doctor/dashboard");
  99  |     await page.getByRole("button", { name: /Pending Reports/ }).click();
  100 |     await page.waitForURL(/\/doctor\/consultation\?tab=pending-review/);
  101 |     await page.goto("/doctor/dashboard");
  102 |     await page.getByRole("button", { name: /Today's Appointments/ }).click();
  103 |     await page.waitForURL(/\/doctor\/appointments\?tab=day/);
  104 | 
  105 |     await page.goto("/doctor/dashboard");
  106 |     const attention = page.locator("section", { hasText: "Requires attention" }).first();
  107 |     await expect(attention).toBeVisible();
  108 |     await expect(attention.getByText(/Reports awaiting approval|Patients waiting|Transcripts awaiting approval/).first()).toBeVisible();
  109 |     await page.screenshot({ path: `${SHOTS}/dashboard-populated.png`, fullPage: true });
  110 |   });
  111 | 
  112 |   test("NAV — grouped sidebar, nested active state and working destinations", async ({ page }) => {
  113 |     await page.goto("/doctor/dashboard");
  114 |     const nav = page.getByRole("navigation", { name: "Doctor navigation" });
  115 |     await expect(nav.getByText("Workspace", { exact: true })).toBeVisible();
  116 |     await expect(nav.getByText("Clinical", { exact: true })).toBeVisible();
  117 |     await expect(nav.getByText("Management", { exact: true })).toBeVisible();
  118 | 
  119 |     // No dead placeholders remain in the sidebar.
  120 |     await expect(nav.getByText("Profile", { exact: true })).toHaveCount(0);
  121 |     await expect(nav.getByText("Settings", { exact: true })).toHaveCount(0);
  122 |     await expect(nav.getByText("Contact Support")).toHaveCount(0);
  123 | 
  124 |     // Active state follows nested routes.
  125 |     await page.goto(`/doctor/patients/${PATIENT_A}`);
  126 |     await expect(nav.getByRole("link", { name: "My Patients" })).toHaveAttribute("aria-current", "page");
  127 |     await page.goto(`/doctor/consultation/${APPT_ACTIVE}`);
  128 |     await expect(nav.getByRole("link", { name: "Consultations" })).toHaveAttribute("aria-current", "page");
  129 | 
  130 |     // Every destination opens.
  131 |     for (const [label, url, heading] of [
  132 |       ["Overview", /\/doctor\/dashboard/, "Today's Schedule"],
  133 |       ["Appointments", /\/doctor\/appointments/, "Appointments"],
  134 |       ["Waiting Queue", /\/doctor\/waiting-queue/, "Today's Queue"],
  135 |       ["My Patients", /\/doctor\/patients/, "under your care"],
  136 |       ["Consultations", /\/doctor\/consultation/, "Consultation Queues"],
  137 |       ["Medical AI", /\/doctor\/medical-ai/, "Medical AI"],
  138 |       ["My Availability", /\/doctor\/availability/, "Availability"],
  139 |     ] as const) {
  140 |       await page.goto("/doctor/dashboard");
  141 |       await nav.getByRole("link", { name: label, exact: true }).click();
  142 |       await page.waitForURL(url);
  143 |       await expect(page.getByText(heading, { exact: false }).first()).toBeVisible();
  144 |     }
  145 | 
  146 |     // Browser back / forward keeps working between clinical pages.
  147 |     await page.goto(`/doctor/patients/${PATIENT_A}`);
  148 |     await page.getByRole("button", { name: "Ask Medical AI" }).click();
  149 |     await page.waitForURL(/\/doctor\/medical-ai\?patient=/);
  150 |     await page.goBack();
  151 |     await page.waitForURL(new RegExp(`/doctor/patients/${PATIENT_A}`));
  152 |     await page.goForward();
  153 |     await page.waitForURL(/\/doctor\/medical-ai\?patient=/);
  154 |   });
  155 | 
  156 |   test("APT — tabs, filters, no-results recovery and honest appointment actions", async ({ page }) => {
  157 |     await page.goto("/doctor/appointments");
  158 |     await expect(page.getByRole("heading", { name: "Appointments" })).toBeVisible();
  159 |     for (const tab of ["Today", "Upcoming", "In Progress", "Completed", "Cancelled", "Follow-ups"]) {
  160 |       await expect(page.getByRole("button", { name: new RegExp(`^${tab} \\(`) }).first()).toBeVisible();
  161 |     }
  162 | 
  163 |     // Search that matches nothing shows a distinct no-results state with a reset.
  164 |     const search = page.getByPlaceholder(/Search/i).first();
  165 |     await search.fill("zzzz-no-such-patient");
  166 |     await expect(page.getByText("No appointments found")).toBeVisible();
  167 |     await page.getByRole("button", { name: /Clear search & filters/i }).click();
  168 |     await expect(page.getByText("No appointments found")).toHaveCount(0);
  169 | 
  170 |     // Today's list shows the seeded waiting patient; opening details shows the
  171 |     // real patient and no receptionist-only actions.
  172 |     await expect(page.getByText("E2E Patient").filter({ visible: true }).first()).toBeVisible();
  173 |     await page.getByRole("button", { name: "View", exact: true }).filter({ visible: true }).first().click();
  174 |     const dialog = page.getByRole("dialog");
  175 |     await expect(dialog.getByText("Appointment Details")).toBeVisible();
  176 |     await expect(dialog.getByText(/Patient ID: PT-/)).toBeVisible();
  177 |     await expect(dialog.getByRole("button", { name: "Mark Arrived" })).toHaveCount(0);
```