# Task 01 — Patient UX evidence (2026-12-20)

Synthetic data only (e2e.patient@medora.test, e2e.newpatient@medora.test, Dr. E2E Doctor).

| File | State shown |
|---|---|
| `dashboard-populated.png` | patient with a confirmed appointment + 4 primary actions |
| `dashboard-empty.png` | brand-new patient (no appointments / documents / care team) |
| `my-doctors-populated.png` | My Doctors tab with the seeded care team |
| `booking-request-submitted.png` | booking wizard after "Submit Request" (flexible request) |
| `upload-step.png` | Medical Records → Upload tab, type selected, file picker enabled |

Session cookies and Playwright auth state are git-ignored (`.auth/`).

## Continuation pass (later 2026-12-20)

| File | State shown |
|---|---|
| `booking-review.png` | slot-based booking review step (chosen slot + reason) |
| `appointment-cancelled.png` | appointment after confirmed cancellation |
| `appointment-rescheduled.png` | reschedule result (new slot requested) |
| `profile-saved.png` | profile after save + reload (phone persisted) |
| `medical-records-empty.png` | new patient, empty Medical Records |
| `mobile-dashboard-390.png` | dashboard at 390 px |
| `dashboard-dark.png` | dashboard in dark theme |
| `dashboard-network-error.png` | dashboard when the data request fails |
