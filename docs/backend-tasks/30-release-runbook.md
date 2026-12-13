[Backend task index](README.md)  /  Phase 6 · Release preparation

# T30 · Prepare deployment, recovery and handover

Give the team a repeatable release procedure with ownership, recovery instructions and an honest account of which workflows are ready.

| Planning field | Details |
| --- | --- |
| Status | Planned · Verify |
| Proposed responsibility | Backend + operations |
| Inputs | [T01](01-credential-containment.md), [T26](26-report-3-decision.md), [T29](29-integration-tests.md) |
| Used by | See release scope in the index |
| Guide coverage | Release |

## Current behavior

The root launcher starts the web client and Express. OCR, RAG and scheduling need separate processes. The document poller starts with the server. The agent worker and its deployment model remain planned. Git pulls do not apply database migrations.

## Scope and decisions

Treat this as preparation. A deployment, credential rotation, migration, external transfer or real-user communication needs its own authorization. Record Report 3 approval or deferral explicitly. Include the login override only if adopted.

## Implementation checklist

- [ ] Produce an environment inventory with owners, tested runtimes, process entry points, ports, required variables, service authentication, health probes and storage dependencies. Use blank examples and document separation of local and deployed secrets.
- [ ] Verify target revision, migration history, DBML, migration approvals and recovery readiness. Check configured OCR requirements before Express startup. Document how many worker processes run and how a stalled job is recovered without double processing.
- [ ] Sequence rollout so schema and readers tolerate both old and new data. Verify database and storage first, then application and internal workers. Enable each integration only when its own access, provider and consent checks pass.
- [ ] Run approved synthetic smoke tests for authentication, booking, protected documents, consultation review, patient release, clinical evidence, scheduling and operational monitoring. Share request and response samples and breaking changes with the frontend team.
- [ ] Prepare fallback for each failure. Stop affected dispatch, preserve pending work and approvals, return to manual scheduling or manual transcript entry, withhold uncertain evidence, and coordinate any database repair separately. Document post-release checks and responsible roles.

## Acceptance checks

- [ ] A teammate can follow the runbook in an isolated environment without obtaining secrets from Git. All environment-specific assumptions and unverified integrations are visible.
- [ ] The release summary distinguishes demonstrated functionality, approved deferrals and unresolved blockers. A missing required feature prevents a claim of complete delivery.
- [ ] Disabling a failing integration preserves operational bookings, clinical history and pending work. The recovery exercise documents the prior compatible application version and verification steps.

## Completion evidence

Deliver the versioned runbook, API change log, test matrix, owners, limitations and release decision. Leave the actual rollout separate from the plan and record any blocked dependency honestly.

## Repository starting points

- `scripts/dev.js`
- `next.config.mjs`
- `Backend/package.json`
- `Backend/server.js`
- `Backend/.env.example`
- `Backend/config/ocr.js`
- `Backend/config/ragConfig.js`
- `Backend/config/schedulerConfig.js`
- `Backend/scripts/validate-dbml.js`
- `database/medora.dbml`
- `scheduler_requirements.txt`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
