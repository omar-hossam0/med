# Medora — Full Current Project Inventory and Workflow

> **Purpose:** a repository-grounded guide to the current web application, APIs, database design and migrations, auxiliary AI services, and end-to-end workflows.
>
> **Inventory date:** December 7, 2026.
>
> **Evidence rule:** source code and SQL migrations are the primary evidence for implemented behavior. A page, design document, migration file, or report alone does not prove that a feature is connected or that a migration has been applied to a particular developer's database. This document distinguishes repository contents from runtime/database state that has not been checked.

## 1. Project at a glance

Medora is an AI-assisted healthcare platform for patients, doctors, reception/front-desk staff, and administrators. The repository currently contains five principal technical areas:

1. **Web application:** Next.js App Router, React, TypeScript, and Tailwind CSS.
2. **Core HTTP API:** Node.js/Express with PostgreSQL access through `pg`.
3. **Database assets:** ordered PostgreSQL migrations, a DBML ERD, and supporting schema/decision documents.
4. **OCR service:** a separate Python/FastAPI application for medical document extraction.
5. **Medical RAG service:** a separate Python/FastAPI application for document ingestion, retrieval, doctor Q&A, and patient summaries.

The Next.js and Express applications can be started together by the root development script. The OCR and RAG services are separate applications with separate dependencies, configuration, and start-up steps. The historical project name **CareOS** still appears in some Python service names, contracts, and older reports.

### Repository map

| Path | Purpose |
|---|---|
| `src/app/` | Next.js routes and role-specific layouts |
| `src/components/` | Shared and role-specific UI |
| `src/lib/` | API clients, auth/theme state, adapters, domain logic, and mock data |
| `public/` | Brand/UI images, medical demo images, and frontend audit service-worker helpers |
| `Backend/` | Express API, PostgreSQL services, middleware, scripts, and tests |
| `database/` | DBML, SQL migrations, and schema documentation |
| `Medora-ocr-service/` | OCR FastAPI service, extraction pipeline, static demo UI, and tests |
| `midecalRag/` | Medical RAG FastAPI service, Qdrant/embedding/LLM pipeline, evaluation, and tests |
| `scripts/` | Root dev launcher, frontend visual/theme checks, and capture scripts |
| `docs/` | API handoffs, architecture decisions, patient account docs, and UI evidence |

Generated build folders, dependency folders, local databases, and environment-variable values are intentionally not treated as source documentation.

## 2. Technology and local operation

Versions below are those declared in the repository manifests or project README; the installed runtime on a developer machine was not independently checked.

| Area | Declared/current project choices |
|---|---|
| Frontend | Next.js `14.2.15`, React `18.3`, TypeScript `5.6`, Tailwind CSS `3.4` |
| UI dependencies | Lucide React, Motion, locally bundled Inter font |
| Core API | Node.js, Express `5`, CommonJS, `pg`, argon2, cookie-parser |
| Database | PostgreSQL; default database name `medora_db` |
| OCR | Python, FastAPI, pdfplumber/pypdfium2, Pillow, OpenCV processing, Tesseract, optional Gemini Vision |
| Medical RAG | Python, FastAPI, Qdrant, FastEmbed, SQLAlchemy/SQLite manifest, OpenRouter with optional Gemini fallback paths |
| Identity integrations | Password authentication and a Google/Firebase authentication path |

The README specifies Node.js 22.x, npm 10.x, and PostgreSQL 18 as the development prerequisites.

### Root and Backend commands

```powershell
npm install
npm --prefix Backend install
npm run dev
npm run dev:frontend
npm run dev:backend
npm run build
npm run lint
```

- `npm run dev` starts the Express API on port `5000` and Next.js on port `3000`.
- `next.config.mjs` rewrites browser `/api/*` calls to `http://localhost:5000/api/*`.
- The API reads database settings from environment variables, defaulting to `localhost:5432` and `medora_db`.
- The root README describes creating a local database, running a connection check, applying migrations, and creating the first Admin interactively. Do not run migration, baseline, seed, purge, or Admin-bootstrap commands against a populated/shared database without explicit authorization and a verified target.
- The OCR and Medical RAG READMEs both use port `8000` as a default. Configure different ports if running both services simultaneously.
- Service keys and database credentials belong in local environment files. No secret values are included in this guide.

Backend scripts declared in `Backend/package.json`:

| Command | Purpose |
|---|---|
| `npm --prefix Backend run dev` | Run Express using nodemon |
| `npm --prefix Backend run db:test` | Test PostgreSQL connection |
| `npm --prefix Backend run db:migrate` | Apply pending migrations |
| `npm --prefix Backend run db:baseline -- <versions>` | Record verified existing schema versions without executing migration SQL |
| `npm --prefix Backend run db:validate` | Validate DBML |
| `npm --prefix Backend run bootstrap:admin` | Interactively provision the first Admin |
| `npm --prefix Backend run db:seed:demo -- --confirm` | Opt-in demo workforce data with local/production safety checks |
| `npm --prefix Backend run db:seed:availability` | Seed availability fixtures |
| `npm --prefix Backend run db:purge:fixtures` | Purge test fixtures; destructive, confirm target before use |
| `npm --prefix Backend run mail:test -- <address>` | Send a test email |
| `npm --prefix Backend test` | Main Backend test selection |
| `npm --prefix Backend run test:all` | Main tests plus reception suite |
| `npm --prefix Backend run test:offline` | Unit and RBAC tests without DB |
| `npm --prefix Backend run test:db` | DB-backed suites |
| `npm --prefix Backend run test:unit` / `test:rbac` / `test:reception` | Focused suite |
| `npm --prefix Backend run test:new` | Current set of newer focused suites |
| `npm --prefix Backend run test:schema` | Schema/trigger checks against a configured DB |

