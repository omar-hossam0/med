# Medora — Patient API handoff (canonical)

**Date:** 30 November 2026
**Scope:** every `/api/patient/*` endpoint, the shared endpoints patients use
(`/api/auth/*`, `/api/notifications/*`), and the cross-role endpoints that complete the
patient workflow (staff confirmation and follow-up booking).
**Status:** implemented and mounted. This document describes the API as the code behaves, not
as an earlier plan described it.

> This file is the authoritative patient contract. `docs/FRONTEND_API_HANDOFF.md` keeps a
> short summary and points here for the detail; if the two ever disagree, this file wins.

---

## 1. Conventions

| Rule | Value |
|---|---|
| Base URL | relative `/api/...` (Next rewrites to `http://localhost:5000/api/...`) |
| Session | HttpOnly `medora_session` cookie; `credentials: "include"` |
| CSRF | every non-GET echoes the readable `medora_csrf` cookie in `x-csrf-token` |
| Request bodies | **snake_case** |
| Responses | **camelCase** UI-shaped objects, wrapped by the controller as `{ success: true, ...payload }` |
| Dates | ISO-8601 strings (`2026-12-02T09:00:00.000Z`); date-only fields are `YYYY-MM-DD` |
| Errors | `{ error, message, code?, errors? }` with the HTTP status |
| Empty data | honest `null` / `[]` / `0`. Nothing is invented to fill a UI state |

### Error codes patients can receive

| Code | HTTP | Meaning |
|---|---|---|
| `validation_error` | 400 | invalid input; `errors[]` lists each field |
| `unauthorized` | 401 | no/invalid/expired session |
| `forbidden` | 403 | role or permission missing |
| `not_found` | 404 | missing **or not owned by this patient** (deliberately indistinguishable) |
| `slot_taken` | 409 | interval no longer available |
| `version_conflict` | 409 | optimistic concurrency lost; reload |
| `invalid_appointment_transition` | 409 | status does not allow this operation |
| `status_unchanged` | 409 | already in the requested status |
| `proposal_expired` | 409 | follow-up proposal past `expires_at` |
| `dependency_conflict` | 409 | referenced record (doctor/specialty) is no longer usable |
| `report_not_approved` | 409 | publish attempted without an approved version |
| `rate_limited` | 429 | clinical read/mutation limiter |

---

## 2. Authentication

### `POST /api/auth/register` — public

Patient self-registration. The only publicly creatable role.

```json
{
  "full_name": "Omar Hossam",
  "email": "omar@example.com",
  "password": "PatientPassword123",
  "date_of_birth": "1994-03-18",
  "phone": "+20 100 123 4567",
  "gender": "male"
}
```

`date_of_birth`, `phone`, `gender` are **optional**. `gender` accepts
`female | male | other | non_binary | undisclosed | prefer_not_to_say`; `other` is stored as
`non_binary`, `undisclosed` as `prefer_not_to_say`.

Anything else in the body (`role`, `roles`, `status`, `created_by`, …) is ignored — the role is
assigned server-side.

`201`

```json
{
  "success": true,
  "message": "Patient account registered successfully. You can now sign in.",
  "user": {
    "id": "…", "full_name": "Omar Hossam", "email": "omar@example.com",
    "status": "active", "roles": ["patient"], "created_at": "…",
    "profile": { "date_of_birth": "1994-03-18", "phone": "+20 100 123 4567", "gender": "male", "completed": true }
  }
}
```

- `409` duplicate email (case-insensitive).
- The user, the `patient` role assignment and the `patient_profiles` row are created in **one
  transaction**; any failure rolls all three back.
- Registration does **not** create a session. Sign in afterwards.
- `profile.completed` is `true` only when date of birth, phone and gender are all present.

### `POST /api/auth/login` — public

```json
{ "email": "omar@example.com", "password": "PatientPassword123" }
```

`200` sets `medora_session` (HttpOnly) and `medora_csrf` (readable) and returns
`{ success, message, user, csrfToken }`. `401` for bad credentials **and** for inactive accounts
(the message differs; the account existence is not disclosed).

