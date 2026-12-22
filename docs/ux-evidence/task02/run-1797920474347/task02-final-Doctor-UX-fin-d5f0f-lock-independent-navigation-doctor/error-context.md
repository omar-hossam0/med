# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task02-final.spec.ts >> Doctor UX final checks >> FINAL-AI-ASYNC — a pending Medical AI request does not block independent navigation
- Location: e2e\doctor\task02-final.spec.ts:206:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('heading', { name: 'E2E Patient', exact: true })
Expected: visible
Timeout: 12000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('heading', { name: 'E2E Patient', exact: true }) with timeout 12000ms
  - waiting for getByRole('heading', { name: 'E2E Patient', exact: true })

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
- alert: Patient — Medora
```

# Test source

```ts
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
> 230 |     await expect(page.getByRole("heading", { name: "E2E Patient", exact: true })).toBeVisible();
      |                                                                                   ^ Error: expect(locator).toBeVisible() failed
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
  246 |     await page.goto(`/doctor/consultation/${APPT_REVIEW}?step=reports`);
  247 |     const draftCard = page.locator("article", { hasText: "Structured Clinical Profile" }).first();
  248 |     await expect(draftCard).toBeVisible();
  249 |     await draftCard.getByRole("button", { name: "Review" }).click();
  250 | 
  251 |     const dialog = page.getByRole("dialog");
  252 |     await expect(dialog).toBeVisible();
  253 |     await dialog.getByRole("button", { name: /Approve Report/ }).click();
  254 |     await expect(dialog.getByText("The report action was not saved")).toBeVisible();
  255 |     await expect(dialog.getByText(/could not be saved right now/)).toBeVisible();
  256 |     await expect(dialog).toBeVisible();
  257 |     await page.keyboard.press("Escape");
  258 |     await expect(page.getByRole("dialog")).toHaveCount(0);
  259 |     await page.unroute("**/api/doctor/report-versions/*/review");
  260 | 
  261 |     // 2. A failed generation request leaves the button retryable.
  262 |     let attempts = 0;
  263 |     await page.route("**/api/doctor/transcript-versions/*/regenerate", (route) => {
  264 |       attempts += 1;
  265 |       if (attempts === 1) {
  266 |         return route.fulfill({
  267 |           status: 503,
  268 |           contentType: "application/json",
  269 |           body: JSON.stringify({
  270 |             code: "dispatch_paused",
  271 |             message: "Report generation is not configured in this deployment.",
  272 |           }),
  273 |         });
  274 |       }
  275 |       return route.fulfill({
  276 |         status: 202,
  277 |         contentType: "application/json",
  278 |         body: JSON.stringify({ queued: true, duplicate: false }),
  279 |       });
  280 |     });
  281 | 
  282 |     await page.goto(`/doctor/consultation/${APPT_FINAL_GEN}?step=reports`);
  283 |     await expect(page.getByRole("button", { name: "Generate reports" })).toBeEnabled();
  284 |     await page.getByRole("button", { name: "Generate reports" }).click();
  285 |     await expect(page.getByText("Report generation could not be started")).toBeVisible();
  286 |     await expect(page.getByText(/not configured in this deployment/)).toBeVisible();
  287 |     await expect(page.getByRole("button", { name: "Generate reports" })).toBeEnabled();
  288 | 
  289 |     await page.getByRole("button", { name: "Generate reports" }).click();
  290 |     await expect(page.getByText("Generation requested")).toBeVisible();
  291 |     await expect(page.getByRole("button", { name: "Requested" })).toBeDisabled();
  292 |     expect(attempts).toBe(2);
  293 |     await page.screenshot({ path: `${SHOTS}/report-generation-requested.png`, fullPage: true });
  294 |     await page.unroute("**/api/doctor/transcript-versions/*/regenerate");
  295 |   });
  296 | 
  297 |   test("FINAL-AVAILABILITY — dirty editor warns before reload and keeps the input when dismissed", async ({ page }) => {
  298 |     await page.goto("/doctor/availability");
  299 |     await expect(page.getByRole("heading", { name: "Availability" })).toBeVisible();
  300 |     await page.getByRole("button", { name: "Add window" }).click();
  301 |     const dialog = page.getByRole("dialog");
  302 |     await dialog.locator("#av-start").fill("15:00");
  303 | 
  304 |     const dialogInfo = new Promise<string>((resolve) => {
  305 |       page.once("dialog", async (browserDialog) => {
  306 |         const info = `${browserDialog.type()}|${browserDialog.message()}`;
  307 |         resolve(info);
  308 |         await browserDialog.dismiss();
  309 |       });
  310 |     });
  311 |     await page.evaluate(() => window.location.reload()).catch(() => undefined);
  312 |     expect((await dialogInfo).startsWith("beforeunload|")).toBe(true);
  313 |     await expect(dialog.locator("#av-start")).toHaveValue("15:00");
  314 |     await expect(dialog.getByText("Unsaved changes")).toBeVisible();
  315 |     await dialog.getByRole("button", { name: "Cancel" }).click();
  316 |   });
  317 | });
  318 | 
```