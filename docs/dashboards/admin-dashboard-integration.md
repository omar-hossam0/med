# Admin dashboard — integration gaps and actions

**Scope:** the 8 routes under `src/app/admin/` that already have a `page.tsx`.
**Scope boundary:** work is limited to these pages. Controls and navigation items that display "coming soon" are excluded and left unchanged. No new pages or navigation destinations are proposed.
**Goal:** every existing page reads live data, mutations persist, and shared state stays consistent.
**Status:** 6 of 8 pages read live data end to end (`dashboard`, `users`, `doctors-staff` + 2 detail pages, `departments`, `ai-monitoring`). `users/new` is partly wired, and the directory-invalidation gap remains. **The backend for all 8 pages is complete** (see below).

## Backend status — complete

All 13 extension endpoints are implemented, mounted after `adminRoutes`, and covered by `tests/adminExtensions.test.js` (9 tests, green):

| Area | Endpoints | Notes |
|---|---|---|
| Overview | `GET /dashboard` | KPIs with real deltas, 7-day series, donut, notifications, measured health, recent tables |
| AI monitoring | `GET /ai/reports`, `/summary`, `/daily-series`, `/doctors/ranking`, `/health`, `/activities`, `/reports/:id/events` | `range=7d\|30d\|90d` (health included); operational allowlist, no clinical fields |
| Departments | `GET`, `POST`, `PATCH /departments`, `PATCH /:id`, `PUT /:id/doctors`, `PUT /:id/services` | Persists `description`, `icon`, `displayOrder`, `services`, `assignedDoctorIds` via migration 014 |

Backend guarantees the frontend can rely on:

- **Render-ready labels plus ISO values** — `notifications[].time`, `recentAppointments[].time` and `recentUsers[].created` are display strings, with `occurredAt` / `startsAt` / `createdAt` alongside. No JSX formatting is required.
- **Department attribution** — the donut and `AiReport.department` resolve from `doctor_profiles.department_id` with a specialty fallback, so a reassignment in Departments is visible immediately.
- **Honest empties** — `headOfDepartment` is `undefined`, `location` is `""`, and `quote` is `""`; no derived or invented values.
- **Stable errors** — `400 validation_error`, `409 department_exists`, `409 department_service_exists`; a department with assigned doctors cannot be deleted.
- **Authorization** — `admin` role only, CSRF on every mutation, admin rate limiter. Role-only is deliberate: no `departments.*` permission exists in the catalogue.

`GET /api/admin/ai/health` returns `successRate: null` when no run completed, and `state: "unknown"` in that case. The UI must tolerate `null` before calling `.toFixed()`.

## In-scope pages

| Route | Current source | Live endpoint | Wired |
|---|---|---|---|
| `/admin/dashboard` | `GET /api/admin/dashboard` via `AdminOverviewProvider` | `GET /api/admin/dashboard` | yes |
| `/admin/users` | live API | `/api/admin/users` | yes |
| `/admin/users/new` | live API (partial) | `POST /api/admin/users`, `GET /reference-data` | partial |
| `/admin/doctors-staff` | live API | `/api/admin/doctors-staff` | yes |
| `/admin/doctors-staff/doctors/[id]` | live API | `/api/admin/doctors-staff/:id` | yes |
| `/admin/doctors-staff/staff/[id]` | live API | `/api/admin/doctors-staff/:id` | yes |
| `/admin/departments` | `GET /api/admin/departments` via `DepartmentsProvider` | `/api/admin/departments` | yes |
| `/admin/ai-monitoring` | `/api/admin/ai/*` via `AiMonitoringProvider` | `/api/admin/ai/*` | yes |

## Frontend wiring — done

| Surface | Implementation |
|---|---|
| Shared client | `src/lib/api/adminExtra.ts` — one `request` reused from `admin.ts`, so the session cookie, `medora_csrf` header and error envelope are identical to the rest of the admin surface |
| Data models | `src/lib/admin/overview.ts`, `src/lib/admin/aiMonitoring.ts`, `src/lib/admin/departments.ts` hold types, labels and formatters only — no fixtures |
| Overview | `AdminOverviewProvider` + `AdminOverviewGate`; KPI row, charts, tables and the right column read `useAdminOverviewData()` |
| Departments | `DepartmentsProvider` fetches on mount; create / patch / status / doctors / services all hit the API and return a success flag so dialogs stay open on failure |
| AI monitoring | `AiMonitoringProvider` + `AiMonitoringGate`; table + KPIs + health follow `range`, the chart and ranking keep their own period, reports are paged through to completion |
| Removed | `src/lib/mock/aiMonitoring.ts` — deleted; nothing imports it any more |