## 3. Frontend inventory

### 3.1 Current App Router pages

The current `src/app/**/page.tsx` inventory contains **43 page files**:

| Route | Page / purpose |
|---|---|
| `/` | Main landing page |
| `/ar` | Arabic-language route |
| `/login` | Sign-in |
| `/signup` | Patient self-registration |
| `/activate` | Invitation/account activation |
| `/verify-email` | Email verification |
| `/admin/dashboard` | Admin overview |
| `/admin/ai-monitoring` | AI/operational monitoring |
| `/admin/departments` | Department and service management |
| `/admin/doctors-staff` | Doctor/staff directory |
| `/admin/doctors-staff/doctors/[id]` | Doctor detail |
| `/admin/doctors-staff/staff/[id]` | Staff detail |
| `/admin/users` | User management |
| `/admin/users/new` | Admin user creation |
| `/doctor/dashboard` | Doctor overview |
| `/doctor/appointments` | Doctor schedule/appointments |
| `/doctor/consultation` | Consultation workspace entry/list |
| `/doctor/consultation/[id]` | One consultation workflow |
| `/doctor/patients` | Doctor's patient directory |
| `/doctor/patients/[patientId]` | Doctor's patient chart/profile |
| `/doctor/waiting-queue` | Waiting queue |
| `/doctor/medical-ai` | Medical AI workspace |
| `/patient/dashboard` | Patient overview |
| `/patient/appointments` | Patient appointments and booking |
| `/patient/my-doctors` | Doctor directory/care team |
| `/patient/medical-records` | Medical-record feed |
| `/patient/lab-results` | Lab result list |
| `/patient/lab-results/[id]` | One lab result |
| `/patient/prescriptions` | Prescription list |
| `/patient/prescriptions/[id]` | One prescription |
| `/patient/profile` | Patient profile |
| `/patient/settings` | Patient settings |
| `/receptionist` | Reception workspace entry |
| `/receptionist/overview` | Front-desk overview |
| `/receptionist/appointments` | Front-desk appointment operations |
| `/receptionist/appointments/[id]` | Appointment details |
| `/receptionist/patients` | Patient directory |
| `/receptionist/patients/[id]` | Patient details |
| `/receptionist/patients/[id]/edit` | Patient demographic editing |
| `/receptionist/waiting-queue` | Front-desk waiting queue |
| `/receptionist/profile` | Receptionist profile |
| `/receptionist/settings` | Receptionist settings |
| `/workspace` | Generic/older workspace route; not a substitute for the current receptionist pages |

`[id]` and `[patientId]` are dynamic route parameters, not literal IDs.

### 3.2 Shared frontend foundations

- `src/app/layout.tsx` provides global metadata, the local Inter font, root styling, the auth context, and the theme provider.
- Role-specific layouts exist for Admin, Doctor, Patient, and Receptionist.
- `AuthProvider` obtains the signed-in user from `/api/auth/me`, exposes refresh/logout operations, and stores the current user in React context.
- The theme provider uses the global `data-theme` attribute; light mode is the default and dark mode is `data-theme="dark"`. Tailwind colors are mapped to shared CSS variables in `src/app/globals.css` and `tailwind.config.ts`.
- Shared component areas include `admin`, `auth`, `ar`, `doctor`, `landing`, `layout`, `motion`, `patient`, `receptionist`, `theme`, `transitions`, and `ui`.
- Admin UI covers dashboard/KPIs/charts, monitoring drawers/tables, department CRUD and assignments, user-management forms, and doctor/staff directory/detail views.
- Doctor UI includes dashboard, schedule/calendar, patient chart, consultation workflow steps, consent/recording/transcript/report/review panels, waiting queue, and Medical AI chat/evidence panels.
- Patient UI includes dashboard, appointments/booking/reschedule/cancel flows, doctor directory, lab results/trends, medical-record categories, prescriptions, profile, and settings/security surfaces.
- Receptionist UI includes overview, appointment list/details/booking wizard, patient directory/details/edit/register flows, waiting queue, profile, and settings.
- Landing and shared shell components include navigation, footer, marketing sections, transitions, and motion utilities.

### 3.3 API clients, adapters, and live/mock boundaries

Shared clients under `src/lib/api/`:

- `admin.ts` — common request/error handling and core Admin/auth calls.
- `adminExtra.ts` — Admin dashboard, AI monitoring, and department extensions.
- `doctor.ts` — Doctor workspace and clinical workflow calls.
- `patient.ts` — Patient, notification, appointment, and clinical-portal calls.
- `staff.ts` — Receptionist/front-desk calls.

Other frontend libraries include:

- `src/lib/auth-context.tsx`, `src/lib/firebase/`, `src/lib/theme.ts`, `src/lib/role-home.ts`
- `src/lib/admin/`, `src/lib/doctor/`, `src/lib/patient/`, `src/lib/receptionist/`, and `src/lib/consultation/` for UI types, hooks, adapters, selectors, and state mapping
- `src/lib/audio/useAudioRecorder.ts` for browser audio-capture behavior
- `src/lib/mock/` and `src/lib/medical-ai/mock-data.ts` for fixture data
- general helpers for formatting, icons, class-name composition, constants, and CSV.

The frontend API convention documented in `docs/FRONTEND_API_HANDOFF.md` uses relative `/api/...` URLs, `credentials: "include"`, a readable `medora_csrf` cookie echoed as `x-csrf-token` for mutations, snake_case request bodies, camelCase response data, and a structured API error envelope.

**Integration is mixed rather than all-or-nothing:**

