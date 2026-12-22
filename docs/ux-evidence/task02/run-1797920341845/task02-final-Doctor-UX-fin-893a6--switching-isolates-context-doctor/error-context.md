# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-final.spec.ts >> Doctor UX final checks >> FINAL-CONTEXT — list state returns, quick search opens the right patient, switching isolates context
- Location: e2e\doctor\task02-final.spec.ts:136:3

# Error details

```
Test timeout of 60000ms exceeded.
```

```
Error: locator.click: Test timeout of 60000ms exceeded.
Call log:
  - waiting for getByRole('button', { name: 'Open Full Profile' })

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
                  - /url: /doctor/appointments
              - listitem [ref=e28]:
                - link "Waiting Queue" [ref=e29] [cursor=pointer]:
                  - /url: /doctor/waiting-queue
          - generic [ref=e34]:
            - paragraph [ref=e35]: Clinical
            - list [ref=e36]:
              - listitem [ref=e37]:
                - link "My Patients" [ref=e38] [cursor=pointer]:
                  - /url: ""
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
        - generic [ref=e98]:
          - generic [ref=e100]:
            - heading "Patients" [level=1] [ref=e101]
            - paragraph [ref=e102]: Search, find, and manage your patients, view their clinical information, and start consultations.
          - generic [ref=e105]:
            - generic [ref=e106]:
              - textbox "Search patients" [ref=e107]:
                - /placeholder: Search for patients by name, MRN, phone, or condition...
                - text: E2E Patient C
              - button "Clear search" [ref=e108] [cursor=pointer]
            - generic [ref=e112]:
              - button "Filters" [ref=e113] [cursor=pointer]
              - button "Add Patient" [ref=e115] [cursor=pointer]
          - list [ref=e120]:
            - listitem [ref=e121]:
              - generic [ref=e128]:
                - generic [ref=e129]: "3"
                - generic [ref=e130]: Total Patients
            - listitem [ref=e131]:
              - generic [ref=e137]:
                - generic [ref=e138]: "3"
                - generic [ref=e139]: Seen This Week
            - listitem [ref=e140]:
              - generic [ref=e145]:
                - generic [ref=e146]: "0"
                - generic [ref=e147]: Follow-ups
            - listitem [ref=e148]:
              - generic [ref=e153]:
                - generic [ref=e154]: "3"
                - generic [ref=e155]: New Patients
          - generic [ref=e157]:
            - paragraph [ref=e159]: 1 patient matching
            - generic [ref=e160]:
              - generic [ref=e161]:
                - checkbox "Select all patients" [ref=e163]
                - generic [ref=e165]: Patient
                - generic [ref=e166]: Age / Gender
                - generic [ref=e167]: Primary Condition
                - generic [ref=e168]: Last Visit
                - generic [ref=e169]: Actions
              - list [ref=e170]:
                - listitem [ref=e171]:
                  - checkbox "Select E2E Patient C" [ref=e173]
                  - 'button "E2E Patient C Patient ID: PT-E2E000" [ref=e175] [cursor=pointer]':
                    - generic [aria-hidden] [ref=e176]: EP
                    - generic [ref=e177]:
                      - generic [ref=e178]: E2E Patient C
                      - generic [ref=e179]: "Patient ID: PT-E2E000"
                  - generic [ref=e180]: 35 y · Male
                  - generic [ref=e181]: Not recorded
                  - generic [ref=e182]: Dec 22, 2026
                  - generic [ref=e183]:
                    - button "View" [ref=e184] [cursor=pointer]
                    - button "More patient actions" [ref=e186] [cursor=pointer]
          - paragraph [ref=e191]: Patients with a non-cancelled appointment or consultation with you. Clinical detail opens from the patient record.
  - alert [ref=e192]
  - button "Close" [ref=e193]
  - dialog "Patient Quick Profile" [ref=e194]:
    - banner [ref=e195]:
      - generic [ref=e196]:
        - heading "Patient Quick Profile" [level=2] [ref=e197]
        - paragraph [ref=e198]: A concise patient summary to quickly review key clinical information before the consultation.
      - button "Close" [active] [ref=e199] [cursor=pointer]
    - paragraph [ref=e204]: This record could not be loaded. You may not have access to it.
```

# Test source

