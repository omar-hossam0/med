# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-doctor.spec.ts >> Doctor workspace — read-only checks >> SEC — Doctor B cannot open Doctor A's patient or see their queue
- Location: e2e\doctor\task02-doctor.spec.ts:381:3

# Error details

```
TimeoutError: page.waitForURL: Timeout 40000ms exceeded.
=========================== logs ===========================
waiting for navigation until "load"
============================================================
```

# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - generic [ref=e4]:
    - img "Modern Medora healthcare clinic interior with daylight, teal seating, plants and reception" [ref=e6]
    - generic [ref=e10]:
      - generic [ref=e11]:
        - link "Back to Home" [ref=e12] [cursor=pointer]:
          - /url: /
        - button "Switch to Dark Mode" [ref=e17] [cursor=pointer]
      - generic [ref=e21]:
        - link "Medora — back to home" [ref=e22] [cursor=pointer]:
          - /url: /
          - img "Medora Healthcare" [ref=e24]
        - generic [ref=e25]:
          - generic [ref=e26]: Don't have an account?
          - link "Sign Up" [ref=e27] [cursor=pointer]:
            - /url: /signup
      - generic [ref=e31]: Welcome Back
      - heading "Sign in to your account" [level=1] [ref=e34]
      - paragraph [ref=e35]: Access your Medora account to continue your healthcare journey.
      - generic [ref=e36]:
        - generic [ref=e37]:
          - generic [ref=e38]: Email Address
          - textbox "Email Address" [ref=e40]: e2e.doctor2@medora.test
        - generic [ref=e41]:
          - generic [ref=e42]: Password
          - generic [ref=e43]:
            - textbox "Password" [ref=e44]: E2ePatient!2345
            - button "Show password" [ref=e46] [cursor=pointer]
        - generic [ref=e50]:
          - generic [ref=e51] [cursor=pointer]:
            - checkbox "Keep me signed in" [checked] [ref=e52]
            - text: Keep me signed in
          - button "Forgot password?" [ref=e56] [cursor=pointer]
        - alert [ref=e57]:
          - paragraph [ref=e60]: Too many login attempts. Please wait 15 minutes before trying again.
        - button "Sign In" [ref=e61] [cursor=pointer]
        - generic [ref=e65]: OR
        - button "Continue with Google" [ref=e69] [cursor=pointer]
        - paragraph [ref=e75]: Google sign-in is for patient accounts. Staff use their clinic password.
      - paragraph [ref=e76]:
        - text: Don't have an account?
        - link "Contact your administrator" [ref=e77] [cursor=pointer]:
          - /url: /#contact
    - generic:
      - status
  - alert [ref=e79]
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
  24  | const PATIENT_B = "bb605ff9-8b5a-4379-af46-01532f0a7c39";
  25  | const APPT_ACTIVE = "e2e00000-0000-4000-8000-000000000203";
  26  | const APPT_REVIEW = "e2e00000-0000-4000-8000-000000000204";
  27  | const APPT_WAITING = "e2e00000-0000-4000-8000-000000000202";
  28  | const APPT_CONFIRM = "e2e00000-0000-4000-8000-000000000206";
  29  | const CONSULT_REVIEW = "e2e00000-0000-4000-8000-000000000213";
  30  | 
  31  | async function signInAs(browser: Browser, email: string, landing: RegExp) {
  32  |   const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  33  |   const page = await context.newPage();
  34  |   await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  35  |   await page.waitForLoadState("networkidle").catch(() => {});
  36  |   await page.locator("#login-email").fill(email);
  37  |   await page.locator("#login-password").fill(PASSWORD);
  38  |   await page.getByRole("button", { name: /^Sign In$/i }).click();
> 39  |   await page.waitForURL(landing, { timeout: 40_000 });
      |              ^ TimeoutError: page.waitForURL: Timeout 40000ms exceeded.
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
  139 |     await page.getByRole("button", { name: "Ask Medical AI" }).click();
```