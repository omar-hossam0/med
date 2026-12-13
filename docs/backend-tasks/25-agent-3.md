[Backend task index](README.md)  /  Phase 5 · Clinical evidence and follow-up

# T25 · Turn authorized follow-up proposals into bookings

Carry an authorized follow-up recommendation through patient selection and conflict-checked staff booking without exposing unreviewed clinical advice.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend + AI + frontend |
| Inputs | [T06](06-appointment-queue.md), [T10](10-agent-1.md) |
| Used by | [T29](29-integration-tests.md) |
| Guide coverage | B0 |

## Current behavior

`followUpScheduling` checks an approved source and can insert recommendations and proposals. The patient follow-up list currently includes recommendations across statuses. The existing booking path checks selected proposals and revalidates the slot.

## Scope and decisions

Agent 3 concerns follow-up after clinical review. It does not replace the staff batch scheduler. No confirmation should occur solely because a model or patient selected a time.

## Implementation checklist

- [ ] Define the permitted approved source and how the doctor authorizes the exact recommendation. Check that the recommendation follows the same patient and consultation. Withhold any unapproved generated narrative from patient lists, detail and notifications.
- [ ] Use the existing follow-up scheduling contract for the worker. Validate due date, interval, doctor, location, encounter type and expiry. Reuse authoritative availability and avoid proposals based on invented times.
- [ ] Keep recommendation, acceptance or decline, slot proposal, patient selection and confirmation separate. Decide whether proposals may be created early but hidden. Check parent status at both selection and booking.
- [ ] Use the patient’s own selection route and the authorized staff booking route. Recheck expiry, patient, doctor, availability and competing offers under lock. Exclude only the selected proposal from its own conflict check.
- [ ] Commit appointment, consultation, follow-up status, proposal linkage, audit and notification together. Retire incompatible sibling offers according to the agreed policy and preserve history.

## Acceptance checks

- [ ] A pending or declined clinical recommendation cannot leak through patient follow-ups or messages. A patient cannot select another patient’s offer.
- [ ] A selected slot remains unbooked until staff confirmation. Expired, superseded or newly occupied slots are refused without partial state.
- [ ] Two staff confirmations or competing sibling selections do not create duplicate bookings. A successful confirmation links one appointment and consultation to the correct follow-up.

## Completion evidence

Deliver a state table, disclosure policy and isolated walkthrough including a conflicting slot. If no time is available, preserve the approved recommendation and support manual scheduling.

## Repository starting points

- `Backend/services/agentService.js`
- `Backend/services/followUpService.js`
- `Backend/services/staffFollowUpService.js`
- `Backend/services/schedulingService.js`
- `Backend/routes/patientRoutes.js`
- `Backend/routes/doctorRoutes.js`
- `Backend/routes/staffRoutes.js`
- `database/migrations/010_followups_proposals.sql`
- `src/components/doctor/consultation/FollowUpStep.tsx`
- `Backend/tests/scheduling.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
