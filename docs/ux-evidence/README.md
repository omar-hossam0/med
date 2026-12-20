# UX evidence — 2026-12-20

| File | Content |
|---|---|
| `db-tests-summary.txt` | Tail of the serial DB-backed backend test run against `medora_test_ux` |
| `next-build-tail.txt` | Tail of the production Next.js build (`NEXT_DIST_DIR=.next-ux-build npx next build`, exit 0) |

## Not included

- **Screenshots** — none were captured. No browser automation framework (Playwright/Cypress) is
  installed and the Docker stack could not be started this session, so no genuine UI screenshots
  exist. Fabricated images are not included.
- **Browser traces** — not available for the same reason.
- **Live AI responses** — none were generated: the scheduler key is rejected by Groq (401), report
  generation has no provider, and transcription has no `REMOTE_STT_URL`.

## Sanitisation

The files contain only test-runner counters and build output. No credentials, cookies, patient data
or connection strings are present.
