# Receptionist Appointments Module — Implementation Report

Date: 2026-12-01 · Frontend only

## 1. What was built

| Area | Route | State |
|---|---|---|
| Main list (tabs, filters, table, mobile cards, row actions) | `/receptionist/appointments` | implemented |
| Booking wizard — 4 steps + result + conflict | modal | implemented |
| Appointment details + 5 dialogs | `/receptionist/appointments/[id]` | implemented |
| Schedule — day / week / month | `?view` via in-page toggle | implemented |
| Follow-ups + booking dialog | tab inside Appointments | implemented |

The reference design board was **not present in the repository** (no `assets/` directory exists).
The eight screens were reproduced from the image attached to the request.

## 2. Architecture

- `src/lib/receptionist/appointments-preview-data.ts` — typed synthetic data. Dates derive
  from `today`, so the Today tab and the calendar stay meaningful.
- `components/receptionist/appointments/ui.tsx` — Modal, StatusPill, Initials, ActionsMenu,
  Segmented, PrimaryBtn/GhostBtn, EmptyState, TONE map.
- `BookingWizard.tsx` — wizard + exported `MiniCalendar` (also used by Reschedule).
- `DetailsView.tsx` — details page and its dialogs.
- `AppointmentsModule.tsx` — list, calendar, follow-ups.
- Routes: `/receptionist/appointments`, `/receptionist/appointments/[id]`.
  The sidebar's Appointments item now links to the module.

Workflow implemented as specified: list → wizard (patient → details → date/time → review →
result) → details; pending → confirm; scheduled → check-in / reschedule / no-show; notes;
calendar → details; follow-ups → booking dialog → result.

## 3. Design system

Reuses the existing tokens, `SelectField`, `MedoraLogo`, sidebar, topbar, `page-enter`.
Status pills, cards, borders and shadows follow the Overview page. No new palette, no emoji,
no extra sidebar entries.

## 4. Verification actually performed

| Check | Result |
|---|---|
| `tsc --noEmit` on receptionist files | **clean** |
| `eslint` on `components/receptionist`, `app/receptionist`, `lib/receptionist` | **0 problems** |
| Browser capture — list, light | verified (`docs/dashboards/apt-list-light.png`) |
| Browser capture — wizard step 1, light + dark | verified (`apt-wizard-1*.png`) |

**Not visually verified:** wizard steps 2–4, the booking result and conflict states, the
details page, the five dialogs, calendar day/week/month, follow-ups, and mobile/tablet
layouts. They type-check and compile, but no screenshot was taken of them, so no claim is
made that they match the reference.

## 5. Repo-wide build

`next build` still fails on **16 pre-existing errors** in `src/components/doctor/consultation/*`
(a half-finished prop/model refactor: `onRetry`, `onPropose`, `state.generation`). Those files
are outside this task and were not touched. The +1 count versus the previous report is a stale
`.next/types` entry for a deleted QA harness.

## 6. Preview data / backend

No request is sent anywhere. Confirmations, check-ins, reschedules, notes and follow-up
bookings mutate **component state only**, and the UI says so ("preview only"). No endpoint,
table, migration, RAG or agent was touched. Known gaps for integration: staff-created
appointments, patient search, registration, live availability and follow-up listings have no
verified backend contract yet.

## 7. Known limitations

1. Calendar appointments are positioned from `start`/`end` but availability itself is a static
   fixture — an empty interval is not bookable.
2. "Register New Patient" and the Waiting Queue link lead to honest unavailable states, since
   those modules do not exist.
3. Row actions route to the details page, where the real dialog lives, rather than opening
   dialogs inline from the table.
4. Mobile list is a card layout; the table becomes a contained scroll above `md`.
