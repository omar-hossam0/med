# Handoff for Omar — Frontend Work Required

**From:** backend implementation pass, 2026-12-07
**Scope of this document:** every piece of work that is currently outstanding on the **frontend**, with the exact API contracts you can build against today.
**Status of the backend:** complete for all items below unless a line explicitly says *Blocked*. Every endpoint listed here is implemented, permission-gated, audited and covered by tests that actually run.
**Verification of the backend as of this handoff:** `test:reception` 35/0 · `test:schema` 120/0 · `test:offline` 58/0 · `scheduling` 8/0 · `patient` 9/0 · `clinical` 9/0 · `doctorWorkspace` 14/0 · `db:validate` OK.

---

## 0. Read this first

Three rules that will save you a rewrite:

1. **Do not change backend contracts to fit a screen.** If something is missing, say so and it gets added server-side. Every endpoint here has a test asserting its shape; changing it silently breaks the suite.
2. **The backend is the authorization boundary.** Hiding a button is not access control. If the UI shows an action, the endpoint still refuses it for the wrong role — that is intended.
3. **No synthetic data.** The three `*-preview-data.ts` files are gone and must not come back. Empty states are the correct output when the database has no rows. A plausible fake is a defect, not a placeholder.

### How the API behaves

All calls go through the shared `request()` helper in `src/lib/api/admin.ts`:

- It sends the session cookie (`credentials: "include"`) and, for any non-GET, the `x-csrf-token` header automatically. You never set that by hand.
- On a non-2xx it throws `ApiError` with `{ message, status, code, errors? }`. `code` is the machine-readable reason (`slot_taken`, `version_conflict`, `email_change_requires_patient`, …). Branch on `code`, never on the message text.
- Success responses are `{ success: true, ...payload }`.

---

## 1. Doctor availability page — **the blocker**

### Why it matters

Slot generation reads `doctor_availability`. Until a doctor has windows there, `GET /availability/slots` correctly returns `[]` and **no booking can be completed by anyone** — not by the receptionist wizard, not by the patient flow. This is the single item that makes the rest of the product demonstrable.

The backend endpoints already exist and are audited. **Nothing in the frontend calls them**: `src/lib/api/doctor.ts` has no availability function, and there is no schedule page.

### Where

| File | Change |
|---|---|
| `src/lib/api/doctor.ts` | Add the five functions below to `doctorApi`. |
| `src/app/doctor/availability/page.tsx` | New page (client component). |
| `src/components/doctor/DoctorSidebar.tsx` | Add a nav entry, e.g. `{ label: "Availability", icon: Clock, href: "/doctor/availability", iconClass: "…" }`. The array is `PRIMARY_NAV` around line 38. |

The doctor shell (`src/app/doctor/layout.tsx`) already provides the sidebar, topbar and `RouteGuard allow={["doctor"]}` — the page only renders content.

### Contract

**`GET /api/doctor/availability`** → `200`

```jsonc
{
  "success": true,
  "availability": [
    {
      "id": "uuid",
      "weekday": 0,                  // 0 = Sunday … 6 = Saturday
      "startTime": "09:00",          // HH:MM
      "endTime": "17:00",
      "slotMinutes": 30,
      "consultationType": "both",    // "in_person" | "online" | "both"
      "clinicLocationId": "uuid",
      "locationName": "Main Hospital",
      "effectiveFrom": "2026-12-07", // YYYY-MM-DD, never null in practice
      "effectiveTo": null,           // null = open-ended
      "isActive": true,
      "createdAt": "2026-12-07T09:00:00.000Z"
    }
  ],
  "timeOff": [
    { "id": "uuid", "startsAt": "2026-12-20T00:00:00.000Z", "endsAt": "2026-12-22T00:00:00.000Z", "reason": "Conference", "createdAt": "…" }
  ]
}
```

Note the response includes **inactive** windows (`isActive: false`). Filter them in the UI, or show them greyed with a "reactivate" action.

**`POST /api/doctor/availability`** → `201`

```jsonc
// request
{
  "weekday": 1,                      // required, integer 0–6
  "start_time": "09:00",             // required, "HH:MM"
  "end_time": "17:00",               // required, must be > start_time
  "consultation_type": "both",       // required: "in_person" | "online" | "both"
  "clinic_location_id": "uuid",      // required, must be an active location
  "slot_minutes": 30,                // optional, 10–120, default 30
  "effective_from": "2026-12-07",    // optional, defaults to the database's CURRENT_DATE
  "effective_to": null,              // optional
  "is_active": true                  // optional, default true
}
// response
{ "success": true, "id": "uuid", "availability": { /* the fields you sent */ } }
```

