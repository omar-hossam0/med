# UX Task 03 — Patient appointment tracking, follow-ups and notifications

| Planning field | Details |
| --- | --- |
| Status | Implemented and verified locally, 2026-12-23 |
| Priority | High |
| Owners | Frontend + backend |
| Depends on | [Task 01](01-persistent-ai-scheduling.md), [Task 02](02-receptionist-workspace.md) |
| Related | [Task 04](04-consultation-agent1-reports.md) report release, [Task 05](05-ocr-document-review.md) upload notifications |

## 1. Objective and existing features

Let patients understand the current state of each request and what they should do next. Ensure that notifications, visits, reports and follow-up recommendations connect to the correct patient record, even after navigation or refresh. Omar's Patient UX work already provides doctor discovery, real booking, flexible requests, record navigation, user profile and patient regression tests. Keep those improvements.

At present, flexible requests are created through the ordinary appointments API and remain `requested` until reception confirms. Intermediate AI review states belong to scheduling results, so a patient can see a pending request without knowing how it is progressing. The patient topbar builds appointment and medical-report query links. Our earlier live test observed a report link changing the URL without opening the report from Medical Records, and a missing Related Visit action even though the API returned the consultation ID. Reproduce both on the current version before modifying the route logic.

## 2. Journey and presentation

| Patient step | Expected experience |
| --- | --- |
| Find doctor | Select doctor and visit type, with existing availability and identity |
| Choose booking type | Select an available time or explicitly request scheduling assistance |
| Flexible request submitted | Confirmation of request submission and a stable reference; pending progress and next expected action |
| AI proposal / doctor review | Show operational progress and who is handling the request, without displaying clinical assessment |
| Approved, awaiting reception | Indicate that the clinic is arranging final confirmation |
| Confirmed | Exact appointment date/time, timezone, location/visit type and valid next actions |
| Rejected/expired/no slot | Plain-language explanation that the clinic needs to arrange another time; prevent a misleading confirmed state |
| Visit complete | Link to the related visit and any released patient report or approved follow-up recommendation |

Show appointment and scheduling progress separately. Patient-selected slots continue the ordinary booking path. Doctor approval alone never appears as a confirmed appointment. Provide patient cancellation and rescheduling only under current rules; after request change, display the fresh request and its lineage.

## 3. Backend changes

- Extend `GET /api/patient/appointments`, `.../:id` or `.../:id/timeline` additively with a compact patient-safe scheduling progress projection for flexible requests. Derive from actual appointment state and the current valid recommendation identified by Task 01. Agree exact values with frontend (for example `request_received`, `scheduling_in_progress`, `awaiting_review`, `awaiting_confirmation`, `needs_scheduling`, `confirmed`). Include last meaningful update time and safe next-action metadata if needed. Omit urgency, red flags, model estimates and unpublished notes or proposed dates that could be mistaken for bookings.
- Reuse the existing patient ownership and `appointments.view_own` checks, appointment version and timeline. Ensure queries respect request lineage and clinic-local dates, avoid N+1 queries, and return paginated counts from the same filters. On cancel/reschedule, stale scheduling proposals are invalidated or excluded by Task 01. Old direct links show the appropriate authorized historical state or unavailable message.
- Verify that existing fixed-slot and flexible-request validation remains server enforced. A patient cannot claim a doctor approval, choose an AI proposal or bypass confirmation by modifying payloads. Guard duplicate clicks and response-loss retries. If backend idempotency keys are necessary, define request identity and replay/conflict behavior before implementing; avoid suppressing legitimate separate visits.
- Review `GET /api/patient/reports`, detail, medical-record feed/detail, and `publishedReportService`. Reuse exact approved/published Report 1 version gates. Include the existing consultation/appointment reference where authorized and supported by the related visit read model. Do not surface Report 2, Report 3, withdrawn reports, or an unrelated patient's record. Ensure no-store on sensitive reads and accurate empty/unavailable behavior.
- Reuse `GET /api/patient/follow-ups`, `POST /api/patient/appointment-proposals/:id/select` and authorized staff booking of proposals. A follow-up recommendation, selected proposed slot and booked appointment must remain distinct. Validate eligibility, clinic schedule and ownership on each transition; keep existing doctor approval semantics.
- Use existing notifications for actual booking confirmation and report release, with entity-type and entity-ID routing. Add patient notices only for meaningful changes agreed with the owner (e.g., request needs rescheduling, published report, booking confirmation); use generic text and idempotent events. Task 05 owns OCR status events. Hide withdrawn deliveries and disallow access through stale notification links.

