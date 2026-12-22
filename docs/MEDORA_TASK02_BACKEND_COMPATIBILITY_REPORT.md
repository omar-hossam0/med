# MEDORA — TASK 02: Backend Compatibility Report

Date: 2026-12-22

## 1. Backend changes made

Exactly one backend service file changed: `Backend/services/doctorDashboardService.js`.

- `GET /api/doctor/dashboard` now includes two **optional, additive** fields in each `todayAppointments` row: `checkedInAt` and `waitingAt`.
- The SQL select in `getDashboard` adds `a.checked_in_at, a.waiting_at`; `serializeTodayAppointment` maps them through `iso()`.
- Reason: the waiting queue previously inferred waiting duration from the appointment slot time, which can invent a duration. The database already records real check-in timestamps; exposing them is the smallest backward-compatible correction enabling an honest waiting duration. A frontend-only fix was insufficient because the dashboard aggregate did not include those timestamps.
- One new disposable-test-only fixture script: `Backend/scripts/e2e-doctor-data.js`. It refuses to run outside a test database and writes only fixed synthetic IDs.

No other backend file was modified.

## 2. API contracts preserved

| Contract | Status |
|---|---|
| Endpoint paths, methods, status codes | unchanged |
| Request fields | unchanged |
| Response fields | unchanged except the two additive dashboard fields above |
| Error codes / envelopes | unchanged |
| CSRF, rate limiters, session handling | unchanged (no configuration touched) |

Frontend API types were updated to accept the additive fields and to correct two client-side field-name mismatches (`ApiConsultationSummary.startedAt/appointmentReason`); those are frontend adapter changes, not backend contract changes.

## 3. Authentication and authorization

- `requireAuth`, `requireRole("doctor")`, permission checks and `assertCareAccess` are untouched.
- Doctor B cannot open Doctor A's patient chart or queue entries (verified in browser).
- No URL parameter is treated as authorization: the chart, document and RAG endpoints still enforce care access server-side.

## 4. Database

- No migration added, edited or re-run outside a disposable test DB.
- No schema change, no row deleted from `medora_v1`, no historical record edited.
- `medora_test_ux` was seeded with synthetic doctors/patients/appointments/consents/transcripts/reports for browser verification only.
- `medora_test_t02` was created fresh for the DB test suite; `medora_test_db` was left in its existing state.

## 5. AI / integration preservation

- OCR engines, OCR→RAG request contracts, RAG embedding/retrieval/generation, Qdrant identity/versioning, Agent One STT, report generation architecture and scheduler models: **unchanged**.
- The UI now reports the server's existing `gates.canTranscribe` / `syntheticTransferEnabled` instead of claiming a fake STT state.
- Revocation, citation provenance, transcript/report approval and publication rules are unchanged and still server-enforced.

## 6. Regression evidence

- `cd Backend && npm run test:offline`: 238/238 pass.
- `MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test_t02 npm run test:db`: 100/104 pass. Four `tests/clinical.test.js` subtests fail because report generation produces no drafts without a configured provider; they reproduce on a clean database and are unchanged by this task.
- Doctor browser suite: 12/12 pass, including receptionist check-in via `POST /api/staff/appointments/:id/check-in`, consultation start, consent, report approval/publication and completion.
- Patient regression suite: 24/24 pass.
- `npx tsc --noEmit`, lint and production build pass.

## 7. Conclusion

No breaking backend or contract change was necessary for Task 02. The only production backend change is additive metadata that replaces an invented value with a recorded one.
