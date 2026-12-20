# Medora — Reproducible Test Setup

How to run the backend suites and the browser suite without touching `medora_v1` or the Docker database.

---

## 1. Why the test database has 28 migrations while the app DB has 29 rows

`database/migrations/` contains **28 `.sql` files**: `001`–`024`, `026`, `027`, `028`, `029`.
Version **`025` has no file** — it was applied to the long-lived host database before the file was
lost; `EXTERNALLY_APPLIED.json` records its checksum so the runner accepts the history there.

A fresh database therefore records **28 rows** in `schema_migrations`; the host `medora_v1` records
**29** (including the externally applied 025). Both are consistent: the runner reports
`Applied 0, skipped N. Checksums matched.` on each.

---

## 2. Backend DB-backed tests (isolated database)

```bash
# 1. create a disposable database on the local PostgreSQL (never medora_v1)
psql -U postgres -d postgres -c "CREATE DATABASE medora_test_ux"

# 2. apply migrations to it
cd Backend
DB_NAME=medora_test_ux npm run db:migrate

# 3. bootstrap a synthetic admin in the test database (tests refuse to run without one)
MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test_ux \
  ADMIN_NAME="Test Admin" ADMIN_EMAIL="admin@medora.test" ADMIN_PASSWORD="TestAdminPass!234" \
  node scripts/bootstrap-admin.js

# 4. run the DB suites — serially, because they share one database
MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test_ux npm run test:db
```

`test`, `test:db` and `test:new` in `Backend/package.json` now pass `--test-concurrency=1` so files
no longer interleave against the shared test database (that interleaving was the cause of the
`appointmentQueue.test.js` 409 seen in the Phase 1 report; it passed 10/10 in isolation).

### Why 131 tests but 129 passing

The serial run reports `tests 131 · pass 129 · fail 0 · skipped 2`. The two skipped tests are the
opt-in live-provider tests (`live Colab generates both linked drafts…`, `live Whisper creates one
authorized synthetic draft`) which are marked `# SKIP` unless live provider configuration is
supplied. They are not failures.

---

## 3. Browser tests (Playwright)

```bash
npm run e2e:install        # one-time: downloads Chromium

# 1. seed a verified synthetic patient in the disposable DB
cd Backend
MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test_ux node scripts/e2e-setup.js
# prints the synthetic email / password used by the spec

# 2. run the app against the disposable DB (NOT medora_v1)
cd ..
DB_NAME=medora_test_ux npm run dev

# 3. in a second terminal
npm run e2e
```

- Base URL: `PLAYWRIGHT_BASE_URL` (default `http://127.0.0.1:3000`).
- Screenshots / traces / JSON report: `docs/ux-evidence/phase2/`.
- The spec only reads/writes data through the synthetic patient in the disposable database.
- `DB_NAME=medora_test_ux` is honoured by `Backend/config/db.js` because an existing environment
  variable wins over `Backend/.env` (`dotenv` does not override).
