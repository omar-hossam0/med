[Backend task index](README.md)  /  Phase 2 · Consultations and reports

# T06 · Keep booking, waiting and encounter states consistent

Keep the appointment, doctor queue and clinical encounter consistent under ordinary use and concurrent actions.

| Planning field | Details |
| --- | --- |
| Status | Backend verified 2026-12-13 · High |
| Proposed responsibility | Backend + frontend |
| Inputs | [T03](03-record-access.md) |
| Used by | [T20](20-scheduler-review.md), [T25](25-agent-3.md), [T29](29-integration-tests.md) |
| Guide coverage | Queue |

## Current behavior

The patient request records a requested interval or flexible request. Staff confirmation normally ensures a scheduled consultation. The backend advances both records atomically and accepts the doctor workspace’s existing separate calls as safe retries. The queue derives waiting time from scheduled time and stores Called locally.

## Scope and decisions

The dashboard already supplies `todayAppointments`. Avoid a second queue source. Agree any change to the meaning of wait time before changing the UI.

## Implementation checklist

- [x] Document transitions for chosen times, flexible requests and staff bookings. Cover `requested`, optional `pending_confirmation`, `confirmed`, `checked_in`, optional `waiting`, `in_progress` and `completed` plus cancellation, no-show and reschedule branches.
- [x] Reuse availability generation, doctor schedule locking, appointment versions, time-off checks and history events. Revalidate intervals at commit and link rescheduled rows to their predecessors.
- [x] Define recovery for an appointment start that succeeds before encounter start fails. Prefer a single transaction where policy allows, or support a safe resume from the saved state. Keep one consultation per appointment.
- [x] Check `GET /api/doctor/dashboard` for doctor scoping, clinic day boundaries and the mapping of check-in and waiting. If arrival-based timing is requested, expose `checked_in_at` and `waiting_at` as additive timestamps and distinguish a missing value.
- [x] Keep the local call action local unless a shared calling workflow is separately specified. Preserve existing front-desk responsibility for attendance.

## Acceptance checks

- [x] Two requests for the same live slot cannot both commit. Rescheduling preserves history and no overlapping appointment remains.
- [x] A patient checked in with or without the waiting step can start exactly once. An interrupted start can resume without duplicating consultations or notifications.
- [x] Today’s queue respects the doctor’s timezone and excludes unrelated patients. Calling someone does not alter persisted state. Unavailable slots remain unavailable after refresh.

## Completion evidence

### Transition matrix

An empty consultation means no row exists. Staff handle attendance. The assigned doctor or authorized reception staff can start and complete a visit through appointment actions.

| Action | Appointment before → after | Consultation before → after |
| --- | --- | --- |
| Patient requests a selected interval or a flexible visit | None → `requested` | None → none |
| Staff assign a time to a request | `requested` → `pending_confirmation` | None → none |
| Staff confirm a selected or assigned time | `requested` with times or `pending_confirmation` → `confirmed` | None → one `scheduled` |
| Staff book directly | None → `confirmed` | None → one `scheduled` |
| Staff check in | `confirmed` → `checked_in` | `scheduled` → `scheduled` |
| Staff move to the waiting area, optional | `checked_in` → `waiting` | `scheduled` → `scheduled` |
| Doctor calls the patient locally | Unchanged | Unchanged |
| Start | `checked_in` or `waiting` → `in_progress` | `scheduled` → `in_progress` with start time |
| Resume an older interrupted start | `in_progress` → unchanged | `scheduled` → `in_progress` once |
| Complete | `in_progress` → `completed` | `in_progress` → `completed` with end time |
| Patient or staff cancel | `requested`, `pending_confirmation` or `confirmed` → `cancelled` | None stays absent, unused `scheduled` → `cancelled` |
| Staff mark absent | `confirmed`, `checked_in` or `waiting` → `no_show` | Unused `scheduled` → `cancelled` |
| Patient or staff reschedule | `requested`, `pending_confirmation`, `confirmed` or `checked_in` → `rescheduled` on the original | None stays absent, unused `scheduled` → `cancelled` |
| Patient replacement | None → linked `requested` | None until staff confirm |
| Staff replacement | None → linked `confirmed` | None → one `scheduled` |

### API and recovery

All paths below use the `/api` prefix. Use authenticated sessions and CSRF protection for writes. Use the current appointment version for changes, including cancellation and rescheduling where it is required.

