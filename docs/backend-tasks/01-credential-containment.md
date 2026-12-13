[Backend task index](README.md)  /  Phase 1 · Security and data integrity

# T01 · Retire the tracked scheduler credential

Prevent further distribution or use of the credential that entered Git. Preserve each developer’s local configuration.

| Planning field | Details |
| --- | --- |
| Status | In progress · Local changes verified · Provider action pending |
| Proposed responsibility | Credential owner + backend |
| Inputs | No task prerequisite |
| Used by | [T30](30-release-runbook.md) |
| Guide coverage | Security |

## Current behavior

Commit `cc8ed2b` included a nonempty `GROQ_API_KEY` in the root `.env`. The local index now excludes that file. The current commit, remote history and previous copies still contain the exposed credential. Its validity and provider activity are unknown.

## Scope and decisions

At the requester's direction the existing value remains temporarily in the ignored Python configuration. The requester will replace it. Keep AI scheduling and real-patient access disabled while rotation is pending. Provider actions belong to the credential owner. History changes require separate coordination.

## Implementation checklist

- [ ] Notify the authorized provider owner privately using the variable name and affected repository only. Record a ticket reference and time. Do not paste the file or inspect the secret in shared logs.
- [ ] Have the credential owner retire the exposed key and check provider-side usage. Provision a replacement only where needed, through the approved secret store or an ignored local environment.
- [x] Remove the root file from the local Git index, retain local settings, inspect staged names only and supply a [blank scheduler template](../../.env.scheduler.example).
- [x] Isolate the Python provider credential, give Express a separate service key and scan the available repository and build files.
- [ ] Coordinate rollout of the tracking change. Remind contributors to preserve unrelated local settings before pulling the removal. Check remote CI output and any external support bundles separately.
- [ ] Agree a separate history-remediation plan with repository maintainers, covering clones, forks and caches. No force push or history rewrite is part of this task.

## Acceptance checks

- [ ] The provider owner records retirement confirmation without exposing a key. A pending confirmation remains open.
- [x] `git ls-files -- .env` returns no tracked entry in this workspace. The local file is ignored.
- [ ] Verify a clean checkout after the removal and templates are committed. No credentials may ship with the checkout.
- [x] Synthetic scheduler tests run without personal credentials. Missing service configuration leaves protected scheduling unavailable.

## Completion evidence

### T01 local record · 12 December 2026, 17:13 UTC

The requester was informed in this workspace. No external ticket, provider notification, revocation or usage review is confirmed. No commit, push or history rewrite was performed.

| Area | Verified result |
| --- | --- |
| Local configuration | Only the ignored `.env.scheduler` holds the existing provider value among the checked app settings. A new independent `SCHEDULER_API_KEY` matches in that file and `Backend/.env`. Existing Express settings were preserved. Both `SCHEDULER_ENABLED` and `SCHEDULER_ALLOW_REAL_PATIENTS` are false. |
| Git | `git diff --cached --name-status` lists only deletion of `.env`. Git ignores `.env`, `.env.scheduler` and `Backend/.env`. The example files have empty credential fields. |
| Exposure check | Neither value matched any of 2,775 tracked or non-ignored working files, 50 existing Next.js static files, 30 server files or 5 build metadata files. No support archives or CI workflows were found in the checked repository files. Remote outputs remain unverified. |
| Python | 35 scheduler tests passed with a guard against local secret-file reads and external connections. No blocked attempts occurred. Both protected routes returned 503 when the service key was unset. |
| Express | 33 AI scheduling tests and 132 other offline tests passed. Missing service credentials blocked readiness and generation before any request. A manual timed appointment request succeeded with a mock database and AI disabled. |
| Local connection | The Express client reached a loopback Python instance. Liveness returned 200. Readiness returned 401 without authentication and 200 with the shared key. No case was sent to Groq. Provider validity remains unverified. |

### Rotation and follow-up

1. The provider owner should revoke the exposed Groq key, review usage since 7 December 2026 and record the time and ticket privately.
2. Replace only `GROQ_API_KEY` in the ignored `.env.scheduler` and restart Python. A process-level override takes precedence. Keep the separate service key unchanged. Avoid printing keys or the deleted Git diff.
3. Coordinate any cleanup of repository history, forks, clones and caches with the maintainers. Keep manual scheduling available during rotation. Never restore a retired credential.

## Repository starting points

- `.gitignore`
- `.env.scheduler.example`
- `Backend/.env.example`
- `scheduler_api.py`
- `Dates-agent.ipynb`
- `Backend/config/schedulerConfig.js`
- [Local setup and tests](../../SCHEDULER_AGENT_GUIDE.md#14-running-the-standalone-api)

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
