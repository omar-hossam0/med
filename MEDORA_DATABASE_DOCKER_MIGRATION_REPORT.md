# Medora — Local PostgreSQL → Docker Database Migration Report

Date: 2026-12-16 · Host: Windows 11 · Docker Desktop (Linux containers)
Source: host PostgreSQL 18.6 · Destination: `medora-postgres` (postgres:18-alpine, 18.7)

All results below were executed and observed on this machine.

---

## A. Source and destination

| | Source (local) | Destination (Docker) |
|---|---|---|
| Database name | `medora_v1` | **`medora_migrated`** (new staging DB, now used by the app) |
| PostgreSQL version | 18.6 | 18.7 (postgres:18-alpine) |
| Host / port | `127.0.0.1:5432` (host service, PID 7036) | container `postgres:5432` |
| Docker service | — | `postgres` (container `medora-postgres`) |
| App role | `postgres` (source) | `medora` (destination, object owner after `--no-owner`) |
| Published host port | 5432 (existing local server) | **none** (internal only) |
| Persistent volume | — | `medora_postgres_data` → `/var/lib/postgresql` (PGDATA `/var/lib/postgresql/18/docker`) |
| Migration head | 029 (29 rows) | 029 (29 rows) |
| Extensions | `pgcrypto`, `plpgsql` | `pgcrypto`, `plpgsql` |

Version compatibility: 18.6 → 18.7 (same major) — a logical `pg_dump`/`pg_restore` is the supported path.

The pre-existing Docker database `medora` (schema only, 0 users, 28 migrations) was **kept intact** as a
fallback; the application was switched to `medora_migrated` instead of overwriting it.

---

## B. Backup evidence

| Backup | Path | Size | SHA-256 |
|---|---|---:|---|
| Source `medora_v1` (custom format) | `backups/medora_local_20261216_220434.dump` | 380,646 B | `1330b493c0736dc8c0d1800a3401557b37d2d8f6cdb6c2fa980256cfa08509b8` |
| Destination `medora` before migration | `backups/medora_docker_before_20261216_220447.dump` | 359,426 B | `738f4b1e5bbdc8abb1a3b38e2e4c744e6ab201e2050dbcc9ac7fef82d1d5b267` |

Verification of the source backup: `pg_restore -l` → 706 TOC entries, 56 `TABLE DATA` entries,
archive dbname `medora_v1`, dump version 1.16. Checksum recorded above.

`backups/` is git-ignored (added to `.gitignore`). The backups contain clinical data — keep them local
and delete them once the migration is accepted.

---

## C. Migration execution

