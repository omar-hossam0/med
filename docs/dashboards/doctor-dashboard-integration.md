# Doctor dashboard — integration gaps and actions

**Scope:** the 7 routes under `src/app/doctor/` that already have a `page.tsx`.
**Scope boundary:** work is limited to these pages. Controls and navigation items that display "coming soon" are excluded and left unchanged. No new pages or navigation destinations are proposed.
**Goal:** replace in-browser simulation with the database-backed clinical workflow and keep state consistent across the 7 pages.
**Status:** **backend complete** and **frontend wired** for the consultation workflow. Live: guard, dashboard, My Schedule, patient directory, patient profile, quick-profile overlay and the consultation step workflow. The Medical AI Assistant is **fixture-driven again by request** (its RAG endpoints remain implemented and tested but the page does not call them). Report generation, Report 3 and follow-up creation remain deliberately unavailable and say so.

## Route inventory

The sidebar shows **5 destinations**; the remaining 2 routes are detail views reached from inside a page. Counting nav items therefore undercounts the surface.

| # | Route | Reached from |
|---|---|---|
| 1 | `/doctor/dashboard` | Sidebar — Overview |
| 2 | `/doctor/appointments` | Sidebar — My Schedule |
| 3 | `/doctor/patients` | Sidebar — Patients |
| 4 | `/doctor/consultation` | Sidebar — Consultation Workspace |
| 5 | `/doctor/medical-ai` | Sidebar — Medical AI Assistant |
| 6 | `/doctor/patients/[patientId]` | Patient row in `/doctor/patients` |
| 7 | `/doctor/consultation/[id]` | Start/resume in `/doctor/consultation` |

## In-scope pages

| Route | Current source | Live endpoints |
|---|---|---|
| `/doctor/dashboard` | `mock/doctorPortal.ts` | `/api/doctor/appointments`, `/consultations` (no dashboard endpoint) |
| `/doctor/appointments` | `mock/doctorSchedule.ts` | `/api/doctor/appointments` |
| `/doctor/patients` | `mock/doctorPatients.ts` | derived from `/appointments` + `/patients/:id/record` |
| `/doctor/patients/[patientId]` | `mock/doctorPatients.ts` | `/api/doctor/patients/:id/record` |
| `/doctor/consultation` | `mock/doctorPortal.ts` | `/api/doctor/consultations` |
| `/doctor/consultation/[id]` | server workflow snapshot | `GET /api/doctor/consultations/:id/workflow` plus every consent, recording, transcript, report, proposal and follow-up mutation |
| `/doctor/medical-ai` | `lib/medical-ai/mock-data.ts` (restored) | none from the page; the RAG endpoints exist but are not called |

## Backend status — complete

Every page now has an endpoint. Added for this dashboard:

| Endpoint | Serves |
|---|---|
| `GET /api/doctor/dashboard` | Overview: doctor identity, `counts`, `todayAppointments`, `statusSplit`, `pendingTasks`, `nextAppointment`, `recentPatients` — one round trip, one consistent instant |
| `GET /api/doctor/patients` | Directory: one row per patient plus `stats`, `filters.conditions`, `lastDepartment`, search (`?q=`) and pagination |
| `GET /api/doctor/consultations/:id/workflow` | One snapshot for the six-step workspace: consultation, consents, recording metadata, transcript with versions, reports with versions, proposals, follow-ups and the derived gates |
| `POST /api/reference/rag/query` | Now accepts `patient_id` / `conversation_id`; cites patient-record excerpts alongside reference chunks |
| `GET /api/reference/rag/conversations` | Threads for one patient (`?patient_id=`), newest first |
| `GET /api/reference/rag/conversations/:id` | Replays a thread's messages with their citations |

Behaviour worth knowing:

- **Patient reference, not MRN.** No MRN column exists. The API returns `reference` (`PT-7F3A9C`) derived from the patient UUID — stable, non-sequential, carrying no clinical meaning. The UI should render it in the MRN slot and not present it as a medical record number.
- **`Arrived` is never produced.** The schema stores only `checked_in`, which maps to `Waiting`. `Arrived` has no persisted source, so it is never invented.
- **Directory scope** = patients with a non-cancelled appointment or consultation with this doctor. That is the same rule `hasCareAccess` uses, so every listed row is openable.
- **Counters are derived, never padded.** `pendingReports` = this doctor's reports in `draft`/`in_review`; `followUps` = open follow-ups due within 7 days; `waitingPatients` = `checked_in` today.
- **Both new routes are role-only.** The permission catalogue has no overview or patient-directory permission, and each query is already scoped to `actorId`.
- **RAG evidence is structured only** — conditions, medications, allergies and lab results. Transcript text and report bodies are never used, and a patient-scoped question writes a `clinical.record_accessed` audit event.
- **Migration 015 also fixes a pre-existing bug**: `rag_queries.answer_status` was `varchar(20)` but `insufficient_evidence` is 21 characters, so every honest "no evidence" answer failed with `22001`. Widened to `varchar(32)`.

## Frontend wiring — done

| Surface | Implementation |
|---|---|
| Shared client | `src/lib/api/doctor.ts` — reuses `request`/`ApiError` from `admin.ts`, so session cookie, `medora_csrf` and the error envelope behave identically |
| Adapters | `src/lib/doctor/adapters.ts` maps API payloads onto the existing UI types, so no presentational component had to be rewritten |
| Guard | `src/app/doctor/layout.tsx` wrapped in `<RouteGuard allow={["doctor"]}>` |
| Workspace state | `DoctorWorkspaceProvider` fetches `GET /api/doctor/dashboard`; exposes `counts`, `statusSplit`, `pendingTasks`, `recentPatients`, today's `appointments`, a `patients` map, `status`/`error`/`reload`. Start/complete call the API then refetch |
| Overview | Reads the provider; local `formatClock`/`isConsultationEligible` replaced the fixture helpers; `TodaySchedule` and `RecentPatientsCard` take data as props |
| My Schedule | `GET /api/doctor/appointments` (limit 200) adapted per clinic timezone; patient names now come from the API |
| Patient directory | `GET /api/doctor/patients` — rows, stats and condition filters |
| Patient profile | `GET /api/doctor/patients/:id/record` via `chartToRecord`; loading and access-denied states; server metadata no longer reads the record |
| Quick profile | Fetches the chart by id, with loading/error states |
| Consultation workflow | `ConsultationWorkflowProvider` loads the workflow snapshot; consent, recording metadata, transcript authoring/approval, report review/publish, proposal review/apply and follow-up accept/decline call their own endpoints then reload |
| Medical AI | **Restored to the fixture dataset by request.** The page reads `lib/medical-ai/mock-data.ts` again; `POST /api/reference/rag/query` and the conversation reads remain implemented and tested but are not called from this page. |

Behaviour worth knowing:

- **`mrn` is the derived `PT-XXXXXX` reference**, not a medical record number.
- **Age and gender are honest.** A missing date of birth renders "Age not recorded"; an unset gender renders "Not recorded". The age filter no longer excludes patients with no recorded age.
- **Appointment patient identity is opt-in on the backend** (`includePatient`), so patient-facing appointment payloads keep their original shape.
- **Unavailable by design:** report generation, Report 3 and follow-up creation have no provider configured. Each surface says "not available yet"; none simulates progress. Report 1/2 review and publication, proposal review/apply and follow-up accept/decline work whenever a worker has created the rows.
- **Recording:** the microphone is real (`useAudioRecorder`) but only metadata is persisted; the UI states that the audio is not uploaded and is lost on reload.



## What is missing

The table below is the remaining **frontend** work. Items 1, 2, 3, 6 and 8 are closed.