| Area | Evidence in current code | Boundary to keep in mind |
|---|---|---|
| Admin dashboard, departments, AI monitoring, users, and directory | API clients and feature providers exist and are used by Admin components/pages | Check individual feature states; some shared mock modules still exist |
| Doctor consultation workflow | Doctor API client and workflow provider are present | The internal agent routes accept worker output; they do not imply an LLM is configured in the Node Backend |
| Doctor Medical AI | UI exists and components import `src/lib/medical-ai/mock-data.ts` | Treat as fixture-driven UI unless a specific API connection is verified |
| Receptionist | `staffApi` is used by receptionist hooks; adapters map live response objects into UI types | Older handoff documentation saying there was no staff UI is stale; receptionist pages/components now exist |
| Patient | `PatientDataProvider`, `patientApi`, adapters, and page-level API calls exist | Some features/components still use mocks; e.g. prescription detail combines an API call with mock imports |

The browser's route guard is a user-experience measure, not an authorization boundary. Server-side role, permission, and record-level checks are authoritative.

## 4. Core Backend (Express API)

### 4.1 Code organization

| Folder/file | Responsibility |
|---|---|
| `Backend/server.js` | Express app, CORS policy, body/cookie middleware, router mounting, health root, centralized errors |
| `Backend/config/db.js` | PostgreSQL connection pool and environment configuration |
| `Backend/routes/` | Auth, Admin, Patient, Doctor, Staff, notification, reference, and internal-agent routers |
| `Backend/controllers/` | HTTP handlers for auth/security, Admin, Doctor, Patient, Staff, notifications, reference, and agents |
| `Backend/services/` | SQL-backed business workflows and transaction handling |
| `Backend/middleware/` | Authentication, role/permission checks, CSRF, service-token auth, rate limiting, error handling |
| `Backend/utils/` | Input validation, SQL helpers, serializers, display/time helpers, workspace helpers, and HTTP errors |
| `Backend/scripts/` | Migration/baseline/bootstrap, seed, mail-test, DB-probe, fixture-purge, and DBML-validation tools |
| `Backend/tests/` | Unit, RBAC, auth, Admin, Patient, scheduling, clinical, Doctor workspace, reference, reception, and schema tests |

Current API router files are `adminExtensionRoutes.js`, `adminRoutes.js`, `authRoutes.js`, `doctorRoutes.js`, `internalAgentRoutes.js`, `notificationRoutes.js`, `patientRoutes.js`, `referenceRoutes.js`, and `staffRoutes.js`.

Current controller files are `accountSecurityController.js`, `adminDirectoryController.js`, `adminExtensionController.js`, `adminReferenceController.js`, `adminUsersController.js`, `authController.js`, `doctorController.js`, `internalAgentController.js`, `notificationController.js`, `patientController.js`, `referenceController.js`, and `staffController.js`.

Current service files are `accessService.js`, `accountSecurityService.js`, `adminAiMonitoringService.js`, `adminDashboardService.js`, `adminDepartmentsService.js`, `adminDirectoryService.js`, `adminReferenceService.js`, `adminUsersService.js`, `agentService.js`, `auditService.js`, `authService.js`, `clinicalReviewService.js`, `consultationService.js`, `consultationWorkflowService.js`, `doctorDashboardService.js`, `doctorDirectory.js`, `doctorPatientsService.js`, `doctorService.js`, `emailService.js`, `emailVerificationService.js`, `followUpService.js`, `invitationService.js`, `medicalRecordService.js`, `notificationService.js`, `patientClinicalService.js`, `patientService.js`, `referenceService.js`, `schedulingService.js`, `staffFollowUpService.js`, `staffPatientsService.js`, `staffSchedulingService.js`, and `staffService.js`.

Supporting files include:

- Config: `config/db.js`, `config/firebase.js`.
- Middleware: `middleware/auth.js`, `csrf.js`, `errorHandler.js`, `rateLimiter.js`, and `serviceAuth.js`.
- Utilities: `clinicalSerializers.js`, `controllerHelpers.js`, `dbHelpers.js`, `displayTime.js`, `doctorWorkspace.js`, `httpError.js`, `patientSerializers.js`, `serializers.js`, and `validators.js`.
- Scripts: `baseline.js`, `bootstrap-admin.js`, `migrate.js`, `probe-patient-writes.js`, `purge-test-fixtures.js`, `seed-availability.js`, `seed-demo-workforce.js`, `send-test-email.js`, and `validate-dbml.js`.
- Tests: `accountSecurity.test.js`, `admin.test.js`, `adminExtensions.test.js`, `auth.test.js`, `clinical.test.js`, `doctorWorkspace.test.js`, `patient.test.js`, `rbac.test.js`, `reception.test.js`, `reference.test.js`, `scheduling.test.js`, `schema-v2.test.js`, and `unit.test.js`.

`Backend/routes-inventory.js` is also present as a route inventory helper. Service modules cover authentication/account security; access and audit; invitations and email verification; Admin users, directories, dashboard, departments, AI monitoring, and reference administration; Patient and clinical data; Doctor workspace/dashboard/patients; scheduling and consultations; follow-ups; medical records; notifications; Staff patients/scheduling/follow-ups; reference knowledge; and internal agent execution.

### 4.2 Authentication, authorization, and request conventions

- The browser session is an HttpOnly `medora_session` cookie. The database stores a token hash, not the raw session token.
- `GET /` on the Express server returns a simple API-running status object.
- Mutating browser requests are CSRF-protected using `medora_csrf` and `x-csrf-token`.
- Human roles seeded by the schema are `patient`, `doctor`, `receptionist`, and `admin`; `staff` is also accepted by selected staff guards.
- Role checks are supplemented by named permissions and record-specific access, including care relationships for clinical data.
- The API applies input validation, parameterized SQL, transaction boundaries, audit records, and rate limits on sensitive operations.
- Doctor/staff provisioning is invitation/activation based; public registration is for patient accounts.
- There is a dedicated interactive Admin-bootstrap script; it is not a public API route.
- Internal agents authenticate with a service token and idempotency keys, not browser cookies.

