[Backend task index](README.md)  /  Phase 1 · Security and data integrity

# T03 · Enforce record access and role boundaries

Demonstrate that each clinical action is authorized for the requested record at the time it is performed.

| Planning field | Details |
| --- | --- |
| Status | Backend changes verified offline and with read-only SQL · Historical policy decision and live rollback check pending |
| Proposed responsibility | Backend |
| Inputs | No task prerequisite |
| Used by | [T06](06-appointment-queue.md), [T07](07-agent-dispatch.md), [T12](12-original-files.md) |
| Guide coverage | Authorization |

## Current behavior

Before the fix, the same two appointment transitions could be reached through the doctor and staff routers without verifying assignment. A doctor with general chart access could also advance a colleague’s consultation. The patient directory and scheduling review queue could return records that failed the detail checks. The new tests reproduced the gaps with synthetic records.

Both appointment URL families now authorize the actor against the locked appointment before checking its status or version. Direct consultation transitions require the assigned doctor. Denied operations use the independent security audit path. The doctor response omits internal staff notes.

## Scope and decisions

The current role and permission seeds remain unchanged. The doctor role plus `appointments.view_own` and assignment allow the two documented visit transitions. The existing receptionist or staff role requires `appointments.manage`. The doctor scope takes precedence for a session carrying both roles. A general care grant does not transfer the visit.

### Historical chart access and the initial demo

| Option | What happens | Timing and recommendation |
| --- | --- | --- |
| 1. Keep the current rule | Completed appointments and non-cancelled consultations can each justify chart access. A valid explicit grant is another independent basis. | Fastest for an initial demo with synthetic records. This is the existing behavior retained here. |
| 2. Require active grants after care ends | Historical visits alone would no longer open the chart. The team would define when booking-created grants close and how follow-up care restores access. | Recommended for clinical review before real patient use. Requires decisions and regression testing. |
| 3. Defer the decision | The demo behaves like option 1. The product and clinical owners decide the long-term policy separately. | Same immediate delivery time as option 1. No permanent policy is assumed. |

An active relationship must be unexpired. The existing independent appointment states are `requested`, `pending_confirmation`, `confirmed`, `checked_in`, `in_progress` and `completed`. A non-cancelled consultation also qualifies. Cancellation does not revoke another grant, and revoking a grant does not remove independent visit access. A no-show alone does not open the chart. Access to an assigned historical encounter remains distinct from access to current allergies and demographic data.

Transcript and report **approval** follows the narrower rule already enforced by migrations 008 and 009. A doctor with the matching approval permission must be assigned or hold an explicit current grant. A prior visit alone is insufficient.

## Implementation checklist

- [x] Map actors to existing permissions, route guards and record checks.
- [x] Trace both URL families, check the locked row, preserve front-desk decisions and exclude staff notes from doctor responses.
- [x] Review consultations, transcripts, reports, proposals, documents and scheduling reviews. Apply the detail predicate before pagination. Match report sources, test orders and workflow children to their parents.
- [ ] Define with the product owner how cancellation, completed visits, revoked relationships and expired grants affect future access. Preserve the current documented access rule until a change is agreed.
- [x] Verify rollback, a separate pool audit call and absence of private fixture notes using the offline transaction simulation.
- [ ] Run the database-backed rollback assertion in [clinical.test.js](../../Backend/tests/clinical.test.js) on an explicitly authorized disposable database.

## Acceptance checks

- [x] With two doctors and two patients, only the assigned doctor or permitted operator advanced the intended appointment. A denied attempt issued no appointment, notification, version or consultation writes in the offline test.
- [x] Test expired and revoked grants without other access, unrelated records, mixed parent IDs and missing permissions.
- [x] Verify the operational admin dashboard, role boundaries for approvals, CSRF on the shared transition and refusal of session-only credentials on the internal report route.

## Completion evidence

### Access matrix verified on 12 December 2026

Paths below are relative to `/api`. HTTP results use the real Express stack with synthetic sessions and simulated database operations. SQL results use a read-only PostgreSQL transaction with synthetic rows in place of application records.