### `GET /api/auth/me` — session

`{ success, user: { id, full_name, email, status, roles[], permissions[] } }`. `401` when the
session is missing, expired or revoked.

### `POST /api/auth/logout` — session

Revokes the session server-side and clears both cookies.

---

## 3. Profile

### `GET /api/patient/profile`

Own profile only; identity comes from the session, never from the request.

```json
{
  "success": true,
  "profile": {
    "id": "…", "full_name": "Omar Hossam", "email": "omar@example.com",
    "date_of_birth": "1994-03-18", "phone": "+20 100 123 4567",
    "gender": "male", "profile_completed_at": "…", "completed": true
  }
}
```

### `PATCH /api/patient/profile`

Allowlist: `date_of_birth`, `phone`, `gender`. Any other key is ignored — roles, status,
verification, email and ownership identifiers are not writable.

```json
{ "phone": "+20 100 999 8888", "gender": "prefer_not_to_say" }
```

Returns the updated `profile`. `profile_completed_at` is set once all three fields are present and
is never cleared afterwards. Writes `patient.profile_updated` to the audit log.

---

## 4. Directory

### `GET /api/patient/doctors`

Query: `search`, `specialty`, `department`, `location`, `consultation_type` (`in_person|online`).

Returns only `users.status='active'` **and** `doctor_profiles.verification_status='verified'`.

```json
{
  "success": true,
  "doctors": [{
    "id": "…", "name": "Dr. Ahmed Test", "title": "Consultant Cardiologist",
    "specialty": "Cardiology", "department": "Cardiology", "departmentId": "cardiology",
    "verified": true, "rating": 0, "reviews": 0, "years": 12,
    "experience": "12 years of experience", "languages": [], "bio": "…",
    "tags": [], "services": [], "clinic": "Medora Clinic", "address": "…", "city": "Cairo",
    "supportsInPerson": true, "supportsOnline": false, "photoUrl": null, "featured": false,
    "weekly": { "1": [{ "start": "09:00", "end": "13:00" }] }, "patientReviews": []
  }],
  "total": 1
}
```

`rating`/`reviews` are `0` because no review table exists — that is a true zero, not a score.

### `GET /api/patient/doctors/:id`

Same object under `doctor`. `404` if not active/verified.

### `GET /api/patient/departments`

`{ departments: [{ id: "<slug>", name, icon, tone, blurb }] }` for active departments only.

---

## 5. Availability

### `GET /api/patient/availability/slots?doctor_id=<uuid>&date=YYYY-MM-DD&consultation_type=in_person`

```json
{
  "success": true, "date": "2026-12-02", "consultation_type": "in_person",
  "timezone": "Africa/Cairo",
  "slots": [{ "startsAt": "…T07:00:00.000Z", "endsAt": "…T07:30:00.000Z", "time": "09:00", "available": true }]
}
```

- Derived from `doctor_availability` for that weekday minus `doctor_time_off`, minus appointments
  whose status is not `cancelled | no_show | rescheduled`, minus proposals in
  `proposed | selected`.
- One-hour lead time applies: a slot starting in under an hour is `available: false`.
- `slot_minutes` per window drives the step (not hard-coded to 30).
- Past dates → `400 validation_error`. No availability → `slots: []` (honest empty).
- Slots carry **no** information about which patient occupies a taken interval.

---

## 6. Appointments

### `POST /api/patient/appointments`

```json
{
  "doctor_id": "…",
  "consultation_type": "in_person",
  "requested_start_at": "2026-12-02T09:00:00Z",
  "requested_end_at": "2026-12-02T09:30:00Z",
  "reason": "Follow-up on blood pressure",
  "patient_notes": "Prefer morning",
  "specialty_id": "…",
  "clinic_location_id": "…"
}
```

- `doctor_id`, `consultation_type`, `requested_start_at`, `requested_end_at` are required.
- `specialty_id` is **derived from the doctor's profile**. If supplied it must match, otherwise
  `400`. (Previously it was a required client field, which allowed an appointment to be stored
  under the wrong specialty.)