### 4.3 Core API route inventory

Unless stated otherwise, every route below is mounted under `/api`. HTTP verbs are shown explicitly. Dynamic identifiers use `:id`.

#### Auth and account security — `/api/auth`

- `POST /register`, `/login`, `/google`, `/verify-email`, `/verification/resend`, `/activate`
- `GET /me`, `/security`, `/sessions`
- `POST /logout`, `/password/change`, `/logout-all`
- `DELETE /sessions/:id`

#### Admin — `/api/admin`

- Users: `GET /users`, `/users/:id`; `POST /users`; `PATCH /users/:id`, `/users/:id/status`; `POST /users/:id/invitations`
- Doctor/staff directory: `GET /doctors-staff`, `/doctors-staff/:id`; `PATCH /doctors-staff/:id`; `POST /doctors-staff/:id/verification`
- Setup/reference data: `GET /reference-data`
- Admin extension: `GET /dashboard`
- AI monitoring: `GET /ai/reports`, `/ai/summary`, `/ai/daily-series`, `/ai/doctors/ranking`, `/ai/health`, `/ai/activities`, `/ai/reports/:id/events`
- Departments: `GET /departments`; `POST /departments`; `PATCH /departments/:id`; `PUT /departments/:id/doctors`, `/departments/:id/services`
- Protected role-check/demo endpoints are `GET /api/admin/check` and `GET /api/patient/check`.

#### Patient — `/api/patient`

- Profile: `GET/PATCH /profile`
- Doctors/departments/dashboard: `GET /doctors`, `/doctors/:id`, `/departments`, `/dashboard`
- Availability and appointments: `GET /availability/slots`, `/appointments`, `/appointments/:id`, `/appointments/:id/timeline`; `POST /appointments`, `/appointments/:id/reschedule`, `/appointments/:id/cancel`
- Medical data: `GET /medical-records`, `/medical-records/:type/:id`, `/lab-results`, `/lab-results/:id`, `/prescriptions`, `/prescriptions/:id`, `/medications`
- Approved/disclosed clinical content: `GET /reports`, `/reports/:id`, `/transcripts/:id`
- Follow-up and proposal selection: `GET /follow-ups`; `POST /appointment-proposals/:id/select`

#### Doctor — `/api/doctor`

- Own profile/dashboard/directory: `GET/PATCH /me`; `GET /dashboard`, `/patients`
- Availability/time off: `GET/POST /availability`; `PATCH /availability/:id`; `POST /time-off`; `DELETE /time-off/:id`
- Appointments: `GET /appointments`; `POST /appointments/:id/start`, `/appointments/:id/complete`
- Consultations: `GET /consultations`, `/consultations/:id`, `/consultations/:id/workflow`; `POST /consultations/:id/start`, `/consultations/:id/complete`
- Consent/recording: `POST /consultations/:id/consents`, `/consultations/:id/consents/:consentId/revoke`, `/consultations/:id/recordings`; `PATCH /consultations/:id/recordings/:recordingId`
- Transcripts: `GET /consultations/:id/transcripts`, `/transcripts/:id`; `POST /transcripts`, `/transcripts/:id/versions`, `/transcript-versions/:id/review`
- Reports: `GET /consultations/:id/reports`, `/reports/:id`, `/reports/:id/versions/:versionId`; `POST /reports/:id/versions`, `/report-versions/:id/review`, `/reports/:id/publish`, `/reports/:id/withdraw`
- Patient chart and proposals: `GET /patients/:id/proposals`, `/patients/:id/record`, `/proposals/:id`; `POST /patients/:id/record-entries`, `/proposals/:id/review`, `/proposals/:id/apply`
- Follow-ups: `GET /patients/:id/follow-ups`; `POST /follow-ups/:id/accept`, `/follow-ups/:id/decline`, `/follow-ups/:id/proposals`

#### Reception/front-desk staff — `/api/staff`

- Own profile/dashboard: `GET /me`, `/dashboard`
- Patients: `GET /patients`, `/patients/:id`, `/patients/:id/appointments`; `POST /patients`, `/patients/:id/invitations`; `PATCH /patients/:id`
- Appointments: `GET /appointments`, `/appointments/:id`; `POST /appointments`; `PATCH /appointments/:id/schedule`
- Status operations: `POST /appointments/:id/confirm`, `/appointments/:id/check-in`, `/appointments/:id/wait`, `/appointments/:id/start`, `/appointments/:id/complete`, `/appointments/:id/no-show`, `/appointments/:id/reschedule`, `/appointments/:id/cancel`
- Notes: `GET/POST /appointments/:id/notes`; `PATCH /appointments/:id/notes`
- Doctors/slots: `GET /doctors`, `/availability/slots`
- Follow-ups: `GET /follow-ups`; `POST /appointment-proposals/:id/book`
- The `start` and `complete` appointment transitions also accept a Doctor session; other front-desk endpoints use staff/reception permissions.

#### Notifications — `/api/notifications`

- `GET /`, `GET /unread-count`, `PATCH /:id/read`

#### Reference knowledge and Backend RAG — `/api/reference`

- Documents: `GET /documents`, `/documents/:id`; `POST /documents`, `/versions`
- Version lifecycle: `POST /versions/:id/extraction`, `/versions/:id/quality-review`, `/versions/:id/approve`, `/versions/:id/index`; `GET /versions/:id/chunks`
- RAG queries/threads: `POST /rag/query`; `GET /rag/queries/:id`, `/rag/conversations`, `/rag/conversations/:id`
- Admin registers reference sources; extraction/indexing use service authentication; doctors query RAG. Patient-scoped queries require care access.

