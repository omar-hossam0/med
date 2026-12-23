# Patient frontend → API mapping

Companion to `Data dump files/PATIENT_FRONTEND_INTEGRATION_REPORT.md`. For each integrated page:
component paths, API functions, query parameters, mutation payloads, response
mapping, refresh behaviour, empty state and error handling.

Client: `src/lib/api/patient.ts` (all calls go through `request()` in
`src/lib/api/admin.ts`).

---

## 1. Shared infrastructure

| File | Purpose |
|---|---|
| `src/lib/api/patient.ts` | `patientApi`, `notificationApi`, DTO types, `describeApiError` |
| `src/lib/patient/useResource.ts` | `{ data, error, loading, loaded, reload }` |
| `src/lib/patient/PatientDataProvider.tsx` | `profile`, `dashboard`, `notifications`, `unreadCount`, `refresh`, `refreshDashboard`, `refreshNotifications`, `applyNotificationRead`, `setProfile` |
| `src/lib/patient/adapters.ts` | `toUiDoctor(s)`, `toUiDepartment(s)`, `toUiAppointment(s)`, `toUiLabResult(s)` |
| `src/components/patient/states.tsx` | `SectionSkeleton`, `InlineSkeleton`, `ErrorPanel`, `EmptyPanel`, `UnavailableNote` |

`usePatientData()` is available anywhere inside `/patient/*` (the provider wraps the
patient layout).

---

## 2. Dashboard — `/patient/dashboard`

**Components:** `DashboardGreeting`, `DashboardStats`, `DashboardPanels`
(`RecentAppointmentsCard`, `FollowUpsCard`, `QuickActionsCard`),
`DashboardLowerPanels` (`RecentLabResultsCard`, `MyDoctorsCard`,
`NotificationsCard`).

| Item | Source |
|---|---|
| Name / greeting | `profile.full_name` → `dashboard.patient.fullName` → `user.full_name` |
| Date chip | client clock (`toLocaleDateString`) |
| Next appointment | `dashboard.nextAppointment` — `date`, `time`, `doctor`, `specialty`, `location`, `address`, `status`, `pendingConfirmation` |
| Stat cards | `dashboard.dashboardStats[]` → `{ key, label, value, icon, tone }` |
| Recent appointments | `dashboard.recentAppointments[]` (max 5) |
| Lab card | `dashboard.labResults[]` (max 5) |
| Care team | `dashboard.careTeam[]` |
| Quick actions | `dashboard.quickActions[]` → routes `book` / `prescriptions` / `labs` / `records` |
| Notifications card | `notifications[]` + `unreadCount` |
| Follow-ups card | `patientApi.listFollowUps()` (own fetch) |

**Refresh:** `refreshDashboard()` after any booking / reschedule / cancel;
`refreshNotifications()` after a failed mark-read.

**Empty states:** "No upcoming appointment" (+ Book CTA), "No appointments yet",
"No lab results yet", "No care team yet", "No notifications", "No follow-up
recommendations".

**Errors:** `ErrorPanel` with Retry (follow-ups card, notifications card).

**Deliberately absent:** `vitals` (always `[]`), `patientMessages` (always `[]`),
`unreadMessageCount` (always `0`).

---

## 3. My Doctors — `/patient/my-doctors`

**Components:** `MyDoctorsModule` → `DoctorDirectory` → `DoctorCard`;
`DoctorProfileView`.

| Call | Params |
|---|---|
| `patientApi.listDoctors()` | none (full verified roster) |
| `patientApi.listDepartments()` | none |

**Mapping:** `toUiDoctors()` / `toUiDepartments()`. `weekly` keys are converted
from string weekday to numeric. `rating`/`reviews` stay `0` and the UI hides them.

**Client-side filtering** over the real array: department, free-text (name, title,
specialty, department, clinic, city, services, tags), city, consultation type
(`supportsInPerson` / `supportsOnline`), availability (`weekly` via
`worksOnDay` / `worksThisWeek`). Department counts are computed from the real
roster.

**Deep link:** `?doctor=<id>`; the module resolves it against the fetched roster and
falls back to the directory if the doctor no longer exists.

**Booking hand-off:** `onBook` → `/patient/appointments?view=book&doctor=<id>`.

**Empty:** "No doctors are available yet" (roster empty) and "No doctors match your
search" (filters).

**Errors:** `ErrorPanel` + Retry.

---

## 4. Availability — inside the booking view

| Call | Params |
|---|---|
| `patientApi.getSlots()` | `doctor_id`, `date` (`YYYY-MM-DD`), `consultation_type` (`in_person` \| `online`) |

Response: `{ date, consultation_type, timezone, slots: [{ startsAt, endsAt, time, available }] }`.

Called whenever doctor, date or consultation type changes. Slots are **never**
generated client-side. `time` (`HH:MM`) is the display label; `startsAt` / `endsAt`
are the ISO boundaries sent back on booking.

**Empty:** "No available times on this date. Please choose another day."

---

## 5. Booking — `POST /api/patient/appointments`

**Payload**

```json
{
  "doctor_id": "<uuid>",
  "consultation_type": "in_person",
  "requested_start_at": "2026-12-02T09:00:00.000Z",
  "requested_end_at": "2026-12-02T09:30:00.000Z",
  "reason": "Follow-up",
  "patient_notes": "Prefer morning"
}
```

