[Backend task index](README.md)  /  Phase 4 · AI scheduling

# T17 · Make scheduler configuration and tests reproducible

Make the scheduler reproducible in isolation and distinguish service liveness, configuration, provider readiness and permission for patient data.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend + AI |
| Inputs | No task prerequisite |
| Used by | [T18](18-flexible-requests.md) |
| Guide coverage | B3 D4 |

## Current behavior

The earlier scheduler guide describes a prototype. Current Python includes authenticated readiness and scheduling, validation, limits and sanitized failures. With default local settings the Node suite passed 32 of 33 tests. Its governance test asserted 403 but hit the earlier disabled check and returned 503.

## Scope and decisions

Feature enablement, configured URL and key, and permission to send real cases are independent. Review the existing live verification script before any use because it changes process flags and writes fixtures.

## Implementation checklist

- [ ] Move synthetic configuration ahead of module loading or inject it into each test. Isolate module state across disabled, incomplete, restricted and enabled cases. Keep fake HTTP and database adapters independent of a developer’s environment.
- [ ] Document `SCHEDULER_ENABLED`, base URL, shared API key, real-patient gate, timeouts, read retries, backoff, batch and slot limits. Document the Python-only provider key, provider timeout, CORS and logging variables using empty secrets.
- [ ] Use the pinned Python dependencies in a separate ignored environment. Document the `scheduler_api:app` Uvicorn entry point on loopback port 8002, keeping 8000 and 8001 available for RAG and OCR. Do not rely on the root development launcher to start it.
- [ ] Check Python `/health`, protected `/ready` and Express `/api/staff/ai-scheduling/health`. Report successful provider inference separately from service readiness. Test disabled and unavailable states without real calls.
- [ ] After [T01](01-credential-containment.md) and explicit external-test authorization, verify the configured provider with a synthetic case on an isolated target. Keep real-patient submission disabled in shared development.

## Acceptance checks

- [ ] A clean checkout runs the gateway suite without inherited secrets. Disabled yields 503, missing configuration yields 503 and configured but restricted yields 403 with no model call.
- [ ] Python contract tests cover service authentication, duplicates, invalid slots, timeouts and a no-slot emergency. Record the actual tests executed and any skipped dependencies.
- [ ] A successful readiness response with no previous provider success is never reported as verified inference. Manual scheduling works during outage.

## Completion evidence

Deliver a configuration matrix, isolated test output and startup instructions. Distinguish synthetic stubs from separately authorized provider evidence. Keep the feature switch off if a required dependency fails.

## Repository starting points

- `Backend/config/schedulerConfig.js`
- `Backend/integrations/schedulerClient.js`
- `Backend/services/aiSchedulingService.js`
- `Backend/tests/aiScheduling.test.js`
- `Backend/.env.example`
- `scheduler_api.py`
- `scheduler_requirements.txt`
- `scheduler_tests/test_scheduler.py`
- `Data dump files/MEDORA_SCHEDULER_INTEGRATION_REPORT.md`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