#### Internal AI agent callbacks — `/api/internal/agents`

- `POST /transcription`, `/reports`, `/profile-organization`, `/follow-up-scheduling`, `/extraction`
- Service-token protected and designed for idempotent worker calls. Missing service configuration fails closed.

### 4.4 API and data behavior

- API requests use snake_case body fields and return camelCase UI-shaped objects in the documented contracts.
- Appointment and clinical workflows use explicit status transitions and version checks to detect stale updates/concurrency.
- Patient clinical reads expose only authorized content; staff-only internal appointment notes are not returned to patients.
- The Admin dashboard/monitoring API is intended for operational metrics; it does not grant Admin blanket access to private clinical content.
- API errors have stable codes and structured messages; details vary by route/service.

## 5. PostgreSQL database and schema assets

### 5.1 What is and is not verified

The repository currently contains **20 numbered SQL migration files** and a DBML ERD. No developer's live PostgreSQL instance or `schema_migrations` history was inspected for this guide. Developers have separate local databases; a migration file existing in Git does not prove it has been run locally.

There are material source/documentation discrepancies:

1. `database/medora.dbml` defines **51 tables**, while its header still describes 43 tables and says the schema ends at migration 014.
2. `database/migrations/016_patient_account.sql` explicitly says **PREPARED — NOT APPLIED**, but the migration runner discovers SQL files from the migrations directory. Its database state must be checked before running the runner.
3. Migrations 016 and 018 contain their own `BEGIN`/`COMMIT` statements, while `Backend/scripts/migrate.js` also wraps each migration and its history insert in a transaction. Verify this interaction before executing migrations.
4. Older architecture/data-dictionary reports describe earlier schema states (for example 42 tables or migration 013). They are historical context, not proof of the current physical database.
5. The canonical DBML includes fields/tables that may correspond to migrations with unresolved application state. Match DBML, SQL files, and the target database's `schema_migrations` before schema work.

### 5.2 Migration runner behavior

`Backend/scripts/migrate.js` and its helper:

- discover and order migration files from `database/migrations/`;
- create/use `schema_migrations` to track versions and checksums;
- serialize migration runners with a PostgreSQL advisory lock;
- skip versions already recorded and reject a changed checksum;
- run SQL and migration-history recording transactionally, stopping on failure.

Use the separate baseline procedure only for a verified pre-existing schema with no history. Never edit an applied migration or use reset/drop/replay operations as a shortcut.

### 5.3 Migration inventory

| Version/file | Main schema change |
|---|---|
| `001_identity_access.sql` | Users, roles, permissions, role assignments, sessions, and initial RBAC seeds |
| `002_single_admin_enforcement.sql` | Database enforcement for at most one Admin account |
| `003_patient_doctor_profiles.sql` | Patient/Doctor profiles and specialties |
| `004_admin_workforce.sql` | Clinic locations, departments, staff profiles, and related profile fields |
| `005_admin_account_lifecycle.sql` | Invitations, notifications, audit/security event tables |
| `006_audit_logs_unification.sql` | Unified audit trail, append-only enforcement, and audit/timeline read views |
| `007_scheduling_core.sql` | Doctor availability/time off, appointments, and care relationships |
| `008_consultations_transcripts.sql` | Consultations, consents, recordings, transcripts/versions, and agent execution records |
| `009_agent_reports.sql` | Medical reports/versions, record-update proposals, approval/publication invariants |
| `010_followups_proposals.sql` | Follow-ups and appointment proposals |
| `011_medical_records.sql` | Conditions, medications, allergies, history entries, test orders, and results |
| `012_reference_knowledge.sql` | Reference documents/versions/chunks, RAG queries, citations |
| `013_audit_identity_reference.sql` | Preserve immutable audit contents while allowing identity anonymization and one-time security-event resolution |
| `014_department_management.sql` | Department display metadata, doctor department assignment, and department services |
| `015_rag_conversations.sql` | Patient and conversation references on RAG queries; reference-vs-patient-record citation shape |
| `016_patient_account.sql` | Avatar fields, emergency contact, preferences, email changes, TOTP/MFA tables; file declares itself prepared/not applied |
| `017_firebase_auth.sql` | Firebase UID and authentication-provider fields on users |
| `018_email_verification.sql` | Hashed one-time email-verification tokens and verification backfill |
| `019_session_activity.sql` | Session `last_used_at` tracking and related indexes |
| `020_reception_operations.sql` | Patient code/address, appointment visit type/room/waiting state, append-only appointment notes, receptionist permissions |

### 5.4 All table names in the current DBML

These are the **51 definitions in `database/medora.dbml`**, not a claim that all 51 exist in every live database:

- **Identity, access, and accounts (12):** `users`, `roles`, `user_roles`, `permissions`, `role_permissions`, `sessions`, `user_invitations`, `email_verification_tokens`, `email_change_requests`, `auth_challenges`, `mfa_credentials`, `mfa_recovery_codes`.
- **Profiles/workforce/organization (9):** `patient_profiles`, `patient_preferences`, `patient_emergency_contacts`, `doctor_profiles`, `staff_profiles`, `specialties`, `departments`, `department_services`, `clinic_locations`.
- **Migration/system/audit (3):** `schema_migrations`, `notifications`, `audit_logs`.
- **Scheduling and care access (5):** `care_relationships`, `doctor_availability`, `doctor_time_off`, `appointments`, `appointment_notes`.
- **Consultations, AI executions, reports, and review (9):** `consultations`, `consultation_consents`, `consultation_recordings`, `transcripts`, `transcript_versions`, `agent_executions`, `medical_reports`, `report_versions`, `record_update_proposals`.
- **Follow-up and proposed booking (2):** `follow_ups`, `appointment_proposals`.
- **Longitudinal patient record (6):** `medical_conditions`, `patient_medications`, `patient_allergies`, `medical_history_entries`, `test_orders`, `test_results`.
- **Reference knowledge and RAG (5):** `reference_documents`, `reference_document_versions`, `reference_chunks`, `rag_queries`, `rag_citations`.

