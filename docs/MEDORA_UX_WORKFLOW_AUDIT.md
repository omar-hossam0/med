# Medora — UX, Workflow and Full-Stack Audit

Date: 2026-12-20 · Revision audited: `861a7fe` (+ the changes described in `MEDORA_UX_IMPLEMENTATION_REPORT.md`)
Method: source inspection, route inventory, runtime probes, backend test suites.

> Scope note: this is an **expert inspection + automated-test audit**, not a human usability study.
> No user-participant scores are claimed.

---

## 1. Executive summary

- The application is structurally mature: 44 App Router pages, role dashboards, a unified Medical
  Records workspace, a doctor patient chart with a Medical AI shortcut, a consent-gated OCR/RAG
  pipeline, and an appointment lifecycle with proposals and follow-ups.
- The audit found **one genuine P1 UX gap** that was fixed in this pass: `/patient/my-doctors` was
  titled "My Doctors" but showed the full doctor directory, with no way to see the patient's actual
  care team. Fixed with **Find a Doctor / My Doctors** tabs (see implementation report).
- Several capabilities requested in the brief are **already implemented** (verified in source):
  legacy `/patient/prescriptions` and `/patient/lab-results` redirect into Medical Records tabs;
  the doctor patient chart already links to Medical AI with the patient preselected
  (`FullPatientProfile.tsx` → `/doctor/medical-ai?patient=<id>`); Medical AI already honours
  `?patient=`; document processing states already have patient-facing labels.
- **Environment blockers** prevented full runtime/E2E verification in this session: Docker Desktop
  could not be started (service stopped, GUI launch exits), and no browser-automation framework is
  installed. See `MEDORA_E2E_TEST_REPORT.md` for the exact status of every scenario.

---

## 2. Repository state

| Item | Value |
|---|---|
| Git revision | `861a7fe` "Add Docker deployment guide and service configurations" + uncommitted changes (3 files) |
| Frontend | Next.js 14.2.15, React, TypeScript, Tailwind |
| Backend | Node 22.23.4, Express, `pg`, PostgreSQL 18.6 (host `medora_v1`) |
| Python services | OCR (FastAPI + Tesseract), RAG (FastAPI + FastEmbed + Qdrant Cloud), Scheduler (FastAPI + LangGraph), Agent One (FastAPI) |
| Database (host) | `medora_v1` — 56 tables, 29 migrations, 14 users |
| Docker stack | **not running** — Docker Desktop daemon unavailable this session |
| Disposable test DB | `medora_test_ux` created on host PostgreSQL, 28 migrations applied, synthetic admin bootstrapped |

---

## 3. Frontend route inventory (44 pages)

| Area | Routes |
|---|---|
| Public/auth | `/`, `/ar`, `/login`, `/signup`, `/activate`, `/verify-email` |
| Patient | `/patient/dashboard`, `/patient/appointments`, `/patient/my-doctors`, `/patient/medical-records`, `/patient/prescriptions` (legacy → redirect), `/patient/prescriptions/[id]`, `/patient/lab-results` (legacy → redirect), `/patient/lab-results/[id]`, `/patient/profile`, `/patient/settings` |
| Doctor | `/doctor/dashboard`, `/doctor/appointments`, `/doctor/availability`, `/doctor/waiting-queue`, `/doctor/patients`, `/doctor/patients/[patientId]`, `/doctor/consultation`, `/doctor/consultation/[id]`, `/doctor/medical-ai` |
| Receptionist | `/receptionist`, `/receptionist/overview`, `/receptionist/appointments`, `/receptionist/appointments/[id]`, `/receptionist/patients`, `/receptionist/patients/[id]`, `/receptionist/patients/[id]/edit`, `/receptionist/waiting-queue`, `/receptionist/profile`, `/receptionist/settings` |
| Admin | `/admin/dashboard`, `/admin/ai-monitoring`, `/admin/departments`, `/admin/doctors-staff`, `/admin/doctors-staff/doctors/[id]`, `/admin/doctors-staff/staff/[id]`, `/admin/users`, `/admin/users/new` |
| Legacy | `/workspace` |

All 44 pages compile in a production build (`next build`, exit 0).

---

## 4. Workflow maps (as implemented)

```text
Patient: register → dashboard → Find a Doctor (directory) → book (specialty/doctor → visit info →
         time or flexible request → review → submit) → appointment status (requested / confirmed /
         proposal) → cancel / reschedule
Doctor:  dashboard → appointments / waiting queue → patient chart (records, documents, Ask Medical AI,
         Start Consultation) → consultation (consent → record → transcript → reports → publish)
Receptionist: overview → pending requests → confirm / reschedule / cancel → check-in → waiting queue
Admin:   dashboard → users / doctors-staff / departments → AI monitoring
```

Care relationships are created server-side in `schedulingService`, `staffSchedulingService` and
`followUpService` (on confirmation/check-in/follow-up), not on registration — preserved.

---

## 5. Issue register