`specialty_id` is **not** sent — the backend derives it from the doctor.
`clinic_location_id` is omitted and defaults to the doctor's primary clinic.

**Response:** `{ success, appointment }` → `toUiAppointment()`, inserted at the top
of the list; the success overlay shows the real `statusLabel`.

**Conflict:** `409 slot_taken` → message shown, availability re-fetched, patient
returns to step 1.

**After success:** `refreshDashboard()`.

---

## 6. Appointments — `/patient/appointments`

**Components:** `AppointmentsModule` → `AppointmentsList`,
`AppointmentDetailsView`, `BookingView`, `RescheduleModal`, `CancelModal`,
`BookingSuccessModal`.

| Call | Params |
|---|---|
| `patientApi.listAppointments()` | `{ limit: 200 }` (backend default ordering) |
| `patientApi.listDoctors()` | for doctor display records |

**Mapping:** `toUiAppointments()` → `{ id, reference, doctorId, startsAt: Date,
durationMinutes, consultationType, status, statusLabel, pendingConfirmation,
version, reason, notes, cancellationReason }`.

**Status display:** the badge renders `statusLabel` (Awaiting confirmation /
Confirmed / Checked in / In progress / Completed / Cancelled / Did not attend /
Rescheduled). Tabs still use the coarse `status` bucket.

**Deep links:** `?view=book&doctor=<id>`, `?appointment=<id>` (also accepts
`?view=details&id=`).

**Reschedule — `POST …/:id/reschedule`**

```json
{ "version": 2, "requested_start_at": "…", "requested_end_at": "…", "reason": "Patient requested a new slot" }
```

Response carries the replacement appointment; the UI inserts it and marks the
original "Rescheduled".

**Cancel — `POST …/:id/cancel`**

```json
{ "version": 2, "cancellation_reason": "Schedule conflict", "notes": "optional" }
```

`cancellation_reason` ∈ `Schedule conflict | Feeling better | Found another provider |
Financial reasons | Other`.

**After either mutation:** `refreshDashboard()`; list state replaced by the
server's response.

**Empty:** "No appointments found" (existing empty state).

**Errors:** `ErrorPanel` + Retry when the list fails and is empty; mutation errors
surface as the toast with the backend message.

---

## 7. Lab results — `/patient/lab-results` and `/patient/lab-results/[id]`

| Call | Params |
|---|---|
| `patientApi.listLabResults()` | none (search + status filtered client-side) |
| `patientApi.getLabResult(id)` | path param |

Response: `{ labResults, counts: { total, normal, attention, pending } }`.

**Mapping:** `toUiLabResults()`; `status` may be `"Normal" | "Abnormal" | "Pending"`.
A pending order renders the neutral "Pending" badge — never "Normal".

**Detail page:** client component; 404 → "This lab result is not available in your
account."

**Empty:** "No lab results yet" / "No tests match your filters".

---

## 8. Prescriptions — `/patient/prescriptions` and `/patient/prescriptions/[id]`

| Call | Params |
|---|---|
| `patientApi.listPrescriptions()` | none |
| `patientApi.getPrescription(id)` | path param |

Response: `{ prescriptionRecords, medications, counts, prescriptions }`.

**Mapping:** records are used directly (the backend serializer matches the UI
contract); `doctorId: null` is normalised to `""` so no doctor is invented.

**Detail page:** client component passing `prescriptionRecord` + `medications` into
`PrescriptionDetail`; 404 → "This prescription is not available in your account."

**Empty:** the existing per-tab empty states.

---

## 9. Medical records — `/patient/medical-records`

| Call | Params |
|---|---|
| `patientApi.getMedicalRecords()` | none (filters applied client-side) |

Response: `{ entries, stats, pagination }`.

**Counters:** `overview = stats.total`, `total = visits + prescriptions + labs`,
`imaging = 0`, `documents = 0` (no table).

**Known gap:** the detail views still resolve through fixture lookups, so opening a
real entry renders "not found". Mapping `GET /medical-records/:type/:id` onto
`VisitView` / `ReportsView` / `PrescriptionView` / `LabResultView` is the next task.

---

## 10. Follow-ups — dashboard card

| Call | Params |
|---|---|
| `patientApi.listFollowUps()` | none |
| `patientApi.selectProposal(id)` | path param, empty body |

Response: `{ followUps, proposals }`. Only `proposed | selected | booked` proposals
are returned; expired ones are absent.

**Selection** → reloads the card. Copy states explicitly that selection is not a
booking.

**Empty:** "No follow-up recommendations".

---

## 11. Notifications — topbar + dashboard card

| Call | Params |
|---|---|
| `notificationApi.list({ limit: 10 })` | — |
| `notificationApi.unreadCount()` | available, not polled |
| `notificationApi.markRead(id)` | path param |

Badge renders only when `unreadCount > 0`. Marking read calls the API first, then
applies `applyNotificationRead(id)` locally (badge decrement, row marked read). On
failure it calls `refreshNotifications()` so the badge cannot drift.

**Navigation:** `relatedEntityType === "appointment"` →
`/patient/appointments?appointment=<id>`; `"medical_report"` →
`/patient/medical-records?report=<id>`; otherwise the row is a non-navigating
button.

---

## 12. Unsupported routes

`Messages`, `Billing & Payments`, `Profile`, `Settings` have no `href` in
`PatientSidebar`, so they open the existing "coming soon" notice. They carry no
counts, no lists and no forms.
