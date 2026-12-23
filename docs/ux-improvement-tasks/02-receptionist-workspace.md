# UX Task 02 — Receptionist workspace and operational dashboard

| Planning field | Details |
| --- | --- |
| Status | Implemented and verified locally, 2026-12-22 |
| Priority | High |
| Owners | Frontend + backend |
| Depends on | [Task 01](01-persistent-ai-scheduling.md) scheduling queues and notification contract |
| Used by | [Task 03](03-patient-appointment-tracking.md), [Task 07](07-end-to-end-verification.md) |

## 1. Objective and current baseline

Make reception a daily operational workspace, following Omar's doctor dashboard approach. A receptionist should immediately see which patients need a booking, confirmation, check-in or waiting-queue action, complete the appropriate work and resume it after interruptions.

The existing reception portal already has Overview, Appointments, Patients and Waiting Queue, staff registration, a list/calendar switch, query-backed appointment filters, dashboard summary, notification polling and booking/rescheduling APIs. `AppointmentsModule.tsx` offers confirmation for requested records even without a time. AI scheduling is recovered in Task 01. Search/filter state across routes and automatic queue synchronization need review; the receptionist topbar currently refreshes its notifications every 30 seconds. The backend owns actual appointment states and validation.

## 2. Intended user experience

| Panel or interaction | Expected behavior |
| --- | --- |
| Requires Attention | New manual requests, unscheduled flexible requests, awaiting doctor review, ready to confirm, rejected/expired proposals and outstanding patient invitations/operational follow-ups where supported |
| Today's operations | Confirmed appointments, arrived patients, waiting patients, in-progress visits and remaining actions; each item opens the exact record or filtered list |
| Appointment list | Consistent status, patient/doctor identity, visit type, clinic-local date/time and a clear next action |
| Patient arrival | Confirmed appointment permits Check In; checked in permits Move to Waiting; waiting/in-progress status updates across reception and doctor workspaces |
| Patient registration | Patient can be registered or selected from directory; continue directly to booking with the exact patient identity, without re-entering information |
| Conflicts and failures | Explain the actual server error, preserve edits and provide reload/alternative slots/manual recovery |

## 3. Backend scope

- Audit `GET /api/staff/dashboard`, `GET /api/staff/appointments`, `GET /api/staff/appointments/:id`, patient search and existing notes/timeline reads. Extend DTOs only where necessary for status, queue timing, next actions, counts and direct links. Use the same SQL semantics for counts and filtered rows; avoid separate frontend counts derived from a paginated list. Use Task 01 operational proposal projection for AI work.
- Derive appointment operations from existing states and permissions: requested with selected slot, flexible request, pending confirmation, confirmed, checked in, waiting, in progress, completed and cancelled/no-show/rescheduled. Prefer an additive `allowedActions` projection or shared frontend mapping backed by server validation. State changes still run through existing versioned routes, transactions and availability locks.
- Reuse `PATCH .../schedule`, `POST .../confirm`, `.../check-in`, `.../wait`, `.../reschedule`, `.../cancel`, `.../no-show`, notes and follow-up APIs. Verify `version_conflict`, `slot_taken`, time off and invalid transition errors expose safe, actionable messages. Refresh the latest row/version before retrying any mutation. If a response is lost, read persisted state before sending a duplicate action.
- Expose recorded `checkedInAt` and `waitingAt` when absent from the staff read models. Compute current wait from stored timestamps with a documented meaning (elapsed from waiting time or check-in when applicable). Align date filters and time display with Omar's doctor changes and server clinic timezone; keep date-only strings as dates.
- Registration: reuse authorized staff patient provisioning/search and invitation logic. Validate duplicate email/phone according to existing policy, preserve a successfully registered patient if later booking fails, and prevent duplicate accounts on retry. Return the stable patient ID and actionable errors. Avoid allowing staff to see medical chart contents just to schedule.
- Review notification routes for operational destination resolution, filtered queue links, unread counts and read state. Reuse Task 01 decision events and current patient booking notice. A notification is a navigation hint; server permissions still apply.

## 4. Frontend scope

### 4.1 Dashboard and navigation

- Update `/receptionist/overview` (`src/app/receptionist/overview/page.tsx` and existing sections in `OverviewSections.tsx`). Put actionable tasks and today's clinic flow above decorative content. Preserve branding and existing navigation; group the existing work logically rather than duplicating sidebar destinations.
- Link cards to the filtered appointment lists, existing patient detail and Task 01 saved proposal route. Count outstanding operational work by category, with explicit zero/empty states. A failed refresh keeps the last successful snapshot with a refresh warning and timestamp.
- Improve receptionist topbar search/notifications using existing authorized patient/appointment reads. Support keyboard selection, no-results, debouncing and error recovery. Open the exact related appointment/proposal or patient; acknowledge read state only after appropriate action. No clinical inference or narratives in staff notification cards.

### 4.2 Appointment and queue controls