| Issue ID | Role | Route | Problem | Evidence | Severity | Proposed correction | Final status |
|---|---|---|---|---|---|---|---|
| UX-001 | Patient | `/patient/my-doctors` | Page titled "My Doctors" showed the full doctor directory; no view of the patient's actual care team | `DoctorDirectory.tsx` heading "My Doctors"; `MyDoctorsModule.tsx` only called `patientApi.listDoctors()`; no care-team usage in the module | **P1 (UX/workflow)** | Add "Find a Doctor" / "My Doctors" tabs; My Doctors reads `dashboard.careTeam`; empty state explains how a doctor is added and links to Find a Doctor | **Fixed** |
| UX-002 | Patient | `/patient/my-doctors` | Directory heading "My Doctors" did not match the page purpose | `DoctorDirectory.tsx:210` | P2 | Rename heading/subtitle to "Find a Doctor" | **Fixed** |
| UX-003 | Patient | sidebar | "Messages" and "Billing & Payments" are `onComingSoon` placeholders with no route | `PatientSidebar.tsx:43-47` | P3 | Keep as explicit "coming soon" items or hide; product decision pending | **Open (documented)** |
| UX-004 | Patient | `/patient/medical-records` | Document rows do not open from a URL deep link (`?document=<id>`) | `UploadedDocumentsList.tsx` has no `useSearchParams` | P2 | Add deep-link support if notifications start linking to documents | **Open** |
| UX-005 | Doctor | `/doctor/patients` | Patient directory is derived from appointments/consultations, so a doctor sees a patient only after a booking exists | `doctorPatientsService.js` queries `appointments`/`consultations` | — (by design) | No change; documented as existing policy | **Verified (not a defect)** |
| UX-006 | Doctor | patient chart | Contextual Medical AI shortcut | `FullPatientProfile.tsx` → `/doctor/medical-ai?patient=<id>`; `MedicalAIWorkspace.tsx` reads `?patient=` | — | Already implemented | **Verified** |
| UX-007 | Patient | legacy routes | `/patient/prescriptions`, `/patient/lab-results` must not 404 | both pages `redirect("/patient/medical-records?tab=…")` | — | Already implemented | **Verified** |
| UX-008 | All | OCR/RAG | Document states must not expose raw backend names | `UploadedDocumentsList.tsx` `STATUS_LABEL` maps `ocr_pending → "Processing document"`, `rag_indexed → "Ready"` etc. | — | Already implemented | **Verified** |
| OPS-001 | All | scheduler | `POST /schedule` returns 502 `provider_error`; Groq rejects the configured key (401 `invalid_api_key`) | earlier runtime check (see `MEDORA_DOCKERIZATION_REPORT.md` addendum) | Blocker (external) | Valid `GROQ_API_KEY` required | **Blocked (credential)** |
| OPS-002 | Doctor | reports | Report generation disabled — no `REPORT_PROVIDER_*`, `AGENT_DISPATCH_ENABLED=false` | `Backend/services/reportDispatch.js`; compose profile `workers` | Blocker (external) | Provider configuration required | **Blocked (configuration)** |
| OPS-003 | Doctor | transcription | Agent One runs but `REMOTE_STT_URL` is empty → transcription blocked | `STT_and_Agent1/stt_pipeline/app/config.py` | Blocker (external) | Configure `REMOTE_STT_URL` or local STT extras | **Blocked (configuration)** |
| ENV-001 | — | Docker | Docker Desktop daemon not running; service cannot be started from this session | `docker info` → pipe not found; `Start-Service` access denied; GUI launch exits | Blocker (environment) | Start Docker Desktop manually | **Blocked** |
| TST-001 | — | — | No frontend unit/e2e test framework in the repository | root `package.json` scripts: dev, build, start, lint only; no Playwright/Cypress in `node_modules` | P2 (quality) | Introduce Playwright in a follow-up | **Open** |
| TST-002 | — | backend DB tests | `npm run test:db` fails on a fresh DB until an admin exists, and parallel file execution causes one cross-file interference failure | `/tmp/testdb3.log` → "An admin account is required…"; `appointmentQueue.test.js` passed 10/10 when run alone | P3 (test harness) | Document bootstrap step; run with `--test-concurrency=1` | **Verified / workaround applied** |

---

## 6. Baseline verification results (this session)

| Check | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | exit 0 |
| Lint | `npx next lint --dir src` | ✔ No ESLint warnings or errors |
| Production build | `NEXT_DIST_DIR=.next-ux-build npx next build` | exit 0, compiled successfully |
| Backend offline tests | `npm run test:offline` | 238 pass / 0 fail |
| Backend DB tests (isolated `medora_test_ux`, serial) | `node --test --test-concurrency=1 …` | 131 tests, 129 pass, 0 fail |

---

## 7. Implementation priorities

| Priority | Item | Status |
|---|---|---|
| P0 | Broken routes / primary actions / authorization defects | None found in this pass |
| P1 | My Doctors vs Find a Doctor | **Done** |
| P2 | Document deep links, sidebar placeholders | Open (documented) |
| P2 | Frontend/e2e test framework | Open (recommended) |
| P3 | Test-harness ergonomics | Documented |