```ts
  45  |     // Moving between phases of the same consultation keeps the draft in memory.
  46  |     const phases = page.getByRole("navigation", { name: "Consultation phases" });
  47  |     await phases.getByRole("button", { name: /Consultation & Recording/ }).click();
  48  |     await expect(page.getByText("Consultation Recording").first()).toBeVisible();
  49  |     await phases.getByRole("button", { name: /Transcript Review/ }).click();
  50  |     await expect(page.getByRole("textbox", { name: "Consultation transcript" })).toHaveValue(draftText);
  51  |     await expect(page.getByText(/Unsaved changes/)).toBeVisible();
  52  | 
  53  |     // Leaving for the patient record and returning keeps the draft too.
  54  |     await page.getByRole("main").getByRole("link", { name: "Patient record" }).click();
  55  |     await page.waitForURL(new RegExp(`/doctor/patients/`));
  56  |     await page.goBack();
  57  |     await page.waitForURL(new RegExp(`/doctor/consultation/${APPT_ACTIVE}`));
  58  |     await expect(page.getByRole("textbox", { name: "Consultation transcript" })).toHaveValue(draftText);
  59  | 
  60  |     // A reload is the one action that discards the draft, so it must warn.
  61  |     const dialogInfo = new Promise<string>((resolve) => {
  62  |       page.once("dialog", async (dialog) => {
  63  |         const info = `${dialog.type()}|${dialog.message()}`;
  64  |         resolve(info);
  65  |         await dialog.accept();
  66  |       });
  67  |     });
  68  |     await page.reload({ waitUntil: "domcontentloaded" });
  69  |     expect((await dialogInfo).startsWith("beforeunload|")).toBe(true);
  70  | 
  71  |     // After reload the authoritative server state is restored: no transcript yet.
  72  |     await expect(page.getByText("Consultation Transcript")).toBeVisible();
  73  |     await expect(page.getByText("Not created").first()).toBeVisible();
  74  |     await expect(page.getByRole("textbox", { name: "Consultation transcript" })).toHaveValue("");
  75  |   });
  76  | 
  77  |   test("FINAL-RECORDING — failed save keeps the recording, navigation warns, no auto-restart", async ({ page }) => {
  78  |     await page.context().grantPermissions(["microphone"]);
  79  |     await page.goto(`/doctor/consultation/${APPT_ACTIVE}`);
  80  |     await expect(page.getByText("Consultation Recording")).toBeVisible();
  81  | 
  82  |     await page.getByRole("button", { name: "Start Recording" }).click();
  83  |     await expect(page.getByRole("button", { name: "Stop" })).toBeVisible({ timeout: 15_000 });
  84  |     await page.getByRole("button", { name: "Stop" }).click();
  85  |     await expect(page.getByText("Stopped — not saved")).toBeVisible();
  86  | 
  87  |     // A failed metadata save must keep the audio in the tab and allow a retry.
  88  |     await page.route("**/api/doctor/consultations/*/recordings", (route) =>
  89  |       route.request().method() === "POST"
  90  |         ? route.fulfill({
  91  |             status: 503,
  92  |             contentType: "application/json",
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
> 145 |     await page.getByRole("button", { name: "Open Full Profile" }).click();
      |                                                                   ^ Error: locator.click: Test timeout of 60000ms exceeded.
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
  182 |   test("FINAL-MEDICAL-AI — patient context is honest and a typed question never follows another patient", async ({ page }) => {
  183 |     await page.goto(`/doctor/medical-ai?patient=${PATIENT_A}`);
  184 |     await expect(page.getByText("Back to patient record")).toBeVisible();
  185 |     await expect(page.getByText(/Age not recorded/).first()).toBeVisible();
  186 |     await expect(page.getByText(/null years/)).toHaveCount(0);
  187 |     await expect(page.getByText("Powered by RAG Technology")).toHaveCount(0);
  188 | 
  189 |     const composer = page.getByRole("textbox", { name: "Question" });
  190 |     await composer.fill("Draft question written for patient A only");
  191 |     await expect(composer).toHaveValue(/patient A only/);
  192 | 
  193 |     await page.getByRole("button", { name: "Change Patient" }).click();
  194 |     const picker = page.getByRole("dialog");
  195 |     await expect(picker).toBeVisible();
  196 |     await picker
  197 |       .locator("li", { hasText: "E2E Patient C" })
  198 |       .getByRole("button", { name: /Select Patient/ })
  199 |       .click();
  200 | 
  201 |     await expect(page).toHaveURL(new RegExp(`/doctor/medical-ai\\?patient=${PATIENT_C}`));
  202 |     await expect(page.getByText("E2E Patient C").first()).toBeVisible();
  203 |     await expect(page.getByRole("textbox", { name: "Question" })).toHaveValue("");
  204 |   });
  205 | 
  206 |   test("FINAL-AI-ASYNC — a pending Medical AI request does not block independent navigation", async ({ page }) => {
  207 |     await page.route("**/api/doctor/patients/*/rag/ask", async (route) => {
  208 |       await new Promise((resolve) => setTimeout(resolve, 2500));
  209 |       await route
  210 |         .fulfill({
  211 |           status: 503,
  212 |           contentType: "application/json",
  213 |           body: JSON.stringify({
  214 |             code: "rag_unavailable",
  215 |             message: "The Medical AI service is temporarily unavailable.",
  216 |           }),
  217 |         })
  218 |         .catch(() => undefined);
  219 |     });
  220 | 
  221 |     await page.goto(`/doctor/medical-ai?patient=${PATIENT_A}`);
  222 |     const composer = page.getByRole("textbox", { name: "Question" });
  223 |     await composer.fill("Synthetic slow question");
  224 |     await page.getByRole("button", { name: "Send question" }).click();
  225 |     await expect(page.getByText("Searching patient records…")).toBeVisible();
  226 | 
  227 |     // The patient record link stays usable while the request is still pending.
  228 |     await page.getByRole("link", { name: "Back to patient record" }).click();
  229 |     await page.waitForURL(new RegExp(`/doctor/patients/${PATIENT_A}`));
  230 |     await expect(page.getByRole("heading", { name: "E2E Patient", exact: true })).toBeVisible();
  231 |     await page.unroute("**/api/doctor/patients/*/rag/ask");
  232 |   });
  233 | 
  234 |   test("FINAL-REPORTS — review failures stay in the dialog and generation can be retried", async ({ page }) => {
  235 |     // 1. A failed report review shows the reason inside the still-open dialog.
  236 |     await page.route("**/api/doctor/report-versions/*/review", (route) =>
  237 |       route.fulfill({
  238 |         status: 503,
  239 |         contentType: "application/json",
  240 |         body: JSON.stringify({
  241 |           code: "report_review_failed",
  242 |           message: "The report review could not be saved right now.",
  243 |         }),
  244 |       }),
  245 |     );
```