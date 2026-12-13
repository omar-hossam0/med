[Backend task index](README.md)  /  Phase 1 · Security and data integrity

# T05 · Check schema history and isolate database tests

Make schema changes reviewable and ensure tests cannot write to a developer’s application database by accident.

| Planning field | Details |
| --- | --- |
| Status | Verified 2026-12-13 · Development remains on 023 |
| Proposed responsibility | Backend + database owner |
| Inputs | No task prerequisite |
| Used by | [T15](15-ocr-consent.md), [T29](29-integration-tests.md) |
| Guide coverage | Database |

## Current behavior

Checkout `main` at `65b15d9` with local work through 024. Windows, Node 26.4.0, npm 12.0.2 and PostgreSQL 18. Development was inspected in a read-only transaction on loopback, schema `public`. Separate temporary PostgreSQL clusters were authorized for synthetic writes and removed after verification.

## Scope and decisions

[024](../../database/migrations/024_single_admin_concurrency.sql) belongs to [Task 04](04-identity-sessions.md). No migration was added, renumbered, baselined or edited in T05. No application data was modified. The canonical [DBML](../../database/medora.dbml) inventory description now reflects its actual table count.

## Implementation checklist

- [x] Record checkout, runtime, intended environment and redacted database identity. Compare ordered file versions and normalized checksums with `schema_migrations` using read-only metadata. Stop on duplicate numbers, drift or unknown applied versions.
- [x] Inspect each test entry point independently. Verify `MEDORA_RUN_DB_TESTS` and `MEDORA_TEST_DB_NAME` point only to an explicitly authorized disposable database. Add a fail-closed preflight for scripts that can bypass fixture guards.
- [x] Plan any schema proposals from consent, jobs, recording, RAG or scheduling together with their owners. For each, document keys, nullability, checks, indexing, retention, existing rows and compatibility with the previous application version.
- [x] Checked version allocation. No new schema change was approved or needed for T05. At merge time the database owner must recheck the next available number and review the DBML and validator together. No future number is reserved.
- [x] On the approved isolated target verify clean setup, upgrade, second-run no-op, checksums and recovery planning. Separate these results from read-only checks on the development instance.

## Acceptance checks

- [x] A missing, ambiguous or application database target prevents all fixture writes. An authorized disposable target passes the preflight.
- [x] A simulated checksum mismatch and duplicate filename are caught before modification. Current versions and the DBML inventory agree on the chosen instance.
- [x] Each proposed migration has an owner, approval record, compatibility assessment and a forward recovery option. The validator is supplemented by targeted constraint and trigger tests.

## Completion evidence

### Repeated verification

| Environment | Result |
| --- | --- |
| Development, read-only | 001–023 matched all 23 recorded checksums. No unknown version or drift. Only 024 remains pending. |
| Disposable clean setup | Applied 24, then applied 0 and skipped 24. All checksums matched. |
| Disposable upgrade | Built 001–023, added a synthetic admin assignment and applied only 024. The assignment survived. The second run skipped all 24 and all checksums matched. |
| DBML validation on all three targets | 55 tables, 147 references, 9 groups, 2 views. All 940 checks passed per target. Checks cover reference resolution and table and column names. |
| Disposable schema suite | 133 assertions passed, including foreign keys, scheduling checks, immutable history, single-admin index and trigger behavior. |
| Disposable HTTP and database tests | 9 isolated identity, 8 auth, 23 admin and 10 account security tests passed. No skips. |
| Offline | 187 passed across 15 suites, including 9 [database safety tests](../../Backend/tests/databaseSafety.test.js). No failures or skips. |

The isolated checks were repeated on a fresh cluster. Both clusters were stopped and removed. Provider calls were simulated. Live OCR, scheduler, mail and RAG integrations and operational tools were outside the run. The test matrix below distinguishes inspected entry points from executed suites.

### Test isolation and entry points

Set `MEDORA_RUN_DB_TESTS=1` and `MEDORA_TEST_DB_NAME` explicitly in the invoking process only after confirming a disposable target. Keep `DB_NAME` configured for the separate application database. The usual test name is `medora_test` or `medora_test_<suffix>` with lowercase letters, digits and underscores. The isolated T04 test also accepts its dedicated randomized name. No password appears in the report.