## 4. Frontend changes

- In `/patient/appointments` `BookingView.tsx`, label the flexible option in plain language, explain review/confirmation and display the existing required reason fields. Preserve unsaved choices while navigating wizard stages, handle validation and show clear submission success with reference number. Avoid promises of a particular clinical urgency or wait time.
- In `AppointmentsList.tsx`, `AppointmentDetailsView.tsx` and `AppointmentsModule.tsx`, show a compact current stage, next action and optional expandable progress timeline. Correct empty date/time labels to Flexible request / Time being arranged. Show final appointment time only when confirmed by the clinic. Use clinic timezone consistently and explicit no-results/loading/error states.
- Poll only visible lists containing outstanding work at a bounded interval, refresh on focus and after actions, and ignore obsolete results. Show progress across role sessions and keep current list filters on navigation. Reuse existing `useVisibleInterval` where suitable.
- For `PatientTopbar.tsx`, centralize notification-to-route resolution with allowed related entity types. Ensure a route query change while already on Medical Records actually selects the target report or document and loads its detail; use existing query parameter state and avoid stale selected rows. Mark read using the existing authenticated endpoint. A missing/withdrawn target shows a recoverable unavailable state.
- `MedicalRecordsModule.tsx`, `ReportsView.tsx`, `VisitView.tsx`: make exact published report links and Related Visit available where server permits. Preserve selected record tab on returning from detail and support direct link and browser history. Provide accessible text export/download through the existing release path.
- Follow-up card/drawer: label recommended date or interval, proposed slot, patient selection and booking confirmation separately. Show Select / Request booking / View appointment according to current endpoint support. Use the existing appointment workflow for new requests; avoid inventing a booking or displaying a target date not present in the doctor's recommendation.

## 5. Implementation order

1. Inspect the current Task 01/02 status projection, route query behavior and notification API. Reproduce the patient-side defects and establish fixed-slot, flexible, follow-up, published and withdrawn synthetic fixtures.
2. Agree the patient-safe DTO and notification event matrix; implement the backend projection and related visit linkage if missing. Add ownership/privacy and lifecycle regressions.
3. Connect booking messaging, list/timeline and progress view. Add bounded refresh and route restore.
4. Fix deep links, related visit/report display and follow-up selection/booking UX. Test all existing patient paths before updating `MEDORA_USER_TESTING_GUIDE.md`.

## 6. Verification criteria

| ID | Scenario | Expected evidence |
| --- | --- | --- |
| P01 | Patient requests flexible appointment and closes browser | Stable reference and Request received state on return |
| P02 | Reception generates, doctor approves, reception confirms | Every intermediate stage tracks saved state; final confirmed time appears only after confirmation |
| P03 | Rejection/expiry/no slot/cancel/reschedule | Correct actionable message, no false confirmation; old request and replacement link remain consistent |
| P04 | Explicit-slot booking | Existing slot selection, cancellation and versioned rescheduling unaffected |
| P05 | Lost response/duplicate submit/refresh | No accidental duplicate request or appointment; preserved input on recoverable errors |
| P06 | Notification clicked from dashboard and from same medical records page | Exact authorized report/appointment/document opens, notification read state reflects server |
| P07 | Approved yet unpublished, published, newer draft and withdrawn Report 1 | Only exact released version visible; withdrawn link denied; related visit opens when authorized |
| P08 | Doctor recommends follow-up; patient selects proposed time | Selection and actual booking distinguished; no duplicate or invalid slot booking |
| P09 | Other patient, guessed IDs, private scheduling notes or report types | Denied/absent in all responses and deep links |
| P10 | Light/dark, required widths, keyboard and clinic date boundaries | Responsive and consistent date/time, clear empty/loading/error states |