Design invariants represented in the migrations/DBML include:

- One shared `users.id` identity for all human roles; profiles are linked to that identity rather than separate auth systems.
- Clinical data is separate from demographic profile fields.
- Appointment `consultation_type` means channel (`in_person`/`online`); `visit_type` means purpose/type of visit.
- Appointment status transitions and required scheduled/confirmed timestamps are guarded by database checks and service logic.
- `doctor_user_id` (or `ordered_by_doctor_user_id` on test orders) is the user identity reference, not a separate `doctor_id` identity.
- Transcript/report versions preserve source, reviewer, decision, and publication links; doctor approval is distinct from AI generation.
- Record-update proposals retain provenance and are reviewed/applied rather than silently overwriting historical clinical facts.
- Audit logs and front-desk appointment notes are append-only in their intended content; migrations allow only narrowly defined resolution/anonymization cases.
- Reference knowledge and patient-specific records are separate data domains. `015` adds patient-scoped RAG query/citation semantics but does not create a separate conversation table.
- Historical consolidation in migrations/DBML moves former `appointment_status_history`, `security_events`, transcript/report approval records, report delivery, and extraction-job concepts into audit, version, report, and agent-execution structures.

### 5.5 Database documentation in the repository

- `database/medora.dbml` — canonical ERD content (its header count/status is stale).
- `database/medora.dbdiagram` — diagram/layout companion.
- `database/DATABASE_ARCHITECTURE_V2.md`, `SCHEMA_ARCHITECTURE.md`, and `SCHEMA_DATA_DICTIONARY.md` — schema explanations, some superseded by later migrations.
- `Data dump files/database/MEDORA_FINAL_INTEGRATION_REPORT.md`, `PREFLIGHT_REPORT_V2.md`, and `TEAMMATE_UPGRADE_GUIDE.md` — integration/preflight/team handoff documents. These do not replace the live migration history.

## 6. End-to-end workflows

### 6.1 Patient registration and sign-in

1. A patient registers through `/signup`; the public API assigns the patient role server-side.
2. The email-verification workflow issues a one-time token and verifies it through `/api/auth/verify-email`; resend is also available.
3. Sign-in supports password credentials and a Google/Firebase path. A user session is returned in a cookie.
4. The frontend auth provider restores the current session from `/api/auth/me`.
5. Doctors and reception staff are provisioned by Admin and activated through invitations; they do not use patient public sign-up.
6. Account-security endpoints include password change, session listing/revocation, and logout-all.

The schema file 016 includes MFA-related tables, but the currently inspected `authRoutes.js` does not expose MFA enrolment/challenge endpoints. Treat the database definitions and delivered user-facing MFA flow as separate until confirmed elsewhere.

### 6.2 Patient booking and front-desk operations

1. A patient browses verified/active doctors and obtains authoritative appointment slots from the API.
2. Patient booking creates a request, subject to the backend booking policy and slot checks.
3. Reception staff can register/search patients, create/schedule/confirm appointments, check patients in, move them to `waiting`, reschedule/cancel, mark no-shows, and add operational notes.
4. The Doctor sees the assigned schedule and can start/complete permitted appointment transitions; the Doctor does not own day-to-day booking administration.
5. Mutations use server-side validation, role/permission checks, CSRF protection, and version/status checks. The backend persists status history/audit context.
6. A follow-up recommendation is not a booked appointment. The patient may select a proposal; staff books it after the backend revalidates the proposed time.

### 6.3 Consultation, transcripts, reports, and clinical record

1. The Doctor opens an authorized consultation and records required consent before recording.
2. Recording metadata and transcript records/versions are associated with the consultation. Audio storage is represented by external storage keys, not assumed to be PostgreSQL blobs.
3. The transcript begins as a draft; a Doctor reviews/approves a specific version.
4. Internal Agent 1 can register a transcription result and create report scaffolding. The Node Backend does not configure an LLM provider; worker/model output is supplied to the service, or the result remains honest draft scaffolding.
5. A report version is tied to its source transcript version. Doctor review gates publication; AI generation does not approve or publish clinical reports.
6. Report 1 is the patient-facing approved/released content. Report 2 supplies structured profile/record proposals for Agent 2. The purpose/recipient/storage of Report 3 remains unresolved in project decisions and must not be invented.
7. Agent 2 can propose record changes; Doctor review/application and provenance keep the clinical record auditable.
8. Agent 3 supports follow-up recommendations and proposed slots. Recommendation, selected slot, and booked appointment remain separate workflow states.
9. Patients receive only approved/published authorized reports and related clinical data.

### 6.4 OCR and the two RAG implementations

1. OCR receives an image/PDF and returns an `OcrOutput` (`raw_text`, lines, detected document type, extracted date). The extraction pipeline handles digital PDF text, scanned pages/images, preprocessing, local Tesseract, and optional Gemini Vision.
2. OCR can validate the `/rag/ingest` contract itself or forward a validated request to `RAG_INGEST_URL` if configured.
3. The Python `midecalRag` service records an ingestion manifest, chunks/embeds content, indexes it in Qdrant, and later retrieves relevant evidence for `/rag/ask` or `/rag/patient-summary`.
4. Separately, the Express Backend has `/api/reference` and a `referenceService` that manages approved reference-document lifecycle and performs lexical retrieval over approved chunks, returning verbatim evidence/citations rather than generating a clinical conclusion.
5. These are **two distinct RAG paths**. The repository contains contracts and services, but that does not prove the Express reference workflow, OCR service, Python RAG service, and frontend Medical AI page are all wired together in a running environment.
6. Reference medical literature is distinct from patient-specific documents and records. Any patient-scoped retrieval needs the relevant care-access authorization and appropriate provenance.

