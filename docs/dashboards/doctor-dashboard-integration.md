# Doctor dashboard — integration gaps and actions

**Scope:** the 6 routes under `src/app/doctor/` that already have a `page.tsx`.
**Scope boundary:** work is limited to these pages. Controls and navigation items that display "coming soon" are excluded and left unchanged. No new pages or navigation destinations are proposed.
**Goal:** replace in-browser simulation with the database-backed clinical workflow and keep state consistent across the 6 pages.
**Status:** rich UI prototype; no doctor API client, no auth guard, and the production build currently fails type checking.

## In-scope pages

| Route | Current source | Live endpoints |
|---|---|---|
| `/doctor/dashboard` | `mock/doctorPortal.ts` | `/api/doctor/appointments`, `/consultations` (no dashboard endpoint) |
| `/doctor/appointments` | `mock/doctorSchedule.ts` | `/api/doctor/appointments` |
| `/doctor/patients` | `mock/doctorPatients.ts` | derived from `/appointments` + `/patients/:id/record` |
| `/doctor/patients/[patientId]` | `mock/doctorPatients.ts` | `/api/doctor/patients/:id/record` |
| `/doctor/consultation` | `mock/doctorPortal.ts` | `/api/doctor/consultations` |
| `/doctor/consultation/[id]` | `ConsultationWorkflowProvider` state | consultation, consent, transcript, report, proposal and follow-up endpoints |

## What is missing

| # | Gap | Affected files |
|---|---|---|
| 1 | Type errors block a production build | `ConsultationRun.tsx:153`, `useAudioRecorder.ts:177` |
| 2 | No route guard; the 6 pages are open to any visitor | `src/app/doctor/layout.tsx` |
| 3 | `src/lib/api/doctor.ts` is missing; none of the 39 endpoints is called | All 6 pages |
| 4 | Overview, schedule and patient pages use fixtures; status overrides reset on reload | `DoctorWorkspace.tsx`, `DoctorOverview.tsx`, `DoctorSchedule.tsx`, `DoctorPatients.tsx` |
| 5 | Consent, recording metadata, transcripts, 3 reports, record-update proposals and follow-ups are React memory only | `src/components/doctor/consultation/*` |
| 6 | Full patient profile uses fixture records; `?tab=labs` and patient links use fixture IDs | `FullPatientProfile.tsx`, `PatientProfileRoute.tsx` |
| 7 | No loading, error, empty or access-denied states; no clinical error-code handling | All 6 pages |
| 8 | Two existing pages lack a dedicated list endpoint (overview, patient directory) | Backend route catalogue |

## Required actions

1. Fix the two TypeScript errors (`retryProcessing` → `retryGeneration`; resolve the `Float32Array` type). Verify `npm run build` passes before wiring APIs.
2. Wrap the doctor layout in `<RouteGuard allow={["doctor"]}>`. The backend remains the authorization boundary.
3. Create `src/lib/api/doctor.ts` reusing `ApiError`, `credentials: "include"` and the CSRF helper from `src/lib/api/admin.ts`. Cover `/me`, appointments (list/start/complete), consultations, consents, recordings, transcripts and versions, transcript review, reports and versions, report review/publish, patient chart, proposals (review/apply) and follow-ups.
4. Replace `DoctorWorkspaceProvider` with server-derived appointment state. Route `startConsultation` and `completeConsultation` to `POST /api/doctor/appointments/:id/start|complete` and `/api/doctor/consultations/:id/start|complete`, then refetch so all 6 pages show the same status.
5. Replace fixtures in overview, schedule, patient directory and full profile. Build the overview from `/appointments` + `/consultations`, and the directory from distinct patients in `/appointments` enriched by `/patients/:id/record`. Re-map IDs so `?tab=labs` and `/doctor/patients/[patientId]` links still resolve.
6. Map each consultation step to its endpoint: consent → `/consents`; recording → `/recordings` (metadata only); transcript → `/transcripts`, `/transcripts/:id/versions`, `/transcript-versions/:id/review`; generation → `/consultations/:id/reports`; reports → `/reports/:id/versions`, `/report-versions/:id/review`, `/reports/:id/publish` (Report 1 only); record updates → `/proposals/:id/review` and `/apply`; follow-up → `/follow-ups/:id/accept|decline` and `/follow-ups/:id/proposals`.
7. Drive `?step=` gating from server status, not local flags. Remove demo helpers (`buildProposals`, `buildReports`, `buildTranscript`, `seedDemoTranscript`, demo timers) and their in-memory state.
8. Handle `clinical_access_denied`, `consent_required`, `consent_exists`, `transcript_not_approved`, `report_not_approved`, `publication_not_allowed` and `version_conflict`; add loading, error and empty states. Leave quick-action buttons that display "coming soon" unchanged.

## Definition of done

Build passes; the guard is enforced; all 6 existing pages load live data; a consultation survives a reload with persisted consent, approved transcript and published Report 1; no runtime `src/lib/mock/*` imports remain. "Coming soon" controls remain unchanged.

## Blocked / excluded

- No LLM, speech-to-text, OCR, audio storage or email provider is configured; agent endpoints return honest draft scaffolding and recordings store metadata only.
- Report 3 destination is unresolved (D-1) and has no publication path.
- The reschedule dialog has no doctor-owned endpoint; scheduling is staff-owned and the policy is undecided. Leave that existing dialog unchanged until approved.
- Navigation items displaying "coming soon" are not in scope.

**Reference:** `docs/FRONTEND_API_HANDOFF.md` (client conventions, endpoint catalogue, status vocabularies and error codes).