- [Pool configuration](../../Backend/config/db.js) captures opt-in before dotenv. [Target validation](../../Backend/config/testTarget.js) rejects missing, malformed and application targets when enabled. Every physical test connection checks the actual database, public schema and version history before handing the connection to a caller. Operators must confirm disposability. A name alone cannot establish that a database has no real data.
- `test:offline`, `test:unit`, `test:rbac`, `test:medical-rag`, `test:storage`, `test:ocr` and `test:ai-scheduling` use offline tests. Without opt-in, Node test workers block real pool connections. The AI scheduling suite is separate from the offline count.
- `test` and `test:new` combine offline and optional database suites. Auth keeps its unit checks. Auth database scenarios and admin tests skip unless the pool is armed. The common fixture gate covers patient, scheduling, clinical, admin extensions, reference, doctor workspace, account security, reception and documents. Direct helper calls are disarmed too.
- `test:db`, `test:all`, `test:reception` and `test:documents` require [preflight](../../Backend/config/testDb.js). `test:schema` also requires it and stops before fixture writes on failed schema checks. The standalone identity database test additionally requires an empty loopback target on a private high port. See [T04](04-identity-sessions.md).
- Patient write probes, live OCR, AI scheduling and RAG verification and fixture purge with `--apply` use mandatory preflight. RAG and scheduling look for reserved synthetic accounts. They require separate provider authorization and isolated services. Purge without apply only reports counts.
- `db:test` checks connectivity. `db:validate` reads history and inventory in one read-only transaction. Migration, baseline, bootstrap and demo seeds are operational commands with separate authorization. No baseline, bootstrap, operational purge or seed command was executed here.

### History and recovery

The [history checks](../../Backend/scripts/lib/migrations.js) reject duplicate numeric versions including padding aliases, unknown versions, checksum drift, gaps in the applied prefix and populated schemas without history. CRLF and LF yield the same checksum. [The runner](../../Backend/scripts/migrate.js) checks the entire plan under its advisory lock before mutation. It removes the outer transaction delimiters of 016 and 018 only in memory so each migration and its history insert commit together. Baseline is limited to the original Phase 1 fingerprint and validates the projected history before insertion.

On a mismatch stop, retain the version and match result, and reconcile with the migration owner. Never rewrite history to hide drift. For failed transactional changes, inspect actual history and objects before retrying. Keep the previous application version available. If a change has committed, prefer an approved forward correction. Verify backup restoration on a separate target before any destructive recovery.

**024** is owned by backend and the database reviewer. T04 authorized its creation and isolated verification only. It adds a partial unique index on the existing non-null seeded admin role UUID. Older application versions can keep using the same tables. An existing duplicate blocks creation and requires owner reconciliation. Preserve all assignments until reviewed. A replacement role UUID would require a reviewed index rebuild in a later migration. No development rollout was authorized.

### Future schema review register

These are planning options for owner review. None has approval for implementation, an assigned SQL version or a production backfill. Each listed team is the proposed reviewer. Confirm ownership and record approval before allocating a version. Use additive changes and keep previous readers working during rollout.

| Area and proposed reviewers | Keys, validation and indexes | Existing rows, retention and forward recovery |
| --- | --- | --- |
| [OCR consent](15-ocr-consent.md) · Privacy, clinical and database | Proposed append-only decision ID with required patient, document version, actor, engine, notice version, scope and timestamp. Restrict decisions and check version ownership. Index version, scope and time. | Missing evidence grants no external transfer. Keep historical decisions under approved retention. Disable external transfers and append corrections. Older workers must stay local. |
| [Job recovery](16-ocr-recovery.md) · Backend workers and database | Reuse execution ID and attempt lineage. If needed add paired nullable lease ID and expiry, positive attempt checks, unique idempotency and a status/expiry index. | Existing jobs start without leases. Preserve attempts for audit. Drain older workers before enabling claims. Pause dispatch and reconcile expired leases without deleting history. |
| [Recording](08-recording-transcription.md) · Clinical, storage and database | Reuse recording, consultation and consent keys. Require trusted storage identity and validate integrity before processing. Retention and deletion times can remain null while pending. Review an expiry index. | Keep legacy metadata readable. Do not assume bytes or consent exist. Stop transfer on failure, reconcile objects and preserve provenance under the approved retention policy. |
| [RAG completion](21-rag-completion.md) · AI, backend and database | Bind any acknowledgement to required patient, version and unique ingestion attempt. Restrict status and allow a null completion time while pending. Index pending status and attempt. | Existing pending rows remain unconfirmed. Preserve minimal audit evidence and honor deletion. Disable callbacks and reconcile current versions only. Older readers retain pending behavior. |
| [Scheduling](18-flexible-requests.md) · Scheduling, product and database | Prefer existing appointment and run/result keys. Both preferred times may be null for flexible requests. Validate paired times, positive duration and confirmed slots. Review doctor/status/time indexes. | Preserve existing timed bookings and audit history. Gate flexible requests until older workers are compatible. Stop new proposals and reconcile outstanding runs without changing confirmed slots. |

## Repository starting points

- `Backend/config/db.js`
- `Backend/scripts/lib/migrations.js`
- `Backend/scripts/migrate.js`
- `Backend/scripts/validate-dbml.js`
- `Backend/tests/helpers/fixtures.js`
- `Backend/tests/schema-v2.test.js`
- `database/medora.dbml`
- `database/migrations/023_ai_scheduling.sql`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