### 6.5 Admin operations

Admin can manage/provision users, invite staff/doctors, maintain the workforce directory and departments/services, and view operational dashboard/AI metrics. Admin status alone does not grant access to private clinical records or Doctor-only clinical approvals.

## 7. Auxiliary Python services

### 7.1 `Medora-ocr-service/`

**Application and modules**

- `run.py` starts the FastAPI application.
- `app/main.py` defines endpoints, API-key behavior, error responses, and the static demo page.
- `app/schemas.py` defines OCR and ingest request/response contracts.
- `app/config.py` loads service configuration.
- `app/services/ocr_engine.py` orchestrates extraction; `preprocessor.py` prepares scans; `classifier.py` detects document type; `date_extractor.py` extracts dates; `text_cleaner.py` cleans/orders output.
- `static/index.html` is the browser test UI; `tests/test_contract.py` covers the service contract.
- `Dockerfile`, `requirements.txt`, and README support standalone setup/container use.

**HTTP interface**

- `GET /health` — service/config capability summary.
- `POST /ocr/extract` — multipart upload and optional OCR engine override (`auto`, `tesseract`, `gemini`).
- `POST /rag/ingest` — validates the RAG ingest contract; returns accepted/processing or forwards to configured upstream.
- `GET /` — static tester UI; `/static` is mounted when present.

API-key enforcement uses `X-API-Key` when configured; `/rag/ingest` requires a key even when no configured key is present. Inputs are size-limited; errors include invalid request, empty extraction, oversized content, unauthorized, and upstream failure cases.

The README's local start sequence creates a Python virtual environment, installs `requirements.txt`, configures a local `.env`, and runs `python run.py`; Tesseract must be installed separately for local OCR. Gemini Vision is optional. Its unit/contract command is `python -m pytest -v`.

### 7.2 `midecalRag/`

**Application and modules**

- `app/main.py` builds the FastAPI app, request-ID middleware, safe request logging, error handlers, lifespan recovery, embedder warm-up, Qdrant collection check, and `/ui`.
- `app/api/` contains auth dependencies, rate limits, health, and RAG routes.
- `app/schemas/` contains API contracts/errors/summary response models.
- `app/db/` contains the SQLAlchemy manifest model and operations. The default manifest store is SQLite (`rag_manifest.db`); vector content is in Qdrant.
- `app/services/` covers ingestion, normalization, document-type chunking, embeddings, vector storage, retrieval, query analysis/expansion, generation, summaries, history, verification, de-identification, audit, evaluation, and reindexing.
- `app/services/llm/` contains provider abstractions/factory and OpenRouter/Gemini adapters.
- `static/index.html` provides a local developer test console.
- `data/`, `eval/`, `scripts/`, and `tests/phase_0..phase_9/` contain synthetic evaluation data, phase verification scripts, and test suites.
- Key supporting documents include `README.md`, `PROGRESS.md`, `RAG_CONTRACT_DUMP.md`, `RAG_DETAILS.md`, and `docs/BACKEND_SECURITY_CHECKLIST.md`.

**HTTP interface**

- `GET /health` — unauthenticated health/readiness details.
- `POST /rag/ingest` — authenticated, asynchronous document ingestion.
- `POST /rag/ask` — authenticated doctor question answered from retrieved patient documents, with sources.
- `POST /rag/patient-summary` — authenticated evidence-backed patient summary/doctor brief.
- `/ui` — static developer test UI; calls still require the API key.

The service uses Qdrant, multilingual dense and sparse embeddings, a local SQLite manifest/audit record, and LLM providers controlled by configuration. Current config declares OpenRouter as primary and allows Gemini fallback paths for query expansion and generation when configured; older plan/README text has provider-history differences, so the active `app/config.py` is the more current source. Repository documentation also records privacy/evaluation caveats: external LLM processing may receive patient text, and the de-identification scrubber does not currently remove names. Do not use real patient data without an approved privacy/security decision.

The RAG service's README/PROGRESS report a passing 238-test suite and evaluation results from November 2026. These are reported project results, not tests rerun while preparing this guide.

The documented local launch is `python -m app.main` or Uvicorn, with required RAG/Qdrant/provider settings supplied locally. `docker-compose.yml` provides the documented local Qdrant fallback. The service also includes `scripts/reindex.py`, `scripts/evaluate_rag.py`, `scripts/dump_chunks.py`, and per-phase verification scripts; evaluation reports and the golden dataset are project artifacts, not live patient data.

## 8. Test and validation tooling

| Area | Available checks |
|---|---|
| Frontend | `npm run build`, `npm run lint`; `node scripts/verify-frontend.mjs`; `node scripts/audit-theme.mjs` |
| Core Backend | `npm --prefix Backend run test:offline`, `test:unit`, `test:rbac`, `test:db`, `test:schema`, `test:reception`, and `npm --prefix Backend test` |
| OCR service | `python -m pytest -v` from `Medora-ocr-service/` |
| Medical RAG | pytest suites and `scripts/verify_phase_0.py` through `verify_phase_9.py`; evaluation/reindex scripts |
| Database connectivity | `npm --prefix Backend run db:test` |

