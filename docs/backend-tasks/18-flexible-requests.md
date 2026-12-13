[Backend task index](README.md)  /  Phase 4 · AI scheduling

# T18 · Accept flexible requests and minimize triage input

Give authenticated patients an explicit choice between selecting a time and requesting a suggested time. Use the intended narrative for permitted triage.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend + frontend |
| Inputs | [T17](17-scheduler-setup.md) |
| Used by | [T19](19-booking-triage.md), [T20](20-scheduler-review.md) |
| Guide coverage | B4 D5 F11 F13 |

## Current behavior

`createAppointment` accepts `flexible: true` without dates and currently requires a reason for it. The patient view always submits dates. `fetchEligible` selects only untimed requests with a reason and sends that field, excluding `patient_notes`.

## Scope and decisions

`flexible` is a request mode. Only an authorized confirmation can turn a suggestion into a booking. Family names, phone, email and internal patient IDs must stay outside provider inputs. Use synthetic data for verification.

## Implementation checklist

- [ ] Define the two alternatives on `POST /api/patient/appointments`. Timed requests keep both timestamps and availability checks. Flexible requests explicitly opt in, omit both timestamps and carry a nonblank reason or notes. Reject ambiguous mixtures.
- [ ] Align API validation, the eligibility query, the case builder and the doctor review view. Prefer trimmed `patient_notes`, falling back to `reason`. Preserve the original stored values. Continue filtering by doctor, location, consultation type, active patient and pending status.
- [ ] Resolve the length mismatch. The database supports 500 characters for reason and 1,000 for notes. The gateway clips to 500 while Python accepts 2,000. Define one explicit input bound without silently losing part of an accepted narrative.
- [ ] Use server time for `filldate` and an opaque request correlation value for matching results. Use a pseudonym and remove unnecessary direct identifiers. Address identifiers entered within free text before enabling any external submission.
- [ ] Coordinate an authenticated flexible option with the frontend and clear patient labels for requested and confirmed states. Keep original timed bookings outside bulk scheduling. Do not introduce anonymous intake.

## Acceptance checks

- [ ] A notes-only flexible request becomes eligible. Empty notes fall back to reason. Blank inputs and mixed flexible/timed inputs receive validation errors.
- [ ] An ordinary chosen slot never appears in the scheduling batch. A flexible request remains requested with no fabricated start, including after reload.
- [ ] Arabic, English, mixed text and boundary lengths survive the agreed contract. Captured synthetic requests and logs exclude direct identity fields. Reviewer text matches the permitted input.

## Completion evidence

Provide examples of both accepted request shapes and negative cases. Test selection with a fake upstream and isolated fixtures. Keep the manual booking path usable if flexible intake is unavailable.

## Repository starting points

- `Backend/services/schedulingService.js`
- `Backend/services/aiSchedulingService.js`
- `database/migrations/007_scheduling_core.sql`
- `src/components/patient/appointments/BookingView.tsx`
- `src/components/patient/appointments/AppointmentsModule.tsx`
- `src/lib/api/patient.ts`
- `Backend/tests/aiScheduling.test.js`
- `Backend/tests/scheduling.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