**`PATCH /api/doctor/availability/:id`** → `200` — same fields, all optional, at least one required.

```jsonc
{ "success": true, "id": "uuid", "availability": { /* only the fields you sent */ } }
```

**There is no `DELETE`.** To remove a window, send `PATCH { "is_active": false }`. That is deliberate: existing appointments reference the window, and deleting it would orphan their provenance.

**`POST /api/doctor/time-off`** → `201`

```jsonc
// request
{ "starts_at": "2026-12-20T00:00:00.000Z", "ends_at": "2026-12-22T00:00:00.000Z", "reason": "Conference" }
// response
{ "success": true, "id": "uuid", "timeOff": { "id": "uuid", "startsAt": "…", "endsAt": "…", "reason": "Conference" } }
```

**`DELETE /api/doctor/time-off/:id`** → `200` → `{ "success": true, "cancelled": true, "id": "uuid" }`

### Errors

| Status | `code` | When |
|---|---|---|
| 400 | `validation_error` | `end_time <= start_time`; `effective_to < effective_from`; weekday out of range; slot length out of range; no editable field supplied |
| 400 | `unknown_location` | `clinic_location_id` is not an active clinic |
| 404 | `not_found` | The window id belongs to another doctor (also the answer for a genuinely missing id — the two are deliberately indistinguishable) |
| 403 | — | Wrong role, or missing CSRF |

### Blocked: choosing a clinic location

`clinic_location_id` is required, and **no endpoint lists clinic locations for a doctor**. The only source is `GET /api/doctor/me`, which returns `primaryLocationId` and `locationName` — and that is `null` for both doctors currently in the database.

Options, in order of preference:

1. **Ask for `GET /api/doctor/locations`.** It is ~20 lines on the backend and returns `[{ id, name, city, timezone }]` for active locations. This also fixes multi-clinic doctors, who cannot express "Tuesday at the West Clinic" today.
2. Until then, default the location picker to `primaryLocationId` from `GET /api/doctor/me` and, when it is `null`, show a blocking message pointing at the profile rather than submitting a request that will 400.

Do **not** hardcode a location id. The three locations in the dev database are not guaranteed to exist in anyone else's.

### What to build

- A week grid (Sun–Sat) listing active windows per day, each with start–end, slot length and consultation type.
- "Add window": weekday, start, end, slot length, consultation type, location.
- Per window: edit (PATCH) and deactivate (PATCH `is_active: false`).
- A separate "Time off" list with add and remove.
- After every mutation, refetch `GET /availability` rather than patching local state — the server normalises times (`"9:00"` → `"09:00"`), and a local merge would drift.

### Acceptance

A doctor opens the page, adds Monday 09:00–17:00, and `GET /api/staff/availability/slots?doctor_id=<them>&date=<next Monday>&consultation_type=in_person` returns 16 slots. Then the receptionist booking wizard completes a booking end to end.

---

## 2. Cancel an appointment — the UI action is missing

### Why it matters

`POST /api/staff/appointments/:id/cancel` is implemented and tested, and `staffApi.cancel` already exists in `src/lib/api/staff.ts`. **It has zero call sites.** The only action available on a `confirmed` row today is **No-show**, which writes `no_show` instead of `cancelled`. The Overview reports those as two separate numbers (`noShowsToday`, `cancelledToday`), so every phone cancellation currently corrupts the clinic's own reporting — and the patient's record says they failed to attend when they cancelled in advance.

### Where

`src/components/receptionist/appointments/DetailsView.tsx` — add a `"cancel"` case to the existing `dialog` union (line ~29) and a button beside **Reschedule** (line ~124). Copy the shape of the existing no-show dialog (line ~297) so the UI stays consistent.

### Contract

**`POST /api/staff/appointments/:id/cancel`** → `200`

```jsonc
// request
{
  "version": 3,                     // required — the appointment's current version
  "cancellation_reason": "Schedule conflict",  // required, one of the five below
  "notes": "Patient called ahead."  // optional, ≤ 500 chars
}
// response
{ "success": true, "appointment": { /* full appointment, rawStatus: "cancelled" */ } }
```