- `clinic_location_id` defaults to the doctor's primary clinic.
- Created as `status='requested'` — a **request**, never a confirmation.
- Availability is re-validated inside the transaction (`409 slot_taken`).
- Side effects, same transaction: care relationship, `appointment.created` + first timeline row,
  notification to every active receptionist.

`201` → `{ success, appointment }`.

### `GET /api/patient/appointments`

Query: `status` (exact DB status), `tab` (`Upcoming|Completed|Cancelled`, case-insensitive),
`limit` (≤200, default 50), `offset`. Filtering and paging run in SQL.

```json
{ "appointments": [ /* Appointment */ ], "pagination": { "total": 3, "limit": 50, "offset": 0, "returned": 3, "hasMore": false } }
```

### `GET /api/patient/appointments/:id`

`{ appointment, timeline: [TimelineEntry] }`. `404` for another patient's appointment.

### `GET /api/patient/appointments/:id/timeline`

`{ timeline: [{ id, fromStatus, toStatus, reason, changedByUserId, changeSource, changedAt }] }`.

### Appointment object

```json
{
  "id": "…", "reference": "MDR-1A2B3C4D",
  "doctorId": "…", "doctorName": "Dr. Ahmed Test", "specialty": "Cardiology",
  "startsAt": "…", "endsAt": "…", "durationMinutes": 30,
  "consultationType": "In-Person",
  "status": "Upcoming",
  "rawStatus": "requested",
  "statusLabel": "Awaiting confirmation",
  "pendingConfirmation": true,
  "confirmed": false,
  "version": 1,
  "reason": "…", "notes": "…", "cancellationReason": "…",
  "location": "Medora Clinic", "address": "…", "createdAt": "…"
}
```

- `status` is the coarse tab bucket (`Upcoming | Completed | Cancelled`) and is unchanged from
  before, so existing tab logic keeps working.
- `statusLabel` is the precise workflow state: `Awaiting confirmation | Confirmed | Checked in |
  In progress | Completed | Cancelled | Did not attend | Rescheduled`.
- `pendingConfirmation` / `confirmed` are the booleans to branch on. **A pending request is never
  `confirmed`.**
- `internalNotes` is never present in a patient response.

### `POST /api/patient/appointments/:id/reschedule`

```json
{ "version": 1, "requested_start_at": "…", "requested_end_at": "…", "reason": "…" }
```

`version` required. Allowed from `requested | pending_confirmation | confirmed | checked_in`.

The original row is **kept** and moves to `rescheduled`; a new row is created with
`rescheduled_from_appointment_id` pointing at it, in the same transaction. Returns
`{ appointment: <replacement>, supersededAppointmentId }`.

### `POST /api/patient/appointments/:id/cancel`

```json
{ "version": 1, "cancellation_reason": "Schedule conflict", "notes": "optional" }
```

`cancellation_reason` ∈ `Schedule conflict | Feeling better | Found another provider |
Financial reasons | Other`. Allowed from `requested | pending_confirmation | confirmed`.
Nothing is deleted; `cancelled_at`, `cancelled_by_user_id`, `cancellation_reason` are recorded and
the interval stops blocking availability.

---

## 7. Medical records

### `GET /api/patient/medical-records`

Query: `type` (`visit|prescription|lab|imaging|document|report`), `search`, `limit`, `offset`.

```json
{
  "entries": [{ "key": "visit:…", "type": "visit", "id": "…", "title": "Cardiology consultation",
                "subtitle": "…", "facility": "…", "date": "2026-11-20", "status": "Completed",
                "searchText": "…" }],
  "stats": { "total": 1, "visits": 1, "prescriptions": 0, "labs": 0, "reports": 0, "imaging": 0, "documents": 0 },
  "pagination": { "total": 1, "limit": 50, "offset": 0, "returned": 1, "hasMore": false }
}
```

`imaging` and `documents` are always `0`: no table backs them (decisions D-10/D-11). They are
reported as empty, never fabricated.

### `GET /api/patient/medical-records/:type/:id`

`type` must be in the allowlist (never interpolated into SQL). `visit` → `Visit`,
`prescription` → `Prescription`, `lab` → `LabResult`, `report` → `Report`. `imaging`/`document`
return `404` because no record can exist.

