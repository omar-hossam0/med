# Receptionist / staff workspace — integration reference

**Status:** operational frontend is implemented against the live staff API.
**Authorization boundary:** the backend. Hiding a control is never access control.
**Data rule:** no preview or mock records; empty database states render as empty UI.

## Routes

| Route | Purpose |
|---|---|
| `/receptionist/overview` | Front-desk dashboard: counts, today's schedule, activity |
| `/receptionist/appointments` | List/calendar, filters, booking wizard, detail navigation |
| `/receptionist/appointments/[id]` | Appointment detail, status actions, notes, timeline |
| `/receptionist/waiting-queue` | Live queue for checked-in/waiting patients |
| `/receptionist/patients` | Patient directory and registration |
| `/receptionist/patients/[id]` | Patient record, appointment history, edit, resend invitation |
| `/receptionist/profile` | Receptionist profile |
| `/receptionist/settings` | Account and display settings |

The role home is `/receptionist/overview`; `/workspace` is only a legacy account-status fallback and is not the operational workspace.

## API client

`src/lib/api/staff.ts` is the single receptionist API surface. It reuses `request()` from `src/lib/api/admin.ts` for:

- `credentials: "include"`;
- automatic `x-csrf-token` on non-GET requests;
- `ApiError` with `{ message, status, code, errors? }`.

Do not add a second request wrapper.

## Implemented integrations

### Appointments

- List and calendar use `GET /api/staff/appointments`.
- Calendar requests a visible `from`/`to` range and pages through `limit=200` while `pagination.hasMore`, so historical weeks are real rather than a slice of the latest 200 rows.
- Booking uses `POST /api/staff/appointments`; `slot_taken` is handled by the wizard.
- Status actions: confirm, check-in (with optional `room`), wait, start, complete, no-show, reschedule, cancel.
- Cancellation uses `POST /api/staff/appointments/:id/cancel` with the five approved reasons and the current `version`. It is available only from `requested`, `pending_confirmation` and `confirmed`; no-show remains a separate operation.
- Check-in sends an optional room (maximum 40 characters); omitting it preserves an existing value.
- Every versioned mutation that returns `409 version_conflict` reloads the appointment before showing the conflict message. The next action uses the refreshed version.

### Patients

- Directory uses `GET /api/staff/patients` with `q`, `gender`, `status`, `category`, `limit`, `offset`.
- Patient record uses `GET /api/staff/patients/:id` and appointment history.
- Registration uses `POST /api/staff/patients`.
- Editing uses `PATCH /api/staff/patients/:id`.
- Pending-activation records expose **Resend Invitation** via `POST /api/staff/patients/:id/invitations`.
  - `invitation.sent === true` is reported as delivered.
  - `mail_not_configured` and `delivery_failed` are reported truthfully; HTTP 201 alone is never treated as delivery.
  - The response never exposes tokens, hashes or preview URLs.

### Notifications

- `notificationApi` from `src/lib/api/patient.ts` is reused; `/api/notifications` is session-authenticated and usable by receptionists.
- The bell shows the real unread count, renders unread items with relative time, marks an item read on click, and navigates appointment notifications to `/receptionist/appointments/:id`.
- Counts refresh on mount, on window focus, every 30 seconds, and after `medora:appointments-changed` events emitted by appointment mutations.
- No WebSocket or new notification backend was added.

### Topbar search

- Debounced 300 ms via `useDebouncedValue`; queries shorter than two characters issue no request.
- Runs three existing endpoints in parallel:
  - patients: `GET /api/staff/patients?q=...&limit=5`
  - doctors: `GET /api/staff/doctors?search=...`
  - appointments: `GET /api/staff/appointments?patient=...&limit=5`
- Results are grouped; patients and appointments open their detail routes, doctors open `/receptionist/appointments?doctor=<id>`.
- Appointment search matches patient name only. Appointment-reference search is not implemented and is not advertised.

## Backend routes used

All `/api/staff/*` routes require an authenticated receptionist/staff session and the relevant permission; mutations also require CSRF. See `Backend/routes/staffRoutes.js` and Appendix A of `Data dump files/HANDOFF_FOR_OMAR.md`.

## Verification

- `npx tsc --noEmit`
- `npx next lint`
- `npx next build`
- `grep -rn "preview-data\|lib/mock" src/` returns no runtime mock imports.