- `POST /patient/appointments` accepts a doctor, consultation type and reason with either `requested_start_at` and `requested_end_at` or `flexible: true` without times. `POST /staff/appointments` takes patient and doctor IDs, consultation type and scheduled times. Creation returns 201.
- `PATCH /staff/appointments/:id/schedule` assigns a time. A synthetic body is `{"version":1,"scheduled_start_at":"2027-01-11T08:00:00Z","scheduled_end_at":"2027-01-11T08:30:00Z"}`. Use an actual free slot from `GET /patient/availability/slots` for the doctor, date and consultation type. `POST /staff/appointments/:id/confirm` can then take `{"version":2}`. A flexible request without an interval cannot be confirmed.
- Staff use `POST /staff/appointments/:id/check-in`, `/wait` and `/no-show` on that appointment. Patient and staff use `POST /{patient,staff}/appointments/:id/{cancel,reschedule}` with their respective roles. A replacement carries `rescheduled_from_appointment_id`. If unavailable, the transaction preserves the original booking and encounter.
- `POST /{doctor,staff}/appointments/:id/{start,complete}` and `POST /doctor/consultations/:id/{start,complete}` share one transaction. An assigned doctor needs `appointments.view_own` and `consultations.view_authorized`. Reception with `appointments.manage` can operate through the appointment only. This grants no clinical read or approval rights.
- Example after check-in at version 2, send `{"version":2}` to the appointment start route. Success returns 200. The existing doctor client can send `{}` and repeat the consultation action. The appointment locks first, followed by the consultation. A retry with the current version or no version advances only missing state. A missing encounter can be created once through appointment start. Repeating an already successful start while in progress adds no event or notification.
- On 409 `version_conflict`, reload before retrying. On 409 `slot_taken`, refresh availability. A premature start returns 409 `invalid_appointment_transition`. Inconsistent visit identities or an attempt to close a started consultation through cancellation return 409 `visit_conflict`. An unauthorized actor receives 403. Booking changes leave separate access grants untouched.
- Slot checks run under the doctor schedule lock and include active availability, time off and blocking intervals. Confirmation permits a valid upcoming slot within the ordinary one-hour booking lead time. Manual scheduling and attendance work independently of AI scheduling.

### Queue handoff

`GET /doctor/dashboard` returns `todayAppointments` for the assigned doctor. The clinic day includes its first instant and excludes the first instant of the next local date. The fallback timezone is `Africa/Cairo`. Both `checked_in` and `waiting` display as Waiting. In-progress and completed visits have their own labels. Cancelled and no-show visits stay outside the live count. Superseded rows are omitted.

Source inspection of `DoctorWorkspace.tsx` and `WaitingQueue.tsx` confirmed that Call sets local state and a toast without an API write. Waiting time still uses scheduled time. No arrival timestamps, UI changes or browser tests were included.

### Verification on 2026-12-13

- `npm --prefix Backend run test:offline` passed 192 tests, including access checks and Cairo clinic days of 23, 24 and 25 hours. `npm --prefix Backend run test:ai-scheduling` passed 33 tests.
- Disposable PostgreSQL with migrations 001–024 and synthetic HTTP fixtures passed 79 tests across scheduling (8), reception (35), doctor workspace (16), clinical (10) and appointment queue (10).
- Concurrent booking returned one 201 and one 409. Concurrent confirmation created one scheduled consultation and one patient notice. Refresh kept occupied slots unavailable. New time off blocked confirmation. Both reschedule paths preserved the predecessor link.
- Starts after direct check-in and after waiting each recorded one transition. A forced audit failure returned 500 and rolled back both rows. Retrying succeeded. Racing the two start routes on an older partial start returned two 200 responses with one start audit, the same encounter, and unchanged appointment version, timeline count and notification count.
- The dashboard test excluded another doctor's appointment, adjacent days and a superseded booking. Both arrival states appeared as Waiting.
- The first test run reported append-only fixture cleanup warnings and a shutdown timeout after the assertions passed. Shutdown was confirmed before removing that cluster. Later runs completed cleanup normally. No disposable cluster remains. Development was read-only, with 001–023 matching and 024 pending. No migration was added or applied to development.

### Changed backend files

- `Backend/services/schedulingService.js`, `staffSchedulingService.js` and `consultationService.js` coordinate booking, encounter closure, start and completion.
- `Backend/services/doctorService.js`, `doctorDashboardService.js` and `Backend/utils/dbHelpers.js` coordinate schedule edits and local-day filtering.
- `Backend/tests/appointmentQueue.test.js`, `recordAccess.test.js`, `unit.test.js` and `Backend/package.json` cover the changes and register the database suite.

## Repository starting points

- `Backend/services/schedulingService.js`
- `Backend/services/staffSchedulingService.js`
- `Backend/services/doctorDashboardService.js`
- `Backend/services/consultationService.js`
- `Backend/utils/doctorWorkspace.js`
- `src/components/doctor/DoctorWorkspace.tsx`
- `src/components/doctor/waiting-queue/WaitingQueue.tsx`
- `Backend/tests/reception.test.js`
- `Backend/tests/scheduling.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