### `GET /api/patient/lab-results`

```json
{
  "labResults": [ /* LabResult */ ],
  "counts": { "total": 4, "normal": 2, "attention": 1, "pending": 1 }
}
```

`?status=Normal|Abnormal|Pending` filters. `preliminary` and superseded analytes are excluded.

**LabResult**

```json
{
  "id": "…", "name": "Complete Blood Count", "date": "2026-11-20", "facility": "…",
  "category": "Laboratory",
  "status": "Normal",
  "resultState": "resulted",
  "doctorId": "…", "relatedVisitId": "…", "specimen": "", "method": "",
  "collectedAt": "…", "reportedAt": "…", "notes": "",
  "results": [{ "name": "Hemoglobin", "value": "13.4", "unit": "g/dL", "referenceRange": "12–16", "status": "Normal" }],
  "trends": [{ "label": "Hemoglobin", "unit": "g/dL", "range": [0,0], "points": [{ "date": "…", "value": 13.4 }] }]
}
```

- `status` is `Pending` when the order has no final analyte. **An ordered test is never reported as
  "Normal".** `resultState` makes it explicit: `ordered` vs `resulted`.
- `reportedAt` is `null` while pending.

### `GET /api/patient/lab-results/:id`

`{ labResult: { …LabResult, reportId?, observations[] } }`. `reportId` is only set when a published
Report 1 exists for the **same consultation**.

### `GET /api/patient/prescriptions` · `/prescriptions/:id` · `/medications`

Prescriptions are derived from `patient_medications` — there is no prescriptions table. A
"prescription record" groups medications by source report version + prescriber.

```json
{
  "prescriptionRecords": [ /* PrescriptionRecord */ ],
  "medications": [ /* Medication */ ],
  "counts": { "activePrescriptions": 1, "totalPrescriptions": 1, "currentMedications": 2,
              "refillsSoon": 0, "allPrescriptions": 1, "myMedications": 2, "history": 0 },
  "prescriptions": [ /* alias of prescriptionRecords */ ]
}
```

`GET /medications` returns `{ medications, activeMedications, todaySchedule }`. `todaySchedule` is
built only from persisted `frequency` values; there is no administration ledger, so no dose history
is invented. `refillsSoon` is `0` because refills do not exist.

---

## 8. Reports and transcripts

### `GET /api/patient/reports`

Only `report_type='report_1_patient_summary'` **and** `publication_state='published'` **and** the
published version `review_decision='approved'`. Report 2, Report 3, drafts, rejected versions,
approved-but-unpublished reports and newer unpublished revisions are all excluded. A withdrawn
report disappears (its state is no longer `published`).

### `GET /api/patient/reports/:id`

Same rules plus `rv.review_decision='approved'`, scoped to the patient. Adds `content`/`sections`
from the published version only.

| Report condition | Visible |
|---|---|
| Report 1 draft / awaiting review / rejected | no |
| Report 1 approved, unpublished | no |
| Report 1 approved + published | **yes** |
| New unpublished revision of a published report | no (the published version is served) |
| Report 1 withdrawn | no |
| Report 2 / Report 3 | no |

### `GET /api/patient/transcripts/:id`

Returns `{ transcript, approvedVersion }` only when the transcript itself is `approved` **and** an
approved version exists. Draft and internal revisions are not exposed. The disclosure rule was not
changed by this pass — it remains "doctor-approved transcript only". Whether patients should see
approved transcripts at all is still an open product decision (§J of the implementation report).

---

## 9. Follow-ups

### `GET /api/patient/follow-ups`

```json
{
  "followUps": [{ "id": "…", "patientUserId": "…", "doctorUserId": "…", "consultationId": "…",
                  "recommendation": "Review in 3 months", "recommendedIntervalDays": 90,
                  "dueOn": "2027-02-20", "status": "scheduling", "createdAt": "…" }],
  "proposals": [{ "id": "…", "followUpId": "…", "doctorId": "…", "consultationType": "in_person",
                  "startsAt": "…", "endsAt": "…", "expiresAt": "…", "status": "proposed",
                  "bookedAppointmentId": null, "createdAt": "…" }]
}
```

