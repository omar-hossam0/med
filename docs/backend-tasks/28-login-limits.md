[Backend task index](README.md)  /  Phase 6 · Release preparation

# T28 · Isolate any development login rate override

Make repeated local QA sign-ins practical while keeping the existing production rate limit intact.

| Planning field | Details |
| --- | --- |
| Status | Planned · Optional |
| Proposed responsibility | Backend |
| Inputs | [T04](04-identity-sessions.md) |
| Used by | See release scope in the index |
| Guide coverage | B11 |

## Current behavior

The same limiter serves password and Google sign-in. It counts successful and failed requests and allows ten attempts per IP per fifteen minutes. The handover describes 429 responses during a shared development session.

## Scope and decisions

This is an optional QA accommodation. `Backend/server.js` already uses `NODE_ENV` while the guide suggests `APP_ENV`. Decide their precedence explicitly. No blanket disabling or permanent exemptions.

## Implementation checklist

- [ ] Reproduce the QA issue using synthetic identities and a controlled client clock. Confirm whether tests share limiter state or origin IP and isolate test instances where possible.
- [ ] Only if a development override is wanted, define a bounded positive integer setting. Treat the guide’s higher ceiling as a proposal. Require explicit development mode and forbid the override when production is indicated or environment markers conflict.
- [ ] Apply the setting to the shared login limiter only. Preserve the current window, counting policy, error envelope, retry headers and all verification, invitation and clinical limits.
- [ ] Document the effective limit and its source at startup without sensitive details. Use separate test instances so unrelated suites do not inherit a consumed quota.
- [ ] Test both login methods under explicit development, missing environment, invalid input, test, staging and production modes. Verify reset at the end of the window.

## Acceptance checks

- [ ] Default and production configurations keep ten requests per fifteen minutes. The next counted request gets 429 with retry information.
- [ ] A valid development-only setting permits the documented QA sequence. Missing, conflicting or malformed settings retain the strict value.
- [ ] Password and Google sign-in behave consistently. Other endpoints and authorization checks are unchanged. Logs contain no account or secret material.

## Completion evidence

Record the environment matrix, observed limits and the decision to adopt or defer. Removing the optional configuration must restore strict behavior without schema changes.

## Repository starting points

- `Backend/middleware/rateLimiter.js`
- `Backend/routes/authRoutes.js`
- `Backend/server.js`
- `Backend/.env.example`
- `Backend/tests/auth.test.js`
- `Backend/tests/unit.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