Run existing `Backend/tests/patient.test.js`, `scheduling.test.js`, `reception.test.js`, `reportReleaseDb.test.js`, relevant `recordAccess.test.js` and offline tests. Extend patient browser suite (`e2e/task01-patient.spec.ts`, `task01-completion.spec.ts`, `phase2-ux.spec.ts`) and add the flexible appointment cross-role journey. Use an approved disposable synthetic DB; follow [Task 07](07-end-to-end-verification.md) for environment and evidence.

## 7. Decisions and repository starting points

Confirm whether users need notifications for every intermediate transition or only events that require patient action. Recommended: track all meaningful progress in the appointment detail, notify only when action is needed or final confirmation is available. Confirm whether a patient should be allowed to approve the AI-proposed time before reception confirms; the established flow does not include this extra gate and the initial implementation should preserve it pending an explicit owner decision. No new clinical approval rules or migration presumed.

- `Backend/services/{patientService,schedulingService,aiSchedulingService,patientClinicalService,publishedReportService,followUpService,notificationService}.js`, `Backend/routes/patientRoutes.js`, `Backend/controllers/patientController.js`.
- `src/lib/api/patient.ts`, `src/components/patient/appointments/{BookingView,AppointmentsModule,AppointmentsList,AppointmentDetailsView,CancelModal,RescheduleModal}.tsx`, `src/components/patient/PatientTopbar.tsx`, `src/components/patient/medical-records/{MedicalRecordsModule,ReportsView,VisitView}.tsx`, existing follow-up components.
- [Patient UX report](../../Data%20dump%20files/docs/MEDORA_TASK01_PATIENT_UX_REPORT.md), [Flexible requests specification](../backend-tasks/18-flexible-requests.md), [Release rules](../backend-tasks/11-report-release.md), [Follow-up specification](../backend-tasks/25-agent-3.md).

## 8. Owner decisions

- Keep the existing doctor's approval and receptionist confirmation flow. Patients do not approve AI scheduling suggestions before front-desk confirmation.
- Intermediate scheduling stages appear in the patient tracker. Existing notifications for final confirmation, released reports and follow-up slots requiring patient selection remain the meaningful notification events.
- Use existing schema for patient-safe progress. A durable pending run does not contain appointment membership until its results are saved; therefore, the patient sees Request received during generation until an actual recommendation exists.
- Use a stable UUID client request identifier for each deliberate booking attempt. The existing appointment primary key provides durable identity, with a serialized retry check against the original authenticated submission. No schema migration is necessary.
- Continue using the previously authorized and retained synthetic database `medora_test_ux02` for testing.

## 9. Implemented handoff

`GET /api/patient/appointments` and `GET /api/patient/appointments/:id` return the patient-owned `schedulingProgress: {stage, updatedAt}`, `flexible`, `timezone`, optional original/replacement and related completed visit IDs. Stage values are `request_received`, `awaiting_review`, `awaiting_confirmation`, `needs_scheduling`, `confirmed`, and `closed`. The same effective proposal ranking, expiry, version and ownership rules from Task 01 are used in one scoped query for the page. Clinician assessment, risk, scores, and proposed times do not enter this projection. A patient-selected time is labeled requested until confirmation. Flexible requests without a confirmed time explicitly show Flexible request / Time being arranged. Calendar export is gated on confirmation.