`proposals` includes `proposed | selected | booked` only. A recommendation, a proposal and a
booking are three distinct states and are never collapsed.

### `POST /api/patient/appointment-proposals/:id/select`

No body required. `proposed → selected`, only while `expires_at` is in the future.

`{ proposal }`. **Selection is not a booking** — the appointment does not exist yet, and
`bookedAppointmentId` stays `null` until staff book it. Notifies every active receptionist.

Errors: `404` (not yours / missing), `409 invalid_appointment_transition` (not `proposed`),
`409 proposal_expired`.

---

## 10. Notifications

### `GET /api/notifications`

Query: `unread=true`, `limit`, `offset`. Always scoped to `recipient_user_id = session user`.

```json
{
  "notifications": [{ "id": "…", "category": "appointment", "channel": "in_app",
                      "title": "Appointment confirmed", "body": "…", "status": "sent",
                      "readAt": null, "createdAt": "…", "relatedEntityType": "appointment",
                      "relatedEntityId": "…", "icon": "calendar", "tone": "teal",
                      "text": "Appointment confirmed", "time": "…" }],
  "unreadCount": 2,
  "pagination": { "total": 5, "limit": 50, "offset": 0, "returned": 5, "hasMore": false }
}
```

### `GET /api/notifications/unread-count`

`{ unreadCount: 2 }`.

### `PATCH /api/notifications/:id/read`

`{ notification }`. `404` if the notification belongs to someone else. Re-marking a read
notification is a no-op.

**Patient notification producers (all server-side):**

| Event | Recipient |
|---|---|
| Appointment requested / rescheduled / cancelled by the patient | receptionists |
| Appointment confirmed by staff | patient |
| Follow-up slots proposed | patient |
| Follow-up slot selected | receptionists |
| Follow-up appointment booked | patient |
| Report 1 published | patient |

---

## 11. Dashboard

### `GET /api/patient/dashboard`

One aggregation, every query scoped to the session user.

```json
{
  "dashboard": {
    "patient": { "id": "…", "firstName": "Omar", "lastName": "Hossam", "fullName": "Omar Hossam", "role": "Patient", "avatar": null },
    "today": "Mon, Nov 30, 2026",
    "nextAppointment": { "id": "…", "doctor": "…", "specialty": "…", "date": "2026-12-02", "time": "09:00",
                         "location": "…", "address": "…", "status": "confirmed", "pendingConfirmation": false },
    "recentAppointments": [{ "id": "…", "doctor": "…", "specialty": "…", "date": "…", "time": "…", "status": "Upcoming", "startsAt": "…" }],
    "activePrescriptions": [{ "id": "…", "medication": "…", "dosage": "…", "status": "Active" }],
    "vitals": [],
    "quickActions": [{ "key": "book", "label": "Book Appointment", "icon": "calendar-plus" }],
    "medicalRecords": [{ "id": "…", "title": "…", "doctor": "…", "date": "…", "icon": "stethoscope" }],
    "labResults": [{ "id": "…", "name": "…", "date": "…", "status": "Normal", "icon": "flask", "tone": "teal" }],
    "careTeam": [{ "id": "…", "name": "…", "specialty": "…" }],
    "patientMessages": [],
    "unreadMessageCount": 0,
    "notifications": { "unreadCount": 2, "recent": [ /* Notification */ ] },
    "followUps": { "count": 1, "pendingProposals": 2, "items": [{ "id": "…", "doctor": "…", "recommendation": "…", "dueOn": "…", "recommendedIntervalDays": 90, "status": "scheduling" }] },
    "counts": {
      "confirmedUpcomingAppointments": 1, "pendingRequests": 1, "completedVisits": 3,
      "publishedReports": 2, "activeMedications": 2, "resultedLabs": 4,
      "openFollowUps": 1, "pendingProposals": 2, "unreadNotifications": 2
    },
    "dashboardStats": [
      { "key": "appointments", "label": "Upcoming Appointments", "value": 1, "icon": "calendar", "tone": "teal" },
      { "key": "records", "label": "Medical Records", "value": 5, "icon": "file", "tone": "blue" },
      { "key": "prescriptions", "label": "Active Prescriptions", "value": 2, "icon": "pill", "tone": "amber" },
      { "key": "labs", "label": "Lab Results", "value": 4, "icon": "flask", "tone": "violet" }
    ]
  }
}
```