No application process was connected to the host database during the backup
(`netstat` showed zero established connections on `:5432`; the only listeners on 3000/5000/8000/8001
were Docker's published ports), so the snapshot was taken with no concurrent writers.

Commands (secrets supplied via environment variables read from `Backend/.env`, never on the command line):

```bash
# 1. source backup (host pg_dump 18.6)
PGPASSWORD="$DB_PASSWORD" "/c/Program Files/PostgreSQL/18/bin/pg_dump.exe" \
  -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -Fc -f backups/medora_local_<ts>.dump

# 2. destination backup (inside the container)
docker compose --env-file .env.docker exec -T postgres pg_dump -U medora -d medora -Fc -f /tmp/dst.dump
docker cp medora-postgres:/tmp/dst.dump backups/medora_docker_before_<ts>.dump

# 3. staging database + restore
docker compose --env-file .env.docker exec -T postgres createdb -U medora medora_migrated
docker cp backups/medora_local_<ts>.dump medora-postgres:/tmp/src.dump
docker compose --env-file .env.docker exec -T postgres \
  pg_restore -U medora -d medora_migrated --no-owner --no-acl --exit-on-error /tmp/src.dump

# 4. migration reconciliation + schema validation
docker compose --env-file .env.docker run --rm -e DB_NAME=medora_migrated migrate
docker compose --env-file .env.docker run --rm -e DB_NAME=medora_migrated migrate npm run db:validate
```

Results:

- `pg_restore --exit-on-error` → **exit 0, no errors**.
- `npm run db:migrate` → `Applied 0, skipped 29. Checksums matched.` (source history already at 029).
- `npm run db:validate` → first run **FAILED**: `patient_documents: PostgreSQL columns absent from
  DBML: rag_delete_last_attempt_at`. The column came from migration 029 which had been restored to the
  repo but never added to `database/medora.dbml`.
  Correction: added the column to `database/medora.dbml` and rebuilt the backend image (it ships the
  DBML). Re-run → `[OK] DBML references resolve and table and column names match PostgreSQL` (946 checks).

Other observations:

- `--no-owner --no-acl` was used because the source objects were owned by the host role `postgres`
  while the destination application role is `medora` (the Compose DB owner). No permission errors.
- Restore into an empty, freshly created database — no schema conflicts, no table overwritten.

---

## D. Data verification matrix

Counts are from `pg_tables` row counts on the source before the dump, on `medora_migrated` immediately
after restore, and after the final `migrate` run. All 56 tables matched exactly; the final counts are
unchanged because no writes were made during verification.

| Table | Source | Restored | Final | Result |
|---|---:|---:|---:|---|
| audit_logs | 126 | 126 | 126 | Passed |
| schema_migrations | 29 | 29 | 29 | Passed |
| role_permissions | 19 | 19 | 19 | Passed |
| sessions | 19 | 19 | 19 | Passed |
| permissions | 18 | 18 | 18 | Passed |
| departments | 15 | 15 | 15 | Passed |
| user_roles | 14 | 14 | 14 | Passed |
| users | 14 | 14 | 14 | Passed |
| specialties | 12 | 12 | 12 | Passed |
| care_relationships | 9 | 9 | 9 | Passed |
| notifications | 8 | 8 | 8 | Passed |
| patient_profiles | 8 | 8 | 8 | Passed |
| user_invitations | 7 | 7 | 7 | Passed |
| doctor_profiles | 4 | 4 | 4 | Passed |
| email_verification_tokens | 4 | 4 | 4 | Passed |
| patient_document_versions | 4 | 4 | 4 | Passed |
| patient_documents | 4 | 4 | 4 | Passed |
| roles | 4 | 4 | 4 | Passed |
| clinic_locations | 3 | 3 | 3 | Passed |
| agent_executions | 1 | 1 | 1 | Passed |
| appointments | 1 | 1 | 1 | Passed |
| staff_profiles | 1 | 1 | 1 | Passed |
| appointment_notes | 0 | 0 | 0 | Passed |
| appointment_proposals | 0 | 0 | 0 | Passed |
| appointment_scheduling_results | 0 | 0 | 0 | Passed |
| appointment_scheduling_runs | 0 | 0 | 0 | Passed |
| auth_challenges | 0 | 0 | 0 | Passed |
| consultation_consents | 0 | 0 | 0 | Passed |
| consultation_recordings | 0 | 0 | 0 | Passed |
| consultations | 0 | 0 | 0 | Passed |
| department_services | 0 | 0 | 0 | Passed |
| doctor_availability | 0 | 0 | 0 | Passed |
| doctor_time_off | 0 | 0 | 0 | Passed |
| email_change_requests | 0 | 0 | 0 | Passed |
| follow_ups | 0 | 0 | 0 | Passed |
| medical_conditions | 0 | 0 | 0 | Passed |
| medical_history_entries | 0 | 0 | 0 | Passed |
| medical_reports | 0 | 0 | 0 | Passed |
| mfa_credentials | 0 | 0 | 0 | Passed |
| mfa_recovery_codes | 0 | 0 | 0 | Passed |
| patient_allergies | 0 | 0 | 0 | Passed |
| patient_emergency_contacts | 0 | 0 | 0 | Passed |
| patient_medications | 0 | 0 | 0 | Passed |
| patient_preferences | 0 | 0 | 0 | Passed |
| rag_citations | 0 | 0 | 0 | Passed |
| rag_queries | 0 | 0 | 0 | Passed |
| record_update_proposals | 0 | 0 | 0 | Passed |
| reference_chunks | 0 | 0 | 0 | Passed |
| reference_document_versions | 0 | 0 | 0 | Passed |
| reference_documents | 0 | 0 | 0 | Passed |
| report_versions | 0 | 0 | 0 | Passed |
| test_orders | 0 | 0 | 0 | Passed |
| test_results | 0 | 0 | 0 | Passed |
| transcript_versions | 0 | 0 | 0 | Passed |
| transcripts | 0 | 0 | 0 | Passed |
| user_avatars | 0 | 0 | 0 | Passed |

**Content-level verification (not only counts):** every table was hashed with
`md5(string_agg(row::text, '~' ORDER BY row::text))` under `SET TIME ZONE 'UTC'` on both sides.
Result: **56 / 56 identical** — this covers UUIDs, password hashes, roles/permissions, profiles,
appointments, care relationships, documents, sessions and migration history. (A first attempt without a
fixed session timezone showed 19 mismatches caused only by `timestamptz` text rendering — UTC
normalisation resolved them; the stored instants were always identical.)

Other checks: `pg_restore --exit-on-error` (0 errors), `db:validate` 946 checks OK, `db:migrate`
"Applied 0, skipped 29, Checksums matched", FK/index/sequence integrity comes from the same dump that
contains constraints and setval statements (no errors on restore).

---

## E. File storage migration

| | Detail |
|---|---|
| Source storage root | `Backend/storage` (provider `local`) |
| Destination volume | `medora_document_storage` → `/app/Backend/storage` |
| Files on source | 1 file (572 KB total) |
| Files copied | 1 |
| Document rows in DB | 4 (`patient_documents`), 3 soft-deleted (their files were removed on delete) + 1 active `rag_indexed` |
| Active file key | `patients/a825bbf6-2447-44f0-9a94-342999bf4edf/documents/c7f340f4-64f8-4a8a-919b-690dde24fa13/v1` |
| Checksum source | `e26a5804…6fdca7` (matches `file_checksum_sha256` in the DB) |
| Checksum in container | `e26a5804…6fdca7` — **identical** |
| Recordings | `consultation_recordings` = 0 rows, no audio directory on disk → nothing to migrate |
| Avatars | `user_avatars` = 0 rows → nothing to migrate |
| Copy method | `docker cp Backend/storage/. medora-backend:/app/Backend/storage/` (writes into the named volume) |

The 3 deleted documents have no file on disk and none in the database references an existing file —
no missing files were found for live records.

**RAG manifest (SQLite):**

| | Detail |
|---|---|
| Source | `midecalRag/careos_manifest.db` (3 rows, table `documents`) |
| Destination | `medora_rag_manifest_data` → `/app/data/rag_manifest.db` |
| Rows migrated | 1 — `doc:c7f340f4-64f8-4a8a-919b-690dde24fa13` (status `indexed`) |
| Rows dropped | 2 — `doc:6fd339a7-…` and `doc:8855f3ab-…` have **no matching document and no matching patient** in `medora_v1` (orphans from an earlier database); keeping them would have resurrected state for non-existent records |
| Ownership | `medora:medora` (fixed after `docker cp` created the file as root) |
| Qdrant | **Qdrant Cloud** — unchanged URL, collection `careos_medical_records`, API key preserved. No vectors created, cleared or re-ingested. |

---

## F. Application verification

| Check | Observed | Status |
|---|---|---|
| Backend database connection | `SELECT current_database()` from the backend's own pool → `medora_migrated`, role `medora` | Passed |
| Backend readiness | `GET /ready` → `{"status":"ready","database":"up","schema":"ok"}` | Passed |
| Container status | backend, frontend, ocr, rag, agent-one, postgres healthy; migrate `Exited (0)`; scheduler blocked (`GROQ_API_KEY`) | Passed |
| Active DB connections | `pg_stat_activity` → 1 connection on `medora_migrated`, 0 on the old `medora` | Passed |
| Migration service | `migrate` runs with `DB_NAME=medora_migrated` → `Applied 0, skipped 29. Checksums matched.` | Passed |
| Schema validation | `db:validate` → `[OK]` 946 checks | Passed |
| Users preserved | 14 users, 14 `user_roles`, 4 roles, 18 permissions, 19 role_permissions (hash-identical) | Passed |
| Password hashes | Included in the identical table hash; no password was changed or reset | Passed |
| Doctors / patients | 4 doctor_profiles, 8 patient_profiles, 1 staff_profile, 15 departments, 12 specialties | Passed |
| Appointments | 1 appointment, 1 agent_execution | Passed |
| Care relationships | 9 | Passed |
| Medical records | 4 patient_documents + 4 versions (0 consultations/reports/transcripts in source) | Passed |
| Auth endpoint smoke test | `POST /api/auth/login` with invalid credentials → 401 (route and DB reachable; no account created) | Passed |
| Login with real credentials | **Not executed** — no password was available and none was reset. Manual check: open http://localhost:3000 and sign in with the existing account | Not executed |
| Frontend | http://localhost:3000 → 200; `/api/*` proxy reaches the backend | Passed |
| Backend restart | `docker compose restart backend` → healthy again, still `medora_migrated`, 14 users | Passed |
| Persistence | Data lives in `medora_postgres_data`; survives restart and `docker compose up -d` | Passed |
| Original local DB | `medora_v1` untouched — 14 users, 29 migrations, still listening on host:5432 | Passed |
| Previous Docker DB | `medora` untouched — 0 users, 28 migrations (rollback target) | Passed |

---

## G. Rollback instructions

The migration is reversible without losing anything created before the cutover.

**To return the app to the previous Docker database (`medora`):**

```powershell
# 1. If any records were created after the cutover and must be kept, dump them first:
docker compose --env-file .env.docker exec -T postgres pg_dump -U medora -d medora_migrated -Fc -f /tmp/after_cutover.dump
docker cp medora-postgres:/tmp/after_cutover.dump backups/medora_after_cutover.dump

# 2. Point the app back at the original Docker DB:
#    edit .env.docker  ->  APP_DB_NAME=medora

# 3. Recreate the backend (and report-worker if it is running):
docker compose --env-file .env.docker up -d --no-deps --force-recreate backend
docker compose --env-file .env.docker ps -a
```

**To go back to the host database entirely:** stop the Docker backend/frontend and run the local dev
stack (`npm run dev` in the repo root) — `Backend/.env` still points at `medora_v1`, which was never
modified.

**To restore from the pre-migration backups:**

```powershell
# source DB (as it was before the migration)
docker compose --env-file .env.docker exec -T postgres createdb -U medora medora_v1_restore
docker cp backups/medora_local_20261216_220434.dump medora-postgres:/tmp/src.dump
docker compose --env-file .env.docker exec -T postgres pg_restore -U medora -d medora_v1_restore --no-owner --no-acl /tmp/src.dump

# previous Docker DB (empty schema)
docker compose --env-file .env.docker exec -T postgres createdb -U medora medora_old
docker cp backups/medora_docker_before_20261216_220447.dump medora-postgres:/tmp/dst.dump
docker compose --env-file .env.docker exec -T postgres pg_restore -U medora -d medora_old --no-owner --no-acl /tmp/dst.dump
```

Nothing was deleted: the original host DB, the previous Docker DB and both dumps still exist. To avoid
losing post-cutover records in a rollback, always dump `medora_migrated` first (step 1).

---

## H. Remaining blockers

| Item | Status |
|---|---|
| `scheduler` container | `GROQ_API_KEY` added to `.env.docker`; container now runs and is healthy, backend reaches it — but Groq rejects the key with 401 `invalid_api_key`, so triage inference stays blocked until a valid key is supplied (unrelated to the migration) |
| `report-worker` | Not started (profile `workers`, no `REPORT_PROVIDER_*`) |
| `agent-one` transcription | Needs `REMOTE_STT_URL` |
| Login with real credentials | Not executed (no password available); manual verification steps in §F |
| Post-cutover data in `medora_migrated` | Any new records written from now on live in `medora_migrated`; if the stack is later reset, `medora` will not have them |
| Backup hygiene | `backups/*.dump` contain clinical data — delete after acceptance |