`POST /api/patient/appointments` accepts optional UUID `client_request_id`. A transaction-scoped ID lock, ownership check and hash of the original validated submission prevent duplicate inserts and audit/notification effects; a changed payload reusing the ID returns `request_id_conflict`. Legacy clients without an ID retain their existing behavior. The browser maintains the opaque request identifier in its booking URL for retry/refresh and generates a new ID for a new intentional booking. The existing post-commit, best-effort emergency triage is still independent of booking and may run again on a retry of a still-requested booking.

The patient module preserves in-memory list filters through detail navigation, refreshes visible outstanding work every 30 seconds and on focus, resolves exact owned appointment deep links, and refreshes conflicts. Patient timeline reads omit staff actor identifiers and internal free-text reasons. Scheduling and report reads use private/no-store headers. The patient report list/detail/record feed continues to query only the released approved Report 1 version. Related Visit derives from an owned completed consultation, and report downloads re-read the authorized released content immediately before exporting it. The dashboard and topbar use shared notification destinations and respond to same-route query changes for reports and documents. Patient follow-up views distinguish selected from booked, show effective expiry and actual booked appointment links, validate selected slots against availability, and prevent different concurrent selections or bookings of the same open follow-up.

The patient dashboard appointment summary also uses clinic-local dates and times. A flexible request with a tentative manual time remains undated while awaiting confirmation; the next-appointment card excludes an unconfirmed flexible time. Recent rows show the precise workflow label. Dashboard cards, booking actions and released report controls use semantic theme colors and responsive sizing.

## 10. Verification evidence

- Offline backend tests: 239/239 passed, including a clinic-local midnight boundary and hidden unconfirmed flexible time test.
- Combined disposable-DB patient, scheduling, receptionist, persistent scheduling and report-release suites: 55/55 passed. The persistent-scheduling suite was rerun after expanding its assertions for a foreign request ID, concurrent request replay, every saved stage, cancellation, fixed-slot confirmation and both directions of reschedule lineage. It passed. Report-release tests verify that only the exact approved published version is accessible and the related completed consultation is exposed.
- Real browser journey: the patient filled the flexible request wizard; the server committed the request and the browser intentionally lost its response. Retrying produced exactly one appointment and recovered the same reference. A refresh showed Request received, before reception generated, doctor approved and reception confirmed. The patient saw Awaiting doctor review and Awaiting clinic confirmation with no booked time or calendar action, then Appointment confirmed with the exact time. The report notification opened the exact report from the dashboard, then a different report via the bell on the same Medical Records route. Authorized download contained the released text, the Related Visit button opened the completed visit, a withdrawn report link was denied, and a document notification opened the linked synthetic document. The doctor created two follow-up proposals; the patient selected one, the alternative selection was refused, and reception booked the selected proposal. Patient polling changed the card to Booked with the actual appointment link. The extended browser run passed 140 viewport/theme checks (56 existing and 84 across the patient booking review, success, pending appointment detail, released report, document link and follow-up dashboard surfaces), including targeted contrast checks. Evidence: `.test-artifacts/ux-patient-tracking-browser/`.
- The first extended responsive run identified a 26px dashboard overflow at 1280px. The grid sizing and wrapping were corrected, and the full 140-check rerun passed.
- Final rerun after clinic-time dashboard alignment: 18/18 patient, scheduling and report-release DB tests passed; TypeScript and Next ESLint passed with no warnings; the full 140-check browser journey passed again. `medora_test_ux02` is retained for the following tasks. No new database migration was required.
- Final contrast evidence contains 18 measurements in the two themes, all at or above 4.5:1 (minimum 4.75:1); all 84 patient-specific viewport checks measured zero page overflow. The development database read-only check returned migration 030, seven scheduling runs and 12 proposals, matching the prior task baseline. Temporary servers are stopped.
- Verification boundaries: the browser used a deterministic scheduler and fictional records. It verified the document notification and the authorized metadata link with a synthetic stored document record, without invoking OCR. The complete cross-module accessibility and deployment regression remains Task 07. Individual control states outside the targeted contrast samples have not been quantitatively audited.
