[Backend task index](README.md)  /  Phase 6 · Release preparation

# T27 · Monitor AI work and protect operational data

Give administrators useful operational evidence about AI and document processing without disclosing clinical content.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend + operations |
| Inputs | [T07](07-agent-dispatch.md) |
| Used by | [T29](29-integration-tests.md) |
| Guide coverage | Operations |

## Current behavior

Admin monitoring reads `agent_executions`, reports and audit events. Smart Scheduling writes separate run and result tables. A successful execution can represent scaffolding, and a configured service may never have completed an inference.

## Scope and decisions

Reuse `/api/admin/ai/*` and authorized notification routes. Agree any additive fields with the frontend. Service monitoring grants no clinical chart or approval privileges.

## Implementation checklist

- [ ] Define the denominator and time basis for every existing metric. Separate logical work, attempts, generated drafts, clinical approvals, publication, OCR success, indexing confirmation and booked suggestions.
- [ ] Add permitted aggregates for scheduling runs, stalled document jobs, unavailable providers, urgent-check timeouts and retry exhaustion. Keep disabled, unconfigured, unreachable and no recent evidence distinguishable.
- [ ] Review the admin response allowlist and all error paths. Remove case text, red flags, OCR output, transcripts, model prompts, raw provider responses, credentials and unneeded patient identifiers from operational output.
- [ ] Trace request, execution and source-version identifiers through review, publication, delivery, retry, deletion and cancellation. Preserve append-only history. Record authorization denials and safe failure categories without clinical narratives.
- [ ] Check notification ownership and unread counts. Test date-window boundaries, empty periods and duplicate joins. Reconcile aggregate totals to known synthetic fixtures and inspect slow queries before considering indexes.

## Acceptance checks

- [ ] One failed execution followed by success counts as two attempts and one logical outcome according to the documented metric. Empty periods report honest zero or unknown states.
- [ ] A scheduling run and an emergency result are counted without creating fictitious bookings. A service health check alone does not imply success.
- [ ] Admin responses and captured logs exclude synthetic clinical markers and secrets. Notifications are readable and markable only by their recipient. Audit evidence survives a retry.

## Completion evidence

Deliver a metric dictionary, redacted response examples and reconciliation tests. If accuracy is uncertain, report the affected metric as unavailable and preserve the underlying audit records.

## Repository starting points

- `Backend/services/adminAiMonitoringService.js`
- `Backend/services/adminDashboardService.js`
- `Backend/services/auditService.js`
- `Backend/services/notificationService.js`
- `Backend/middleware/errorHandler.js`
- `Backend/routes/adminExtensionRoutes.js`
- `Backend/tests/adminExtensions.test.js`
- `database/migrations/006_audit_logs_unification.sql`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