Behaviour worth knowing:

- **Reports paging** — `/ai/reports` caps a page at 200 rows, so the client loops with `offset` up to a 2,000-row safety cap and shows a truncation notice beyond that. Table tabs, filters and pagination stay client-side over the loaded period.
- **Three independent periods** — the page header + table + KPIs + health follow `range`; the overview chart follows `chartRange`; the doctor ranking follows `doctorRange`. Each resource only refetches when its own period changes, and the previous payload stays visible during a refresh.
- **Doctor picker** — Manage Doctors lists only accounts returned by `/api/admin/users`, because the endpoint rejects ids that are not real users holding the doctor role. Seed directory fixtures are excluded from that picker.
- **`successRate: null`** — rendered as "No completed jobs", never `.toFixed()` on `null`.
- **`state: "unknown"`** — rendered with a neutral badge; the health row is not painted green.

## What is missing

| # | Gap | Affected files | State |
|---|---|---|---|
| 1 | No client for the admin extension endpoints | `src/lib/api/adminExtra.ts` | **done** |
| 2 | Overview KPIs, charts, tables and system-health panel use fixtures; no loading/error/empty states | `AdminKpiRow.tsx`, `AdminCharts.tsx`, `AdminTables.tsx`, `AdminRightColumn.tsx` | **done** |
| 3 | Department dialogs mutate local state only; changes reset on reload | `DepartmentsProvider.tsx`, `ManageDoctorsModal.tsx`, `ManageServicesModal.tsx` | **done** |
| 4 | AI monitoring charts, report table, drawers and CSV export use demo data | `src/components/admin/ai-monitoring/*` | **done** |
| 5 | Create form collects permissions and a photo the backend does not accept | `AddUserForm.tsx`, `CreateUserPayload` in `src/lib/api/admin.ts` | open |
| 6 | Create/status/invite/verify refresh `UsersProvider` but not the directory data | `UsersProvider.tsx`, `DoctorsStaffDirectory.tsx` | open |

## Remaining actions

1. Align the create-user form with the backend. Send only supported fields; keep the permissions step and photo control as existing UI but stop implying they are persisted.
2. Add cross-page invalidation. After create, status change, invitation or verification, refresh both `UsersProvider` and the directory data; keep `DirectoryProvider` for tab/filter/view/page state only.

## Definition of done

All 8 existing pages load live data, department mutations survive a reload, no runtime imports from `src/lib/mock/*` remain (type-only imports are acceptable), and no seed fallback appears on API failure. Controls that display "coming soon" remain unchanged.

**Current position against that definition:** met for `dashboard`, `users`, `doctors-staff`, both detail pages, `departments` and `ai-monitoring`. `users/new` still collects unsupported fields, and the directory invalidation gap (item 6) is still open.

## Data authenticity

The admin pages read live rows, so anything left in the database shows up as real activity.

- Fixture accounts are identifiable by the reserved `@medora.example` domain and `Fixture …` display names (`Backend/tests/helpers/fixtures.js`).
- Database-backed suites are **opt-in and two-key**: `MEDORA_RUN_DB_TESTS=1` **and** `MEDORA_TEST_DB_NAME=<disposable db>`. `config/db.js` switches the pool to that database for the run only. Previously any configured `DB_PASSWORD` enabled them against the application database, so a suite killed before its `after()` hook could leave accounts behind in `medora_db` — which is what inflated the Users page to 26 accounts (8 patients, 17 doctors).
- The AI activity feed only returns events whose subject still exists. `audit_logs` is append-only and outlives the rows it describes, so without that filter deleted jobs kept appearing as current activity.
- Leftovers are removed with `npm run db:purge:fixtures` (dry run) and `npm run db:purge:fixtures -- --apply --include-clinical` (transactional delete). The script only selects rows owned by the reserved domain, never touches `audit_logs`, and disables the `report_versions` / `transcript_versions` append-only triggers for that transaction only.
- Current database after cleanup: 3 accounts (1 admin, 1 doctor, 1 staff), 0 patients, 0 appointments, 0 reports, 0 consultations. Users page reports 2 (patients 0, doctors 1, staff 1); the admin account is not counted in the breakdown.

## Blocked / excluded

- Head of department and clinic-location fields still have no editor or reliable source. Migration 014 persists the other extended department fields, so they remain honest empties rather than derived values.
- Photo and permission persistence need an approved specification before they can be sent to the backend.
- Navigation items displaying "coming soon" are not in scope.

**Reference:** `docs/FRONTEND_API_HANDOFF.md` (client conventions, endpoint catalogue, response shapes).