`cancellation_reason` must be **exactly** one of:

```
Schedule conflict · Feeling better · Found another provider · Financial reasons · Other
```

These are the same five the patient-facing flow uses (`CANCEL_REASONS` in `schedulingService.js`); do not invent a sixth.

Allowed from: `requested`, `pending_confirmation`, `confirmed`.

### Errors

| Status | `code` | When |
|---|---|---|
| 409 | `invalid_appointment_transition` | The appointment is `checked_in`, `waiting` or `in_progress` — message: *"The patient is already in the building. Mark the visit as a no-show or complete it instead of cancelling."* |
| 409 | `version_conflict` | Someone else changed it — see §8 |
| 400 | `validation_error` | Missing reason or version, unknown reason, notes too long |

### Acceptance

A `confirmed` appointment can be cancelled from the detail screen. The row reads `cancelled`, `cancelledAt` is set, `cancellationReason` is stored, and `noShowsToday` on the Overview does not increment.

---

## 3. "Resend invitation" — the UI promises something that does not exist

### Why it matters

`POST /api/staff/patients/:id/invitations` is implemented, tested, and exposed as `staffApi.resendInvitation`. **It has zero call sites.** Meanwhile `RegisterPatientWizard.tsx` (lines 58–60) tells the receptionist, verbatim:

> "Mail is not configured on this server, so no activation email was sent. **Use 'Resend invitation' on the patient record** once mail is available."

There is no such control on the patient record. A patient registered during a mail outage is stranded in `pending_activation` with no in-app recovery.

### Where

`src/components/receptionist/patients/PatientDetails.tsx` — add the action next to **Edit** (line ~111). Show it **only** when `patient.accountStatus === "pending_activation"`; on an activated account the endpoint returns 409 by design.

### Contract

**`POST /api/staff/patients/:id/invitations`** → `201`

```jsonc
// request: {} — no body fields
// response
{ "success": true, "invitation": { "sent": true, "reason": null, "expiresAt": "2026-12-08T10:00:00.000Z" } }
```

`sent: false` comes with `reason`:

| `reason` | Meaning | What to say |
|---|---|---|
| `mail_not_configured` | The server has no mail transport configured | "No activation email was sent — mail is not configured on this server." |
| `delivery_failed` | The provider rejected or failed the send | "The activation email could not be delivered. Try again shortly." |

The response never contains a token, a hash or a `previewUrl` — and must not be made to. If you find yourself wanting one for a "copy link" button, that is a product decision, not a UI tweak.

### Errors

| Status | `code` | When |
|---|---|---|
| 409 | `invitation_not_applicable` | The account is already activated — no invitation is needed |
| 404 | `not_found` | Not a patient account |
| 403 | — | Missing `patients.register` permission, or CSRF |

### Acceptance

A pending-activation patient can be re-invited from their record; both the success and the two failure reasons render truthful copy; the patient list refreshes to show the new expiry if you surface it.

---

## 4. Room at check-in — the field has no write path

### Why it matters

`appointments.room` exists, is returned by the API, and is displayed at `DetailsView.tsx:182` as `appointment.room ?? "—"`. Nothing ever writes it, so **every appointment shows "—" forever**, even though the approved design showed "Room 2" on each row. A front desk that cannot record which room a patient was sent to is missing an operational field, not a cosmetic one.

The backend half is now done: check-in accepts `room` and writes it in the same statement as the status change.

### Where

`src/components/receptionist/appointments/DetailsView.tsx` — the check-in dialog (line ~262). Add a Room input and pass it through `staffApi.checkIn`.

### Contract

**`POST /api/staff/appointments/:id/check-in`** → `200`

```jsonc
// request
{ "version": 2, "room": "Room 2" }   // room optional, ≤ 40 characters
// response
{ "success": true, "appointment": { /* …, "room": "Room 2", "rawStatus": "checked_in" */ } }
```

Omit `room` and any existing value is left untouched — so the field is safe to add without forcing a value. A room longer than 40 characters returns `400 validation_error`.

### Acceptance

A room entered at check-in persists: it appears on the detail screen after a reload, and in the queue.

---

## 5. Notification bell — still a static empty state

### Why it matters

`ReceptionistTopbar.tsx` (lines 100–102) renders:

> "No notifications yet. Front-desk alerts will appear here once they are wired up."