- `AppointmentsModule.tsx` and `DetailsView.tsx`: make primary actions reflect current server state. For flexible requests show View AI Proposal, Generate or Schedule Manually as applicable. Do not present a generic Confirm without a valid slot. Show explicit no-time labels, patient name and appointment reference. Keep manual bookings and AI bookings on their existing server paths.
- Maintain URL-backed tab selection and user-scoped in-memory filter/search/date context (similar to doctor workspace) when navigating to a detail sheet or patient and back. Preserve list/calendar preference; no sensitive text in browser storage or URL. Restore context safely after logout/user switch.
- Reuse `useVisibleInterval` and existing staff hooks for visible-only refresh, at a bounded interval agreed with server rate limits (30 seconds is the initial candidate). Refresh on focus and after successful mutations, avoid overlapping/in-flight updates and handle stale/out-of-order responses. Distinguish read failures from empty lists. Do not wipe edited forms during background refresh.
- Check-in and Move to Waiting remain explicit actions. Display wait duration from stored timestamps, patient and doctor, visit type and current stage. If a row changes elsewhere, update its action and prevent a duplicate operation. Completion, cancel or reschedule must remove the row from the relevant live queue. Preserve the established receptionist/doctor responsibility split.
- Booking and registration wizards: preserve entered inputs until successful save or intentional discard, warn when navigating away from unsaved work, select the existing patient after registration, guide staff to booking, and handle slot picker refresh/empty/error states. Use `SelectField`, shared date and time controls and shared accessible dialogs.

## 5. Implementation sequence

1. Review current dashboard, appointment details, patients directory, booking/register dialogs and staff access matrix with Task 01 completed. Inventory mock/derived values and action-state mismatches.
2. Define counts and operation DTOs; add/reuse the smallest server projections and test authorization, pagination, transitions and error codes.
3. Wire dashboard priorities, navigation and staff search/notification destinations to real data. Implement real-time-in-practice bounded refresh and context preservation.
4. Align appointment menu/detail actions, queue, and registration-to-booking handoff. Test errors and simultaneous user updates before polishing visual presentation.
5. Verify all controls in both existing themes and at required widths, then update the receptionist walkthrough in `MEDORA_USER_TESTING_GUIDE.md` with accurate screenshots and completed steps.

## 6. Verification criteria

| ID | Procedure | Required result |
| --- | --- | --- |
| R01 | Sign in as reception with mixed appointment stages | Real counts match filtered rows and link to the appropriate work |
| R02 | Open a filtered list, open patient details, return | Search/filter/date/view preserved for that user; other account starts clean |
| R03 | Generate flexible proposal then doctor approves remotely | Existing AI queue surfaces Ready to Confirm without generating twice |
| R04 | Register/search patient and book a valid slot | Same existing/created patient ID appears; no duplicate registration; confirmation persisted |
| R05 | Select an outdated slot or race a booking | One successful booking; recoverable conflict with fresh slots |
| R06 | Check In → Move to Waiting, while doctor page is open | One transition each, actual waiting duration, both role views update after bounded refresh |
| R07 | Doctor starts/completes, or staff cancels/reschedules | Queue removals and counts match persisted status. Illegal transitions rejected |
| R08 | Fail dashboard fetch / save / lose mutation response | Last good snapshot or edited input retained; retry/reload obtains authoritative state |
| R09 | Cross-role/out-of-scope reads and guessed links | Server denies unauthorized access; no private OCR, report or clinical assessment in staff DTO |
| R10 | Desktop/mobile, light/dark, keyboard, focus and error states | Usable controls and no horizontal overflow across all specified widths |

Use `npm --prefix Backend run test:reception`, relevant `scheduling.test.js`, `appointmentQueue.test.js`, `recordAccess.test.js` and offline suites. Add focused receptionist Playwright cases for the modified flows and reuse Task 01's three-role fixtures. Database tests use only an explicitly authorized disposable database and isolated synthetic records. See [Task 07](07-end-to-end-verification.md) for commands and evidence.

## 7. Owner decisions and file map

Confirm whether staff should have a shared shift queue or assigned tasks beyond the existing operational scope. Confirm whether a visible Called state should be persisted/shared (current doctor call action has historically been local); this requires a separately specified transition and any approved migration. Until agreed, keep arrival/waiting/in-progress states authoritative. Reuse existing schema and permissions; seek approval for a new numbered migration if a confirmed need appears.

