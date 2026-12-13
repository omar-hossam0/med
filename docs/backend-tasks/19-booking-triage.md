[Backend task index](README.md)  /  Phase 4 · AI scheduling

# T19 · Return urgent booking feedback within a time limit

Return the agreed urgent response immediately after a successful booking when the scheduler supplies a validated level-1 result.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend + AI + frontend |
| Inputs | [T18](18-flexible-requests.md) |
| Used by | [T29](29-integration-tests.md) |
| Guide coverage | B5 D6 F11 |

## Current behavior

Current creation returns an appointment and performs no synchronous classification. The batch client uses its configured request budget and retry policy. The UI success handler currently discards additional response fields.

## Scope and decisions

The appointment must survive scheduler errors and logging outages. Do not persist a batch run for this check. Wording, clinician routing and escalation policy need appropriate product and clinical review before live use.

## Implementation checklist

- [ ] Run a separate one-case check only after a successful commit. Cover both timed and flexible requests. Reuse minimized input and governance checks. Skip the call when disabled, unauthorized, unconfigured or missing usable input.
- [ ] Add a per-call deadline to the client. Target four seconds total per the guide, with no batch retries. Abort network work on deadline, clear timers and prevent a delayed result from mutating the completed response.
- [ ] Pass one request and an empty `freedate` list. Require a single matching result with consistent level and escalation status. Return the existing 201 appointment payload with optional `emergency.level` and approved localized message only for a valid level 1.
- [ ] Keep generic emergency guidance visible before submission. Have the frontend preserve the appointment and replace routine success copy for the urgent result. Never characterize absence of the field as a safety clearance.
- [ ] Record a safe outcome and duration without case text or full upstream output. Agree who receives and acknowledges an escalation, including timed bookings excluded from batch review. Design any persistent alert separately from scheduling runs.

## Acceptance checks

- [ ] Disabled or restricted configuration adds no outbound call. A rejected booking never calls triage. A timeout still returns 201 within the agreed budget with exactly one saved request.
- [ ] A validated level-1 fixture produces the urgent panel. A normal, malformed, mismatched or late result never creates a false confirmation, duplicate appointment or scheduling run.
- [ ] The form remains usable offline from AI. Both timed and flexible flows retain the appointment, and an audit failure cannot cause the client to retry a committed booking.

## Completion evidence

Attach fake-clock timings, request counts and the approved UI response example. If the scheduler is unavailable, preserve the permanent notice and ordinary booking without delaying the patient.

## Repository starting points

- `Backend/services/schedulingService.js`
- `Backend/services/aiSchedulingService.js`
- `Backend/integrations/schedulerClient.js`
- `Backend/controllers/patientController.js`
- `src/lib/api/patient.ts`
- `src/components/patient/appointments/AppointmentsModule.tsx`
- `src/components/patient/appointments/BookingView.tsx`
- `Backend/tests/aiScheduling.test.js`
- `Backend/tests/scheduling.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