The backend already writes those alerts. `notifyStaff()` in `schedulingService.js` inserts an in-app notification for **every active receptionist** when a patient requests, reschedules or cancels an appointment. The bell is the only channel that surfaces them.

### Where

`src/components/receptionist/ReceptionistTopbar.tsx` — the `Popover` at line ~85 and the `Bell` button at line ~73.

### Contract

The endpoints are already wrapped: **`notificationApi` in `src/lib/api/patient.ts` (line ~687)** targets `/api/notifications`, which is `requireAuth` only — a receptionist session can call it unchanged. Import it rather than duplicating it.

**`GET /api/notifications/unread-count`** → `{ "success": true, "unreadCount": 3 }`

**`GET /api/notifications?unread=true&limit=8`** →

```jsonc
{
  "success": true,
  "notifications": [
    {
      "id": "uuid",
      "category": "appointment",
      "channel": "in_app",
      "title": "New appointment request",
      "body": "…",
      "status": "sent",            // "sent" | "pending" | "read"
      "readAt": null,
      "createdAt": "2026-12-07T10:00:00.000Z",
      "relatedEntityType": "appointment",
      "relatedEntityId": "uuid",
      "icon": "calendar",          // "calendar" | "file" | "user"
      "tone": "teal",
      "text": "New appointment request",
      "time": "2026-12-07T10:00:00.000Z"
    }
  ],
  "unreadCount": 3,
  "pagination": { "total": 3, "limit": 8, "offset": 0, "returned": 3, "hasMore": false }
}
```

**`PATCH /api/notifications/:id/read`** → `{ "success": true, "notification": { /* …, "status": "read", "readAt": "…" */ } }` — CSRF handled by `request()`.

### What to build

- Fetch the unread count on mount and after every appointment mutation; render it as a badge on the bell.
- Render the list in the existing `Popover`; each item shows `title`, `body`, and a relative time from `createdAt`.
- Clicking an item marks it read and, when `relatedEntityType === "appointment"`, navigates to `/receptionist/appointments/${relatedEntityId}`.
- Zero unread is a legitimate state — keep an honest empty message, but drop the "once they are wired up" wording.

### Acceptance

A patient-side booking request produces a badge on the receptionist bell without a page reload; opening an item marks it read and decrements the count.

---

## 6. Topbar search — an input that accepts text and does nothing

### Why it matters

`ReceptionistTopbar.tsx:53–61` binds `value`/`onChange` plus a ⌘K focus shortcut. There is no submit handler, no results panel and no navigation. The placeholder promises *"Search for patients, doctors, or appointments…"* and the file's own comment claims it "deliberately searches patients, doctors and appointments".

### Contract — all three already exist

| Target | Call | Matches on |
|---|---|---|
| Patients | `GET /api/staff/patients?q=<text>&limit=5` | full name, email, phone, patient code |
| Doctors | `GET /api/staff/doctors?search=<text>` | doctor name, specialty name, department name |
| Appointments | `GET /api/staff/appointments?patient=<text>&limit=5` | **patient full name only** |

### Honest limitation

`?patient=` matches the patient's name, **not** the appointment reference (`MDR-…`). If you want reference search, say so — it is a small backend change to add a `reference` filter. Do not fake it client-side by fetching everything and filtering.

### What to build

- Debounce ~300 ms (`useDebouncedValue` already exists in `src/lib/receptionist/hooks.ts`).
- Fetch the three lists in parallel, render grouped results in a popover under the input.
- Clicking a patient → `/receptionist/patients/<id>`; a doctor → `/receptionist/appointments?doctor=<id>` (or whatever the appointments page accepts); an appointment → `/receptionist/appointments/<id>`.
- Below two characters, show nothing and issue no request.
- If you would rather not build the popover, the honest minimum is: Enter → `/receptionist/patients?q=<text>`, and change the placeholder to "Search patients…". **Do not leave it inert with the current placeholder.**

---

## 7. Calendar is a 200-row slice, not a date range

### Why it matters

`AppointmentsModule.tsx:420` does `useAppointments({ limit: 200 })` with **no `from`/`to`**, and the default list order is **descending** by start time. So the calendar receives the 200 latest-starting appointments in the whole database and filters them client-side by week. Consequences:

- Browsing **backwards** (last week, last month) renders an empty grid once a clinic has more than 200 bookings.
- Forward navigation silently truncates at row 200.
- Nothing tells the user the grid is incomplete.

The backend accepts `from`/`to` for exactly this purpose and they are now correct (§9).

### Contract

**`GET /api/staff/appointments?from=YYYY-MM-DD&to=YYYY-MM-DD&limit=200`**

- `from`/`to` are **inclusive calendar days in the clinic's timezone**, not UTC instants.
- The response carries `timezone` and `today` so you can label the grid ("Times shown in Africa/Cairo").
- **`limit` is capped server-side at 200.** A larger value is silently clamped, so asking for 500 does not give you 500. To fill a month, page with `offset` until `pagination.hasMore` is false, and show a truncation notice if you stop early.

### What to build

- Compute the visible window from `anchor` + `range` (`day` / `week` / `month`).
- Pass it as `from`/`to`; refetch when either changes.
- Page through the window with `offset` while `hasMore`, or accept the first 200 and say so — but do not present a truncated grid as complete.
- Drop the client-side week filter, or keep it only as a safety net.

### Acceptance

Navigating to last week shows last week's appointments. A week with more than 200 bookings renders all of them, or states plainly that the view is truncated.

---

## 8. New: `version` is now enforced on every transition

This is a backend change in this pass, and it affects your code.

Previously `check-in`, `start`, `complete` and `no-show` accepted a `version` from the client and **silently ignored it**. (`confirm`, `wait`, `reschedule`, `cancel` and `PATCH /notes` already checked.) They all check now. Omitting `version` still skips the check, so nothing breaks if you send nothing; sending a **stale** value now returns `409 version_conflict` where it used to succeed.

### What this means for the UI

`DetailsView.tsx`'s `mutate()` currently reloads **only on success** (line ~49). On a `version_conflict` the user sees an error but the screen keeps stale data, so retrying fails again. Change the catch to reload as well:

```ts
} catch (err) {
  const conflict = err instanceof ApiError && err.code === "version_conflict";
  if (conflict) await detail.reload();
  setFailure(conflict ? "This appointment was changed by someone else. Review the latest state and try again." : …);
}
```

`DetailsView` is the only screen that mutates with a version today. `EditPatientDialog` and `AppointmentsModule` do not send one, so they are unaffected.

---

## 9. Backend changes from this pass you should know about

No action needed unless noted; listed so you are not surprised by behaviour.

| Change | Effect on you |
|---|---|
| `tab=today` / `tab=queue` / `date` / `from` / `to` now use the **caller's clinic timezone** | Day boundaries are correct for every location. Previously they used the database session timezone and "the first clinic by name". |
| Booking is **race-safe** | A slot taken between generating and submitting now reliably returns `409 slot_taken`. The wizard already handles that. |
| `POST /check-in` accepts `room` | §4 |
| `version` enforced on all transitions | §8 |
| `npm run test:all` added | Backend only. |
| `npm run db:seed:availability` added | Backend only; already run against the dev database. |

---

## 10. Definition of done

| # | Criterion | How to check |
|---|---|---|
| 1 | A doctor can create, edit and deactivate weekly windows and time off | §1 acceptance |
| 2 | The receptionist wizard completes a real booking | Book a slot from `/receptionist/appointments` |
| 3 | Cancel is reachable and writes `cancelled` | §2 acceptance |
| 4 | Resend invitation is reachable on a pending account | §3 acceptance |
| 5 | Room persists from check-in | §4 acceptance |
| 6 | The bell shows a real unread count and marks items read | §5 acceptance |
| 7 | The search box returns grouped results or stops promising them | §6 |
| 8 | The calendar is date-range scoped and correct for past weeks | §7 acceptance |
| 9 | `npx tsc --noEmit`, `next lint`, `next build` all clean | Run them |
| 10 | No `*-preview-data.ts` file exists and no screen imports `lib/mock` | `grep -rn "preview-data\|lib/mock" src/` |

---

## 11. Do not