| Route or action | Actor and condition | Expected | Observed |
| --- | --- | --- | --- |
| POST `/{doctor,staff}/appointments/:id/{start,complete}` | Assigned doctor with `appointments.view_own` | 200, one status and version change | 200 on both routes and transitions, staff notes absent |
| Same four requests | Second doctor with chart access | 403 before any mutation | 403 `clinical_access_denied`, rollback and one independent denial per request |
| POST `/staff/appointments/:id/{start,complete}` | Receptionist with `appointments.manage` | 200 for the selected appointment | 200 twice, second visit advanced and first visit unchanged |
| POST `/staff/appointments/:id/start` | Receptionist or assigned doctor missing permission, patient, admin, or doctor missing CSRF | 403 | 403, no domain writes |
| Same start request | Assigned doctor with stale version | 409 | 409 |
| POST `/staff/appointments/:id/{confirm,check-in,wait,no-show}` | Doctor | 403 | 403 on all four |
| POST `/doctor/consultations/:id/{start,complete}` | Non-assigned doctor with chart access | 403 | 403 on both. Assigned start returned 200 |
| GET `/doctor/consultations` and `/:id` | Doctor without `consultations.view_authorized` | 403 | 403 on both |
| GET consultation detail and `/:id/workflow` | Assigned doctor, cancelled visit, no independent grant | Current chart withheld | No active allergies. Independent care access restored them |
| GET `/doctor/transcripts/:id` | Doctor without `transcripts.review` | 403 | 403 |
| POST `/doctor/{transcript,report}-versions/:id/review` | Staff, admin, or doctor missing `transcripts.approve` or `reports.approve` | 403 | 403 on both version families |
| Same version decisions | Other doctor with approval permission and only historical access, then an explicit grant | 403 then 200 | 403 then 200 for both |
| GET `/doctor/reports/:id/versions/:versionId` | Mismatched report and version | 404 | 404 |
| POST `/doctor/reports/:id/versions` | Wrong encounter or patient, unapproved transcript, matching approved source | 404, 409, 201 | 404 for each mismatch, 409 for unapproved, 201 for valid |
| POST `/doctor/reports/:id/{publish,withdraw}` | Doctor without `reports.approve` | 403 | 403 on both |
| Consent revocation, recording update, test-order creation | Mismatched consultation or patient | 404 | 404 before writes |
| GET patient report and medical-record report detail | Patient without `reports.view_own` | 403 | 403 on both |
| Patient dashboard, feed and published reports | Missing permission, unapproved or incorrectly linked version | No inaccessible report | SQL excluded disallowed rows. Approved matching version visible |
| GET `/doctor/patients` and chart access | No-show with expired or revoked grant and no other basis | No row or count | Empty list and zero total. Active grant restored access |
| GET proposal list and detail, POST apply | Doctor without care access | 403 | 403 for each, no writes |
| GET patient and doctor document detail | Another patient, unrelated doctor, authorized doctor | 404, 403, 200 | Confirmed by [T02 tests](../../Backend/tests/documentVisibility.test.js) |
| GET `/doctor/ai-scheduling/reviews`, detail and POST decision | Run owner without care, another doctor, or reassigned appointment | Omit inaccessible rows and deny action | Empty list, 403 without care, 404 for another owner or reassignment |
| GET `/admin/dashboard` and doctor-only chart, consultation and document routes | Admin | Operational summary only | 200 with masked patient data, clinical requests 403 |
| POST `/internal/agents/reports` | Browser session without service credentials | 403 | 403 |

### Verification limits

- [Record access tests](../../Backend/tests/recordAccess.test.js) passed 21 checks. They are included in the 161 passing tests from `npm --prefix Backend run test:offline`. The separate AI scheduling suite passed 33 tests.
- The local database matched all 23 migration checksums. A separate verification run exercised 173 read-only queries against synthetic rows, including ten care scenarios, dashboard permission filters, consultation children, reassignment and report-version binding. No clinical records were read or changed.
- The offline test checked the audit call on the pool separately from the transaction rollback. Durable audit persistence and real concurrent row locking remain unverified. No migration, permission seed, UI, historical access policy or provider configuration was changed.

## Repository starting points

- `Backend/middleware/auth.js`
- `Backend/services/accessService.js`
- `Backend/services/schedulingService.js`
- `Backend/services/consultationService.js`
- `Backend/routes/staffRoutes.js`
- `Backend/routes/doctorRoutes.js`
- `Backend/tests/rbac.test.js`
- `Backend/tests/clinical.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