- `src/components/receptionist/overview/OverviewSections.tsx`, `ReceptionistTopbar.tsx`, `ReceptionistSidebar.tsx`, `appointments/{AppointmentsModule,DetailsView,BookingWizard,AiSchedulingPanel}.tsx`, `patients/{PatientsDirectory,RegisterPatientWizard,PatientDetails}.tsx`.
- `src/lib/receptionist/{hooks,adapters,types}.ts`, `src/lib/api/staff.ts`, `src/lib/hooks/useVisibleInterval.ts`.
- `Backend/services/{staffService,staffSchedulingService,staffPatientsService,staffFollowUpService,schedulingService,notificationService}.js`, `Backend/routes/staffRoutes.js`, `Backend/controllers/staffController.js`.
- [Omar's UX report](../MEDORA_DOCTOR_DASHBOARD_UX_ENHANCEMENT_REPORT.md), [Backend appointment/queue task](../backend-tasks/06-appointment-queue.md). Hand off status projections and notification link contracts to Task 03.

## 8. Owner decisions

- Authorized receptionists share the operational queue. Tasks are not assigned to individual receptionists.
- Called remains local to the doctor UI. Check-in, waiting and in-progress remain shared persisted states; no new migration or clinical transition was introduced.
- The isolated database `medora_test_ux02` was explicitly authorized and must be retained for later UX tasks. Do not remove it until the owner requests cleanup.

## 9. Implementation handoff

- Overview now prioritizes **Requires Attention** and today's operations. Fixed and flexible request totals come from the staff dashboard. AI review/confirmation/attention counts come from the Task 01 proposal projection. Pending activation and follow-up counts come from their existing paginated read models. These are operational views of related work and may overlap; the cards must not be added as an overall unique-patient total.
- `GET /api/staff/dashboard` adds `fixedRequests`, `flexibleRequests` and `confirmedToday`; `GET /api/staff/appointments` accepts `request_mode=fixed|flexible` and supports patient name, doctor name or appointment reference search, preserving the same filters in list and count queries. `GET /api/staff/appointments/:id` now includes patient identity and staff clinic timezone. Existing authentication and mutation endpoints remain the authority.
- Dashboard links resolve to the relevant filtered appointment, patient, follow-up or saved AI queue. The user-scoped in-memory workspace preserves search, filters, date and view while moving between lists and detail pages. The workspace is mounted under the authenticated receptionist layout and resets with account changes.
- Appointment, dashboard, detail, calendar and follow-up reads refresh while visible every 30 seconds and on focus. Mutation results trigger refresh; stale responses are discarded. Failed refreshes preserve the last successful data. Waiting duration uses the existing `waitingAt`/`waitMinutes` projection. Reception displays arrival and waiting actions, and the doctor owns the consultation workflow.
- Registration provides a direct booking handoff using the created patient ID. A matching registered email can be explicitly selected after identity verification. Booking failure preserves entered selections, checks for a committed matching booking before retry, and reloads slots on a conflict. Both wizards confirm intentional discard. Clinical data remains outside the new operational projections.
- See section 3.3 of `MEDORA_USER_TESTING_GUIDE.md` for the user walkthrough. No new database migration was required.

## 10. Verification evidence

- Canonical migration runner applied all 29 migrations through 030 in `medora_test_ux02`.
- Offline backend suite: 238/238 passed. Reception API suite: 36/36 passed, including dashboard request-mode count matching, invalid filter rejection, registration, duplicate email handling, concurrent booking, stale versions, arrival, waiting and authorized payloads. Appointment queue, scheduling and persistent-scheduling suites: 19/19 passed.
- Browser journey using real isolated Express, Next.js, PostgreSQL and separate doctor/patient/staff browser sessions with a deterministic scheduler: generated proposal, approved and confirmed; opened the dashboard, followed the saved review link, searched for the patient, opened the appointment, checked in, moved to waiting, returned to the list with search preserved, and confirmed stored timestamps and waiting duration. The dashboard passed fourteen viewport/theme checks in addition to the Task 01 56 checks. The new dashboard link met AA contrast in both themes (17.06:1 light, 12.91:1 dark). Evidence is stored under `.test-artifacts/ux-reception-browser/`.
- The extended browser journey also successfully forced a dashboard network failure, preserved the last successful snapshot, recovered on Retry, registered a fictional patient through the directory wizard and booked through the preselected patient handoff. The resulting database contained exactly one confirmed booking for that patient and doctor. The booking wizard passed another fourteen viewport/theme checks (84 checks total across the tested surfaces).
- The final browser run seeded a confirmed morning visit for the current clinic day to make the scenario repeatable even after clinic hours. Reception checked in and moved the patient to waiting through the real UI. The assigned doctor had the waiting queue open and received the updated appointment through polling, started the consultation, and reception's open queue updated to In Consultation within the 45-second assertion window. The final stored appointment state was `in_progress`. The complete extended browser script passed with 84 viewport/theme checks.
- The booking browser test additionally committed the real HTTP 201 booking response on the isolated backend, deliberately aborted its delivery to the browser, and verified that the wizard recovered the existing booking, with exactly one confirmed appointment for the new patient and doctor.
- Verification boundaries: provider delivery of activation email was deliberately disabled in the extended synthetic browser run. Slot races passed at the API layer. The full quantitative contrast audit for every individual control state remains part of Task 07 integrated verification.
- Final read-only check of development `medora_db` showed migration 030, seven scheduling runs and 12 proposals as before. The authorized test database `medora_test_ux02` remains available, with synthetic browser fixtures. Temporary browser/backend servers were stopped.