Some frontend audits require the app to be running and write screenshots/artifacts to ignored output folders. Database-backed Backend suites require an explicitly configured disposable test database; do not point them at a shared or production database.

No build, lint, test suite, or live database verification was run as part of this documentation-only update.

## 9. Project documentation index

Repository documentation includes implementation summaries, setup guides, design decisions, visual audit reports, and handoffs. Some reports are historical and conflict with later code/migrations; check dates and prefer current source when they disagree.

- **Project/setup and current-state material:** `README.md`, `Data dump files/PROJECT_CURRENT_STATE_REPORT.md`, `MEDORA_SESSION_SUMMARY.mb`, `Data dump files/HANDOFF_FOR_OMAR.md`, `Data dump files/UNCOMMITTED_CHANGES.md`, `AGENTS.md`.
- **Backend/API:** `Data dump files/BACKEND_IMPLEMENTATION_OVERVIEW.md`, `Data dump files/BACKEND_COMPLETION_AUDIT.md`, `BACKEND_ENDPOINT_IMPLEMENTATION_GUIDE.md`, `Data dump files/ADMIN_BACKEND_INTEGRATION_PLAN.md`.
- **Frontend:** `Data dump files/FRONTEND_IMPLEMENTATION_OVERVIEW.md`, `Data dump files/FRONTEND_CHANGES_FOR_OMAR.md`, `Data dump files/FRONTEND_TABLE_AND_LAYOUT_FIX_REPORT.md`, `PatientJourney.md`.
- **Patient:** `Data dump files/PATIENT_BACKEND_IMPLEMENTATION_REPORT.md`, `Data dump files/PATIENT_FINAL_INTEGRATION_REPORT.md`, `Data dump files/PATIENT_FRONTEND_INTEGRATION_REPORT.md`, `Data dump files/PATIENT_PROFILE_SETTINGS_IMPLEMENTATION_REPORT.md`.
- **Reception:** `Data dump files/RECEPTIONIST_APPOINTMENTS_IMPLEMENTATION_REPORT.md`, `Data dump files/RECEPTIONIST_BACKEND_EXECUTION_PLAN.md`, `Data dump files/RECEPTIONIST_BACKEND_IMPLEMENTATION_REPORT.md`, `Data dump files/RECEPTIONIST_OVERVIEW_IMPLEMENTATION_REPORT.md`, `Data dump files/RECEPTIONIST_PROFILE_SETTINGS_REPORT.md`, `Data dump files/RECEPTIONIST_REMAINING_WORK.md`, `Data dump files/RECEPTIONIST_UI_VISUAL_CORRECTION_REPORT.md`, `Data dump files/WAITING_QUEUE_IMPLEMENTATION_REPORT.md`.
- **Doctor and Medical AI:** `Data dump files/DOCTOR_DASHBOARD_CONSOLIDATION_REPORT.md`, `Data dump files/DOCTOR_HERO_REFINEMENT_REPORT.md`, `Data dump files/MEDICAL_AI_ASSISTANT_FRONTEND_REPORT.md`.
- **Theme/visual audits:** `Data dump files/DARK_MODE_HOVER_AND_ACCENT_FIX_REPORT.md`, `Data dump files/DARK_MODE_READABILITY_AUDIT_REPORT.md`, `Data dump files/GLOBAL_DARK_MODE_VISUAL_REFINEMENT_REPORT.md`, `GLOBAL_FRONTEND_BUG_FIX_REPORT.md`.
- **Authentication and decisions:** `EMAIL_VERIFICATION_SETUP.md`, `FIREBASE_GOOGLE_AUTH_SETUP.md`, `PHASE2_003_DECISIONS.md`, `Admin.md`.
- **Other project notes:** `Data dump files/m.md`, `MEDORA_SESSION_SUMMARY.mb`.
- **API/design docs under `docs/`:** `API_DECISIONS.md`, `FRONTEND_API_HANDOFF.md`, `PATIENT_API_HANDOFF.md`, `PATIENT_FRONTEND_API_MAPPING.md`, `PATIENT_ACCOUNT_SECURITY.md`, `LANDING_MOTION_AND_DIALOGS.md`.
- **Database docs:** see `database/` files listed in section 5.5.

## 10. Known gaps, conflicts, and items to confirm

1. **Migration state:** inspect the target database's `schema_migrations`, especially for migration 016; do not infer applied state from Git.
2. **Transaction behavior:** review explicit transaction markers in migrations 016/018 against the runner's outer transaction before using it.
3. **ERD/document drift:** reconcile the DBML header's 43-table/014 claim and older V2/data-dictionary claims with the 51 table definitions and migrations through 020.
4. **Frontend integration:** verify each screen's live-vs-fixture source, especially Patient subpages, Doctor Medical AI, and any feature with remaining mock modules.
5. **AI/agent integration:** the Node agent service is an idempotent callback/workflow layer, not a configured LLM runtime. Confirm which external worker supplies model outputs.
6. **RAG integration:** the Express lexical reference workflow and Python Qdrant/LLM service are distinct. Verify actual service URLs, credentials, data flow, and authorization at deployment time.
7. **Privacy:** approve external-LLM handling, retention, logging, patient-name de-identification, and OCR provider use before processing real patient records.
8. **Report 3:** its purpose, recipient, and storage destination remain unresolved in project guidance.
9. **MFA:** migration 016 contains MFA tables, but no MFA endpoints were found in the inspected auth router; confirm implementation status before describing MFA as a working product feature.
10. **Runtime verification:** actual local DB contents, environment configuration, migrations applied, and all test/build results remain unverified by this documentation task.

This guide aims to cover the current application and service surface visible in the repository. It is not a guarantee that every listed screen is production-ready, every external dependency is configured, or every SQL migration is present in any specific live database.
