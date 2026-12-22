# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-final.spec.ts >> Doctor UX final checks >> FINAL-SCHEDULE-STATE — appointment search survives opening a patient and returning
- Location: e2e\doctor\task02-final.spec.ts:182:3

# Error details

```
Test timeout of 60000ms exceeded.
```

```
Error: locator.click: Test timeout of 60000ms exceeded.
Call log:
  - waiting for getByRole('menuitem', { name: 'Open patient record' })

```

# Page snapshot

```yaml
- generic [ref=e1]:
  - generic [ref=e4]:
    - complementary [ref=e5]:
      - generic [ref=e6]:
        - link "Medora Doctor Portal" [ref=e8] [cursor=pointer]:
          - /url: /doctor/dashboard
          - img "Medora Healthcare" [ref=e10]
        - navigation "Doctor navigation" [ref=e11]:
          - generic [ref=e12]:
            - paragraph [ref=e13]: Workspace
            - list [ref=e14]:
              - listitem [ref=e15]:
                - link "Overview" [ref=e16] [cursor=pointer]:
                  - /url: /doctor/dashboard
              - listitem [ref=e23]:
                - link "Appointments" [ref=e24] [cursor=pointer]:
                  - /url: ""
              - listitem [ref=e29]:
                - link "Waiting Queue" [ref=e30] [cursor=pointer]:
                  - /url: /doctor/waiting-queue
          - generic [ref=e35]:
            - paragraph [ref=e36]: Clinical
            - list [ref=e37]:
              - listitem [ref=e38]:
                - link "My Patients" [ref=e39] [cursor=pointer]:
                  - /url: /doctor/patients
              - listitem [ref=e46]:
                - link "Consultations" [ref=e47] [cursor=pointer]:
                  - /url: /doctor/consultation
              - listitem [ref=e53]:
                - link "Medical AI" [ref=e54] [cursor=pointer]:
                  - /url: /doctor/medical-ai
          - generic [ref=e66]:
            - paragraph [ref=e67]: Management
            - list [ref=e68]:
              - listitem [ref=e69]:
                - link "My Availability" [ref=e70] [cursor=pointer]:
                  - /url: /doctor/availability
    - generic [ref=e75]:
      - banner [ref=e76]:
        - generic [ref=e77]:
          - combobox "Find one of your patients by name or patient ID" [ref=e78]
          - generic [aria-hidden]: ⌘ K
        - generic [ref=e79]:
          - button "Switch to Dark Mode" [ref=e80] [cursor=pointer]
          - button "Notifications" [ref=e85] [cursor=pointer]
          - button "Dr. E2E Doctor — account menu" [ref=e89] [cursor=pointer]:
            - generic [aria-hidden] [ref=e90]: ED
            - generic [ref=e91]:
              - generic [ref=e92]: Dr. E2E Doctor
              - generic [ref=e93]: Cardiology
      - main [ref=e96]:
        - generic [ref=e97]:
          - button "AI Scheduling Reviews No recommendations awaiting review" [ref=e99] [cursor=pointer]:
            - generic [ref=e111]:
              - generic [ref=e112]: AI Scheduling Reviews
              - generic [ref=e113]: No recommendations awaiting review
          - generic [ref=e116]:
            - generic [ref=e117]:
              - generic [ref=e118]:
                - heading "Appointments" [level=1] [ref=e119]
                - paragraph [ref=e120]: Your clinic schedule, patient context and the clinical action for each visit.
              - generic [ref=e121]:
                - generic [ref=e122]: Tue, Dec 22, 2026
                - generic [ref=e125]:
                  - button "Previous day" [ref=e126] [cursor=pointer]
                  - button "Next day" [ref=e129] [cursor=pointer]
                - button "Today" [ref=e132] [cursor=pointer]
            - generic [ref=e133]:
              - generic [ref=e134]:
                - generic [ref=e135]:
                  - heading "December 2026" [level=2] [ref=e136]
                  - generic [ref=e137]:
                    - button "Previous month" [ref=e138] [cursor=pointer]
                    - button "Next month" [ref=e141] [cursor=pointer]
                - generic [ref=e144]:
                  - generic [ref=e145]: Sun
                  - generic [ref=e146]: Mon
                  - generic [ref=e147]: Tue
                  - generic [ref=e148]: Wed
                  - generic [ref=e149]: Thu
                  - generic [ref=e150]: Fri
                  - generic [ref=e151]: Sat
                - generic [ref=e152]:
                  - button "2026-12-01" [ref=e155] [cursor=pointer]: "1"
                  - button "2026-12-02" [ref=e156] [cursor=pointer]: "2"
                  - button "2026-12-03" [ref=e157] [cursor=pointer]: "3"
                  - button "2026-12-04" [ref=e158] [cursor=pointer]: "4"
                  - button "2026-12-05" [ref=e159] [cursor=pointer]: "5"
                  - button "2026-12-06" [ref=e160] [cursor=pointer]: "6"
                  - button "2026-12-07" [ref=e161] [cursor=pointer]: "7"
                  - button "2026-12-08" [ref=e162] [cursor=pointer]: "8"
                  - button "2026-12-09" [ref=e163] [cursor=pointer]: "9"
                  - button "2026-12-10" [ref=e164] [cursor=pointer]: "10"
                  - button "2026-12-11" [ref=e165] [cursor=pointer]: "11"
                  - button "2026-12-12" [ref=e166] [cursor=pointer]: "12"
                  - button "2026-12-13" [ref=e167] [cursor=pointer]: "13"
                  - button "2026-12-14" [ref=e168] [cursor=pointer]: "14"
                  - button "2026-12-15" [ref=e169] [cursor=pointer]: "15"
                  - button "2026-12-16" [ref=e170] [cursor=pointer]: "16"
                  - button "2026-12-17" [ref=e171] [cursor=pointer]: "17"
                  - button "2026-12-18" [ref=e172] [cursor=pointer]: "18"
                  - button "2026-12-19" [ref=e173] [cursor=pointer]: "19"
                  - button "2026-12-20" [ref=e174] [cursor=pointer]: "20"
                  - button "2026-12-21" [ref=e175] [cursor=pointer]: "21"
                  - button "2026-12-22" [pressed] [ref=e176] [cursor=pointer]: "22"
                  - button "2026-12-23" [ref=e177] [cursor=pointer]: "23"
                  - button "2026-12-24" [ref=e178] [cursor=pointer]: "24"
                  - button "2026-12-25" [ref=e179] [cursor=pointer]: "25"
                  - button "2026-12-26" [ref=e180] [cursor=pointer]: "26"
                  - button "2026-12-27" [ref=e181] [cursor=pointer]: "27"
                  - button "2026-12-28" [ref=e182] [cursor=pointer]: "28"
                  - button "2026-12-29" [ref=e183] [cursor=pointer]: "29"
                  - button "2026-12-30" [ref=e184] [cursor=pointer]: "30"
                  - button "2026-12-31" [ref=e185] [cursor=pointer]: "31"
              - generic [ref=e188]:
                - generic [ref=e190]:
                  - generic [ref=e191]:
                    - textbox "Search appointments" [ref=e192]:
                      - /placeholder: Search for patients, MRN, or appointment notes...
                      - text: Synthetic blood-pressure
                    - button "Clear search" [ref=e193] [cursor=pointer]
                  - button "Filters" [ref=e197] [cursor=pointer]
                - generic [ref=e199]:
                  - button "Today (1)" [pressed] [ref=e200] [cursor=pointer]
                  - button "Upcoming (0)" [ref=e202] [cursor=pointer]
                  - button "In Progress (0)" [ref=e203] [cursor=pointer]
                  - button "Completed (0)" [ref=e204] [cursor=pointer]
                  - button "Cancelled (0)" [ref=e205] [cursor=pointer]
                  - button "Follow-ups (0)" [ref=e206] [cursor=pointer]
                - generic [ref=e209]:
                  - generic [ref=e210]:
                    - checkbox "Select all appointments" [ref=e211] [cursor=pointer]
                    - generic [ref=e212]: Time
                    - generic [ref=e213]: Patient
                    - generic [ref=e214]: Visit Type
                    - generic [ref=e215]: Status
                    - generic [ref=e216]: Actions
                  - list [ref=e217]:
                    - listitem [ref=e218]:
                      - checkbox "Select E2E Patient" [ref=e219] [cursor=pointer]
                      - generic [ref=e220]: 8:09 AM
                      - 'button "E2E Patient ID: PT-AA3A10" [ref=e222] [cursor=pointer]':
                        - generic [aria-hidden] [ref=e223]: EP
                        - generic [ref=e224]:
                          - generic [ref=e225]: E2E Patient
                          - generic [ref=e226]: "ID: PT-AA3A10"
                      - generic [ref=e232]:
                        - generic [ref=e233]: Review
                        - generic [ref=e234]: Synthetic blood-pressure review
                      - generic [ref=e235]: Upcoming
                      - generic [ref=e238]:
                        - button "View" [ref=e239] [cursor=pointer]
                        - generic [ref=e240]:
                          - button "More actions" [expanded] [active] [ref=e241] [cursor=pointer]
                          - generic [ref=e246]:
                            - button "View details" [ref=e247] [cursor=pointer]
                            - button "Open patient record" [ref=e248] [cursor=pointer]
                - paragraph [ref=e249]: Appointments are read from the database. Starting or completing a consultation saves the new status to the server. Check-in, rescheduling and cancellation are handled by the reception desk.
  - alert [ref=e250]
```