| # | Gap | Affected files | State |
|---|---|---|---|
| 1 | Type errors block a production build | `useAudioRecorder.ts:177` — fixed (`Float32Array<ArrayBuffer>`); `tsc --noEmit` and `next build` both pass | **done** |
| 2 | No route guard; the 7 pages are open to any visitor | `src/app/doctor/layout.tsx` | **done** |
| 3 | `src/lib/api/doctor.ts` is missing; none of the doctor endpoints is called | `src/lib/api/doctor.ts` created; overview, schedule, directory, profile, RAG wired | **done** |
| 4 | Overview, schedule and patient pages use fixtures; status overrides reset on reload | `DoctorWorkspace.tsx`, `DoctorOverview.tsx`, `DoctorSchedule.tsx`, `DoctorPatients.tsx` | **done** |
| 5 | Consent, recording metadata, transcripts, 3 reports, record-update proposals and follow-ups are React memory only | `src/components/doctor/consultation/*` | **done** — server snapshot + per-step mutations; generation, Report 3 and follow-up creation stay unavailable |
| 6 | Full patient profile uses fixture records; `?tab=labs` and patient links use fixture IDs | `FullPatientProfile.tsx` now loads the chart | **done** |
| 7 | No loading, error, empty or access-denied states; no clinical error-code handling | Overview, schedule, directory, profile, quick profile, consultation, medical AI | **done** for the consultation and medical AI surfaces; the remaining pages keep their existing states |
| 8 | Two existing pages lack a dedicated list endpoint (overview, patient directory) | Backend route catalogue | **done** |
| 9 | Medical AI Assistant answers from `lib/medical-ai/mock-data.ts`; the RAG endpoints exist but are never called | `src/components/doctor/medical-ai/*` | **reverted by request** — the page reads the fixtures again; the backend and `doctorApi` RAG methods remain in place |

## Required actions

1. ~~Fix the TypeScript errors and verify the build.~~ **Done** — `ConsultationRun.tsx` was already correct; `useAudioRecorder.ts:177` is now typed as `Float32Array<ArrayBuffer>`. `npx tsc --noEmit` and `next build` both pass.
2. Wrap the doctor layout in `<RouteGuard allow={["doctor"]}>`. The backend remains the authorization boundary.
3. Create `src/lib/api/doctor.ts` reusing `ApiError`, `credentials: "include"` and the CSRF helper from `src/lib/api/admin.ts`. Cover `/me`, appointments (list/start/complete), consultations, consents, recordings, transcripts and versions, transcript review, reports and versions, report review/publish, patient chart, proposals (review/apply) and follow-ups.
4. Replace `DoctorWorkspaceProvider` with server-derived appointment state. Route `startConsultation` and `completeConsultation` to `POST /api/doctor/appointments/:id/start|complete` and `/api/doctor/consultations/:id/start|complete`, then refetch so all 7 pages show the same status.
5. Replace fixtures in overview, schedule, patient directory and full profile. Build the overview from `/appointments` + `/consultations`, and the directory from distinct patients in `/appointments` enriched by `/patients/:id/record`. Re-map IDs so `?tab=labs` and `/doctor/patients/[patientId]` links still resolve.
6. ~~Map each consultation step to its endpoint.~~ **Done** — consent → `/consents`; recording → `/recordings` (metadata only); transcript → `/transcripts`, `/transcripts/:id/versions`, `/transcript-versions/:id/review`; reports → `/report-versions/:id/review`, `/reports/:id/publish` (Report 1 only); record updates → `/proposals/:id/review` then `/apply`; follow-up → `/follow-ups/:id/accept|decline`. Generation has no endpoint to call and is shown as unavailable.
7. ~~Drive `?step=` gating from server status.~~ **Done** — gating comes from `GET /consultations/:id/workflow`; the demo builders, timers and in-memory store are deleted.
8. ~~Handle clinical error codes and add loading/error/empty states.~~ **Done** for the consultation surfaces; every step has an explicit empty or unavailable state.
9. ~~Wire the Medical AI Assistant.~~ **Reverted by request.** The page was wired to `POST /api/reference/rag/query`, the conversation reads and `/api/doctor/patients`, then restored to `lib/medical-ai/mock-data.ts`. The endpoints and `doctorApi` methods stay; the page no longer calls them.

## Definition of done

Build passes; the guard is enforced; the six doctor data surfaces load live data; a consultation survives a reload with persisted consent, recording metadata, transcript versions and every review decision. Report generation, Report 3 and follow-up creation display "not available yet" rather than a simulated progress indicator. The Medical AI page is fixture-driven by request. "Coming soon" controls remain unchanged.

## Blocked / excluded

- No LLM, speech-to-text, OCR, audio storage or email provider is configured; agent endpoints return honest draft scaffolding and recordings store metadata only.
- Report 3 destination is unresolved (D-1) and has no publication path.
- The reschedule dialog has no doctor-owned endpoint; scheduling is staff-owned and the policy is undecided. Leave that existing dialog unchanged until approved.
- Navigation items displaying "coming soon" are not in scope.

**Reference:** `docs/FRONTEND_API_HANDOFF.md` (client conventions, endpoint catalogue, status vocabularies and error codes).