Counter definitions (all computed in SQL with explicit filters):

| Counter | Definition |
|---|---|
| `confirmedUpcomingAppointments` | `status IN (confirmed, checked_in, in_progress)` |
| `pendingRequests` | `status IN (requested, pending_confirmation)` — **never** counted as confirmed |
| `completedVisits` | `consultations.status='completed'` |
| `publishedReports` | Report 1, `published`, with a `published_version_id` |
| `activeMedications` | `patient_medications.status='active' AND superseded_by_id IS NULL` |
| `resultedLabs` | orders that have at least one final, non-superseded analyte |
| `openFollowUps` | `recommended / accepted / scheduling` |
| `pendingProposals` | proposals still `proposed` and not expired |

`nextAppointment` is the **nearest** upcoming appointment (SQL `ORDER BY … ASC LIMIT 1`). The
previous implementation searched a descending slice, so it returned the furthest one.

`vitals`, `patientMessages` and `unreadMessageCount` remain honest empties: no vitals or messaging
tables exist.

---

## 12. Cross-role endpoints (not patient-callable)

| Method | Path | Guard |
|---|---|---|
| POST | `/api/staff/appointments/:id/confirm` | receptionist/staff + `appointments.manage` |
| POST | `/api/staff/appointments/:id/check-in` | same |
| POST | `/api/staff/appointments/:id/start` | receptionist/staff **or** doctor |
| POST | `/api/staff/appointments/:id/complete` | receptionist/staff **or** doctor |
| POST | `/api/staff/appointments/:id/no-show` | receptionist/staff + `appointments.manage` |
| PATCH | `/api/staff/appointments/:id/schedule` | receptionist/staff + `appointments.manage` |
| POST | `/api/staff/appointment-proposals/:id/book` | receptionist/staff + `appointments.manage` |
| POST | `/api/doctor/follow-ups/:id/accept` \| `/decline` \| `/proposals` | doctor + care access |
| POST | `/api/doctor/report-versions/:id/review` | doctor + report access |
| POST | `/api/doctor/reports/:id/publish` \| `/withdraw` | doctor + report access |

A patient session on any of these receives `403`. There is no patient endpoint that confirms,
checks in, starts or completes a consultation.

**`POST /api/staff/appointments/:id/confirm`** now re-validates the interval immediately before the
transition (doctor still active/verified, no time-off, no conflicting appointment or live
proposal). A doctor who went on leave after the request was made therefore blocks the confirmation
with `409 slot_taken` instead of producing an overlapping confirmed booking.

---

## 13. Unsupported patient fields (do not invent)

| UI expectation | Reality |
|---|---|
| Doctor ratings, reviews, prices | no table — `rating: 0`, `reviews: 0`, no price field |
| Vitals | no table — `vitals: []` |
| Imaging / uploaded documents | no table — `0` / `404` |
| Refills, pharmacy, dispensing | not implemented — `refillsSoon: 0`, no fields |
| Medication adherence / dose history | no ledger — `todaySchedule` only |
| Prescription numbers | not stored — `id` is a derived group hash |
| Report 3 content | policy unresolved — never exposed |
| Messaging | no table — `patientMessages: []` |

---

## 14. Open decisions carried forward

1. **Transcript disclosure.** `/api/patient/transcripts/:id` returns doctor-approved transcripts.
   Whether patients should see transcripts at all, and in what form, is not decided.
2. **Report 3.** Purpose, recipient and storage are unresolved; it stays hidden.
3. **Pending-request slot reservation.** A `requested` appointment currently blocks its interval.
   That is the existing policy, not a new one.
4. **Rescheduling a `checked_in` appointment** is allowed by the current state model; no policy
   decision has been made to forbid it.