# Test source

```ts
  93  |             body: JSON.stringify({
  94  |               code: "storage_unavailable",
  95  |               message: "Recording metadata could not be stored right now.",
  96  |             }),
  97  |           })
  98  |         : route.continue(),
  99  |     );
  100 |     await page.getByRole("button", { name: "Save recording metadata" }).click();
  101 |     await expect(page.getByText("Metadata was not saved")).toBeVisible();
  102 |     await expect(page.getByText(/captured audio is still in this tab/)).toBeVisible();
  103 |     await expect(page.getByRole("button", { name: "Save recording metadata" })).toBeEnabled();
  104 |     await page.unroute("**/api/doctor/consultations/*/recordings");
  105 | 
  106 |     // In-app navigation away from unsaved audio must ask first.
  107 |     let confirmMessage = "";
  108 |     page.once("dialog", async (dialog) => {
  109 |       confirmMessage = dialog.message();
  110 |       await dialog.dismiss();
  111 |     });
  112 |     await page
  113 |       .getByRole("navigation", { name: "Doctor navigation" })
  114 |       .getByRole("link", { name: "Overview" })
  115 |       .click();
  116 |     await expect(page).toHaveURL(new RegExp(`/doctor/consultation/${APPT_ACTIVE}`));
  117 |     expect(confirmMessage).toContain("recording");
  118 |     expect(confirmMessage).toContain("not been saved");
  119 |     await expect(page.getByRole("button", { name: "Save recording metadata" })).toBeVisible();
  120 | 
  121 |     // Deliberately leaving discards it; returning must not restart the mic.
  122 |     page.once("dialog", async (dialog) => dialog.accept());
  123 |     await page
  124 |       .getByRole("navigation", { name: "Doctor navigation" })
  125 |       .getByRole("link", { name: "Overview" })
  126 |       .click();
  127 |     await page.waitForURL(/\/doctor\/dashboard/);
  128 | 
  129 |     await page.goto(`/doctor/consultation/${APPT_ACTIVE}`);
  130 |     await expect(page.getByText("Consultation Recording")).toBeVisible();
  131 |     await expect(page.getByRole("button", { name: "Start Recording" })).toBeVisible();
  132 |     await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
  133 |     await expect(page.getByText("Recording…")).toHaveCount(0);
  134 |   });
  135 | 
  136 |   test("FINAL-CONTEXT — list state returns, quick search opens the right patient, switching isolates context", async ({ page }) => {
  137 |     await page.goto("/doctor/patients");
  138 |     const listSearch = page.getByPlaceholder(/Search for patients/);
  139 |     await listSearch.fill("E2E Patient C");
  140 |     await expect(page.getByText(/1 patient matching/)).toBeVisible();
  141 | 
  142 |     // Open the chart through the existing quick profile and return.
  143 |     await page.getByRole("button", { name: "View", exact: true }).filter({ visible: true }).first().click();
  144 |     await expect(page.getByRole("dialog")).toBeVisible();
  145 |     await page.getByRole("button", { name: "Open Full Profile" }).click();
  146 |     await page.waitForURL(new RegExp(`/doctor/patients/${PATIENT_C}`));
  147 |     await expect(page.getByRole("heading", { name: "E2E Patient C" })).toBeVisible();
  148 | 
  149 |     await page.getByRole("button", { name: "My Patients" }).click();
  150 |     await page.waitForURL(/\/doctor\/patients$/);
  151 |     await expect(page.getByPlaceholder(/Search for patients/)).toHaveValue("E2E Patient C");
  152 |     await expect(page.getByText(/1 patient matching/)).toBeVisible();
  153 | 
  154 |     // Topbar quick search opens the authorized patient.
  155 |     const topSearch = page.getByRole("combobox", { name: /Find one of your patients/ });
  156 |     await topSearch.fill("E2E Patient C");
  157 |     const option = page.getByRole("option").filter({ hasText: "E2E Patient C" }).first();
  158 |     await expect(option).toBeVisible();
  159 |     await option.click();
  160 |     await page.waitForURL(new RegExp(`/doctor/patients/${PATIENT_C}`));
  161 |     await expect(page.getByRole("heading", { name: "E2E Patient C" })).toBeVisible();
  162 | 
  163 |     // Switching patients resets the previous patient's tab and identity.
  164 |     await page.goto(`/doctor/patients/${PATIENT_C}?tab=history`);
  165 |     await expect(page.getByRole("tab", { name: "Medical History", exact: true })).toHaveAttribute(
  166 |       "aria-selected",
  167 |       "true",
  168 |     );
  169 |     await topSearch.fill("E2E Fourth");
  170 |     const fourth = page.getByRole("option").filter({ hasText: "E2E Fourth Patient" }).first();
  171 |     await expect(fourth).toBeVisible();
  172 |     await fourth.click();
  173 |     await page.waitForURL(new RegExp(PATIENT_D));
  174 |     await expect(page.getByRole("heading", { name: "E2E Fourth Patient" })).toBeVisible();
  175 |     await expect(page.getByRole("tab", { name: "Overview", exact: true })).toHaveAttribute(
  176 |       "aria-selected",
  177 |       "true",
  178 |     );
  179 |     await expect(page.getByRole("heading", { name: "E2E Patient C" })).toHaveCount(0);
  180 |   });
  181 | 
  182 |   test("FINAL-SCHEDULE-STATE — appointment search survives opening a patient and returning", async ({ page }) => {
  183 |     await page.goto("/doctor/appointments");
  184 |     const search = page.getByPlaceholder(/Search for patients, MRN/);
  185 |     await search.fill("Synthetic blood-pressure");
  186 |     await expect(page.getByText("Synthetic blood-pressure review").first()).toBeVisible();
  187 | 
  188 |     await page
  189 |       .getByRole("button", { name: "More actions" })
  190 |       .filter({ visible: true })
  191 |       .first()
  192 |       .click();
> 193 |     await page.getByRole("menuitem", { name: "Open patient record" }).click();
      |                                                                       ^ Error: locator.click: Test timeout of 60000ms exceeded.
  194 |     await page.waitForURL(new RegExp(`/doctor/patients/`));
  195 |     await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  196 | 
  197 |     await page
  198 |       .getByRole("navigation", { name: "Doctor navigation" })
  199 |       .getByRole("link", { name: "Appointments" })
  200 |       .click();
  201 |     await page.waitForURL(/\/doctor\/appointments/);
  202 |     await expect(page.getByPlaceholder(/Search for patients, MRN/)).toHaveValue("Synthetic blood-pressure");
  203 |     await expect(page.getByText("Synthetic blood-pressure review").first()).toBeVisible();
  204 |   });
  205 | 
  206 |   test("FINAL-MEDICAL-AI — patient context is honest and a typed question never follows another patient", async ({ page }) => {
  207 |     await page.goto(`/doctor/medical-ai?patient=${PATIENT_A}`);
  208 |     await expect(page.getByText("Back to patient record")).toBeVisible();
  209 |     await expect(page.getByText(/Age not recorded/).first()).toBeVisible();
  210 |     await expect(page.getByText(/null years/)).toHaveCount(0);
  211 |     await expect(page.getByText("Powered by RAG Technology")).toHaveCount(0);
  212 | 
  213 |     const composer = page.getByRole("textbox", { name: "Question" });
  214 |     await composer.fill("Draft question written for patient A only");
  215 |     await expect(composer).toHaveValue(/patient A only/);
  216 | 
  217 |     await page.getByRole("button", { name: "Change Patient" }).click();
  218 |     const picker = page.getByRole("dialog");
  219 |     await expect(picker).toBeVisible();
  220 |     await picker
  221 |       .locator("li", { hasText: "E2E Patient C" })
  222 |       .getByRole("button", { name: /Select Patient/ })
  223 |       .click();
  224 | 
  225 |     await expect(page).toHaveURL(new RegExp(`/doctor/medical-ai\\?patient=${PATIENT_C}`));
  226 |     await expect(page.getByText("E2E Patient C").first()).toBeVisible();
  227 |     await expect(page.getByRole("textbox", { name: "Question" })).toHaveValue("");
  228 |   });
  229 | 
  230 |   test("FINAL-AI-ASYNC — a pending Medical AI request does not block independent navigation", async ({ page }) => {
  231 |     await page.route("**/api/doctor/patients/*/rag/ask", async (route) => {
  232 |       await new Promise((resolve) => setTimeout(resolve, 2500));
  233 |       await route
  234 |         .fulfill({
  235 |           status: 503,
  236 |           contentType: "application/json",
  237 |           body: JSON.stringify({
  238 |             code: "rag_unavailable",
  239 |             message: "The Medical AI service is temporarily unavailable.",
  240 |           }),
  241 |         })
  242 |         .catch(() => undefined);
  243 |     });
  244 | 
  245 |     await page.goto(`/doctor/medical-ai?patient=${PATIENT_A}`);
  246 |     const composer = page.getByRole("textbox", { name: "Question" });
  247 |     await composer.fill("Synthetic slow question");
  248 |     await page.getByRole("button", { name: "Send question" }).click();
  249 |     await expect(page.getByText("Searching patient records…")).toBeVisible();
  250 | 
  251 |     // The patient record link stays usable while the request is still pending.
  252 |     await page.getByRole("link", { name: "Back to patient record" }).click();
  253 |     await page.waitForURL(new RegExp(`/doctor/patients/${PATIENT_A}`));
  254 |     await expect(page.getByRole("heading", { name: "E2E Patient", exact: true })).toBeVisible();
  255 |     await page.unroute("**/api/doctor/patients/*/rag/ask");
  256 |   });
  257 | 
  258 |   test("FINAL-REPORTS — review failures stay in the dialog and generation can be retried", async ({ page }) => {
  259 |     // 1. A failed report review shows the reason inside the still-open dialog.
  260 |     await page.route("**/api/doctor/report-versions/*/review", (route) =>
  261 |       route.fulfill({
  262 |         status: 503,
  263 |         contentType: "application/json",
  264 |         body: JSON.stringify({
  265 |           code: "report_review_failed",
  266 |           message: "The report review could not be saved right now.",
  267 |         }),
  268 |       }),
  269 |     );
  270 |     await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=reports`);
  271 |     const draftCard = page.locator("article", { hasText: "Structured Clinical Profile" }).first();
  272 |     await expect(draftCard).toBeVisible();
  273 |     await draftCard.getByRole("button", { name: "Review" }).click();
  274 | 
  275 |     const dialog = page.getByRole("dialog");
  276 |     await expect(dialog).toBeVisible();
  277 |     await dialog.getByRole("button", { name: /Approve Report/ }).click();
  278 |     await expect(dialog.getByText("The report action was not saved")).toBeVisible();
  279 |     await expect(dialog.getByText(/could not be saved right now/)).toBeVisible();
  280 |     await expect(dialog).toBeVisible();
  281 |     await page.keyboard.press("Escape");
  282 |     await expect(page.getByRole("dialog")).toHaveCount(0);
  283 |     await page.unroute("**/api/doctor/report-versions/*/review");
  284 | 
  285 |     // 2. A failed generation request leaves the button retryable.
  286 |     let attempts = 0;
  287 |     await page.route("**/api/doctor/transcript-versions/*/regenerate", (route) => {
  288 |       attempts += 1;
  289 |       if (attempts === 1) {
  290 |         return route.fulfill({
  291 |           status: 503,
  292 |           contentType: "application/json",
  293 |           body: JSON.stringify({
```