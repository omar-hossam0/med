# Patient dashboard — integration gaps and actions

**Scope:** the 8 routes under `src/app/patient/` that already have a `page.tsx`.
**Scope boundary:** work is limited to these pages. Controls and navigation items that display "coming soon" are excluded and left unchanged. No new pages or navigation destinations are proposed.
**Goal:** one shared, database-backed data source so a change on any existing page is visible on the others.
**Status:** all 8 pages are interactive prototypes driven by `src/lib/mock/*`; no patient API client exists.

## In-scope pages

| Route | Current source | Live endpoint |
|---|---|---|
| `/patient/dashboard` | `mock/patient.ts` | `GET /api/patient/dashboard` |
| `/patient/appointments` | `mock/appointments.ts`, `mock/doctors.ts` | `/appointments`, `/availability/slots` |
| `/patient/my-doctors` | `mock/doctors.ts` | `/doctors`, `/departments` |
| `/patient/medical-records` | `mock/medicalRecords.ts` | `/medical-records` |
| `/patient/lab-results` | `mock/labResults.ts` | `/lab-results` |
| `/patient/lab-results/[id]` | `mock/medicalRecords.ts` | `/lab-results/:id` |
| `/patient/prescriptions` | `mock/prescriptions.ts` | `/prescriptions`, `/medications` |
| `/patient/prescriptions/[id]` | `mock/prescriptions.ts` | `/prescriptions/:id` |

## What is missing

| # | Gap | Affected files |
|---|---|---|
| 1 | `src/lib/api/patient.ts` is missing; no `/api/patient/*` endpoint is consumed | All 8 pages |
| 2 | No shared patient state; a booking made on Appointments is invisible on Dashboard | `src/app/patient/layout.tsx`, `AppointmentsModule.tsx` |
| 3 | Availability, booking, reschedule and cancel use fixture slots and local state; no `version` or cancellation reason | `BookingView.tsx`, `RescheduleModal.tsx`, `CancelModal.tsx` |
| 4 | Doctor directory fixtures produce IDs unknown to the backend; `?doctor=` handoff breaks | `MyDoctorsModule.tsx`, `AppointmentsModule.tsx` |
| 5 | Records, labs and prescriptions use three separate fixture ID sets; `?visit=` links break | `MedicalRecordsModule.tsx`, `LabResultsModule.tsx`, `PrescriptionsModule.tsx` |
| 6 | Both detail routes read fixtures by ID instead of the API | `lab-results/[id]/page.tsx`, `prescriptions/[id]/page.tsx` |
| 7 | No loading, error, honest empty states, demo-label cleanup or CSRF handling on mutations | All 8 pages |
| 8 | Some existing tabs/dialogs have no backend: vitals, messages, imaging, upload, self-reported medications and reminders | `DashboardStats.tsx`, `UploadDocument.tsx`, `PrescriptionsDialogs.tsx` |

## Required actions

1. Create `src/lib/api/patient.ts`. Reuse `ApiError`, `credentials: "include"` and the CSRF helper from `src/lib/api/admin.ts`; use snake_case requests and camelCase responses.
2. Cover the endpoints used by existing pages: `/dashboard`, `/doctors`, `/doctors/:id`, `/departments`, `/availability/slots`, `/appointments` (+ detail, timeline, create, reschedule, cancel), `/medical-records`, `/medical-records/:type/:id`, `/lab-results`, `/lab-results/:id`, `/prescriptions`, `/prescriptions/:id`, `/medications`, `/reports` and `/follow-ups`.
3. Add a `PatientDataProvider` in the patient layout for the dashboard summary and appointment list; invalidate it after create, reschedule and cancel so Dashboard and Appointments agree.
4. Switch each page's data source as listed in the table above, mapping the backend response shapes to the existing view models. Keep the current JSX and interactions.
5. Replace fixture IDs with backend UUIDs and re-map the existing URL and `sessionStorage` handoffs (`?doctor=`, `?visit=`, `?tab=`, return query, scroll) so navigation between existing pages keeps working.
6. Replace local mutations with API calls. Pass `version` on reschedule/cancel, use the defined cancellation reasons, and handle `version_conflict`, `slot_taken`, `invalid_appointment_transition` and `proposal_expired`.
7. Add loading, error and empty states to all 8 pages and remove demo disclaimers from screens that now show live data. Leave "coming soon" buttons unchanged.
8. Keep existing tabs/dialogs with no backend visible but clearly non-persistent and honest (empty values, no invented records). Do not add new pages for them.

## Definition of done

All 8 existing pages load live data; a booking persists across reload and appears on Dashboard; record, lab and prescription links resolve by backend ID; no runtime `src/lib/mock/*` imports remain. Controls that display "coming soon" remain unchanged.

## Blocked / excluded

- Vitals and patient messages are blocked (D-9); imaging, documents and dedicated prescription storage are blocked (D-4, D-10, D-11). No `014_*.sql` migration exists.
- `/api/patient/dashboard` returns empty `vitals` and `patientMessages`; doctor `rating`/`reviews` return `0` and `photoUrl` returns `null`. Render these honestly.
- Prescriptions are derived from `patient_medications`; there is no separate prescription subsystem.

**Reference:** `docs/FRONTEND_API_HANDOFF.md` (client conventions, endpoint catalogue, Appendix A response shapes).