- **Do not edit applied migrations** (`001`–`020`). A checksum change triggers drift warnings for everyone. New schema means a new numbered migration, approved first.
- **Do not add a second theme system.** Dark mode is `data-theme` on `<html>`, `ThemeProvider`, and the CSS variables in `globals.css`. Use the semantic tokens (`text-foreground`, `bg-surface`, `border-border`), never a hardcoded hex that only works in one theme.
- **Do not write green text for labels.** Emerald is an accent (icons, rings, selected surfaces, primary buttons). Labels and headings use `dark:text-[#F4F8F5]`.
- **Do not reintroduce preview or mock data.** If a screen is empty because the database is empty, that is the correct output.
- **Do not put clinical content in the receptionist workspace.** No diagnoses, medications, transcripts, reports or lab results. The backend asserts this recursively in a test; if you find yourself needing one, the design is wrong.
- **Do not surface a token, `token_hash`, `password_hash` or `previewUrl`** anywhere. The suite fails if one appears in a response, and it must not appear in the UI either.

---

## Appendix A — every endpoint the receptionist workspace uses

27 routes on `/api/staff`. All require an authenticated `receptionist` or `staff` role; mutations require CSRF (handled by `request()`).

| Method | Path | Gate |
|---|---|---|
| `GET` | `/me`, `/dashboard` | `appointments.manage` |
| `GET` | `/patients`, `/patients/:id`, `/patients/:id/appointments` | `patients.view_directory` |
| `POST` | `/patients`, `/patients/:id/invitations` | `patients.register` |
| `PATCH` | `/patients/:id` | `patients.update_demographics` |
| `GET` | `/appointments`, `/appointments/:id`, `/appointments/:id/notes`, `/doctors`, `/availability/slots`, `/follow-ups` | `appointments.manage` |
| `PATCH` | `/appointments/:id/schedule`, `/appointments/:id/notes` | `appointments.manage` |
| `POST` | `/appointments`, `/confirm`, `/check-in`, `/wait`, `/no-show`, `/reschedule`, `/cancel`, `/appointments/:id/notes`, `/appointment-proposals/:id/book` | `appointments.manage` |
| `POST` | `/appointments/:id/start`, `/complete` | receptionist/staff **or doctor** |

Query parameters worth knowing:

- `GET /appointments`: `tab` (`all` · `today` · `upcoming` · `pending` · `queue` · `follow_ups`), `status`, `doctor_id`, `patient`, `date`, `from`, `to`, `visit_type`, `limit`, `offset`.
- `GET /patients`: `q`, `gender`, `status`, `category` (`all` · `active` · `inactive`), `limit`, `offset`.
- `GET /doctors`: `search`, `specialty`, `department`.
- `GET /availability/slots`: `doctor_id` (required), `date` (required, `YYYY-MM-DD`), `consultation_type` (`in_person` · `online`).

---

## Appendix B — controlled vocabularies

Use these exact strings; the server rejects anything else with `400 validation_error`.

| Field | Values |
|---|---|
| Cancellation reason | `Schedule conflict` · `Feeling better` · `Found another provider` · `Financial reasons` · `Other` |
| Visit type | `general_checkup` · `consultation` · `follow_up` |
| Consultation type | `in_person` · `online` |
| Availability consultation type | `in_person` · `online` · `both` |
| Weekday | `0` Sunday … `6` Saturday |
| Gender | `female` · `male` · `non_binary` · `prefer_not_to_say` (the API also accepts the display labels) |
| Patient account status | `pending_activation` · `active` · `suspended` · `disabled` |
| Appointment status (raw) | `requested` · `pending_confirmation` · `confirmed` · `checked_in` · `waiting` · `in_progress` · `completed` · `cancelled` · `no_show` · `rescheduled` |

---

## Appendix C — files you will touch

```
src/lib/api/doctor.ts                                  ← add availability + time-off functions
src/lib/api/staff.ts                                   ← cancel/resendInvitation/checkIn already exist; no change expected
src/app/doctor/availability/page.tsx                   ← new
src/components/doctor/DoctorSidebar.tsx                ← nav entry
src/components/receptionist/appointments/DetailsView.tsx  ← cancel dialog, room input, reload on conflict
src/components/receptionist/patients/PatientDetails.tsx   ← resend invitation
src/components/receptionist/ReceptionistTopbar.tsx     ← bell + search
src/components/receptionist/appointments/AppointmentsModule.tsx ← calendar from/to
docs/dashboards/receptionist-dashboard-integration.md  ← stale; still describes /workspace as the only page
```

The last one is documentation of your surface and was deliberately left untouched. It currently claims *"no operational frontend pages exist yet"* and that `src/lib/api/staff.ts` does not exist — both false. Rewrite or delete it before someone acts on it.
