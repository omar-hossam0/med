#!/usr/bin/env node

/**
 * Medora Healthcare — Test Fixture Purge Utility
 *
 * Removes accounts created by the database-backed endpoint suites from a
 * database that is NOT disposable. Those suites write users with the reserved
 * `@medora.example` address domain (see `tests/helpers/fixtures.js`) and rely
 * on their own `cleanup()` to remove them. If a run is killed before `after()`
 * executes, the fixtures stay behind and inflate every admin KPI, directory
 * count and AI-monitoring figure.
 *
 * Safety model:
 *   1. Only rows owned by users whose email ends in the reserved fixture domain
 *      are considered. Real accounts can never be selected.
 *   2. Dry run by default: prints the row counts per table and changes nothing.
 *   3. `--apply` deletes in one transaction; any failure rolls back entirely.
 *   4. `audit_logs` is append-only by design and is never modified.
 *   5. `report_versions` is protected by an append-only trigger. Clinical rows
 *      are therefore skipped unless `--include-clinical` is passed, which
 *      disables that trigger for the duration of the transaction only.
 *
 * Usage:
 *   node scripts/purge-test-fixtures.js                          # report only
 *   node scripts/purge-test-fixtures.js --apply                  # accounts only
 *   node scripts/purge-test-fixtures.js --apply --include-clinical
 */

const pool = require("../config/db");

const FIXTURE_DOMAIN = "@medora.example";
const APPLY = process.argv.includes("--apply");
const INCLUDE_CLINICAL = process.argv.includes("--include-clinical");

/**
 * `report_versions` and `transcript_versions` are append-only: a BEFORE
 * DELETE/UPDATE trigger rejects every row. Both are disabled for the duration
 * of the transaction and re-enabled before commit, so a rollback restores them
 * automatically.
 */
const GUARDS = [
  ["report_versions", "trg_report_versions_immutable"],
  ["transcript_versions", "trg_transcript_versions_immutable"],
];

/**
 * Break the reference cycles before deleting. Both directions are RESTRICT and
 * the agent CHECK constraints forbid nulling agent_executions inputs, so the
 * link is cut on the transcript side instead.
 */
const DETACH = [
  ["medical_reports.published_version_id", `UPDATE medical_reports SET published_version_id = NULL
      WHERE patient_user_id = ANY($1::uuid[]) OR doctor_user_id = ANY($1::uuid[])`],
  ["transcript_versions.generated_by_execution_id", `UPDATE transcript_versions SET generated_by_execution_id = NULL
      WHERE transcript_id IN (SELECT id FROM transcripts WHERE consultation_id IN
        (SELECT id FROM consultations WHERE patient_user_id = ANY($1::uuid[]) OR doctor_user_id = ANY($1::uuid[])))`],
  ["report_versions.generated_by_execution_id", `UPDATE report_versions SET generated_by_execution_id = NULL
      WHERE report_id IN (SELECT id FROM medical_reports WHERE patient_user_id = ANY($1::uuid[]) OR doctor_user_id = ANY($1::uuid[]))`],
];

/** Child rows first: most clinical foreign keys are ON DELETE RESTRICT. */
const STATEMENTS = [
  ["rag_citations", `DELETE FROM rag_citations WHERE rag_query_id IN (SELECT id FROM rag_queries WHERE asked_by_user_id = ANY($1::uuid[]))`],
  ["rag_queries", `DELETE FROM rag_queries WHERE asked_by_user_id = ANY($1::uuid[])`],
  ["record_update_proposals", `DELETE FROM record_update_proposals WHERE patient_user_id = ANY($1::uuid[]) OR reviewed_by_user_id = ANY($1::uuid[])`],
  ["test_results", `DELETE FROM test_results WHERE test_order_id IN (SELECT id FROM test_orders WHERE patient_user_id = ANY($1::uuid[]) OR ordered_by_doctor_user_id = ANY($1::uuid[])) OR resulted_by_user_id = ANY($1::uuid[]) OR verified_by_user_id = ANY($1::uuid[])`],
  ["test_orders", `DELETE FROM test_orders WHERE patient_user_id = ANY($1::uuid[]) OR ordered_by_doctor_user_id = ANY($1::uuid[])`],
  ["medical_history_entries", `DELETE FROM medical_history_entries WHERE patient_user_id = ANY($1::uuid[]) OR created_by_user_id = ANY($1::uuid[])`],
  ["patient_allergies", `DELETE FROM patient_allergies WHERE patient_user_id = ANY($1::uuid[]) OR created_by_user_id = ANY($1::uuid[])`],
  ["patient_medications", `DELETE FROM patient_medications WHERE patient_user_id = ANY($1::uuid[]) OR created_by_user_id = ANY($1::uuid[]) OR prescriber_user_id = ANY($1::uuid[])`],
  ["medical_conditions", `DELETE FROM medical_conditions WHERE patient_user_id = ANY($1::uuid[]) OR created_by_user_id = ANY($1::uuid[])`],
  ["appointment_proposals", `DELETE FROM appointment_proposals WHERE patient_user_id = ANY($1::uuid[]) OR doctor_user_id = ANY($1::uuid[])`],
  ["follow_ups", `DELETE FROM follow_ups WHERE patient_user_id = ANY($1::uuid[]) OR doctor_user_id = ANY($1::uuid[])`],
  ["notifications", `DELETE FROM notifications WHERE recipient_user_id = ANY($1::uuid[])`],
  ["agent_executions", `DELETE FROM agent_executions WHERE patient_user_id = ANY($1::uuid[]) OR consultation_id IN (SELECT id FROM consultations WHERE patient_user_id = ANY($1::uuid[]) OR doctor_user_id = ANY($1::uuid[]))`, { clinical: true }],
  ["report_versions", `DELETE FROM report_versions WHERE report_id IN (SELECT id FROM medical_reports WHERE patient_user_id = ANY($1::uuid[]) OR doctor_user_id = ANY($1::uuid[])) OR edited_by_user_id = ANY($1::uuid[]) OR reviewed_by_user_id = ANY($1::uuid[])`, { clinical: true }],
  ["transcript_versions", `DELETE FROM transcript_versions WHERE transcript_id IN (SELECT id FROM transcripts WHERE consultation_id IN (SELECT id FROM consultations WHERE patient_user_id = ANY($1::uuid[]) OR doctor_user_id = ANY($1::uuid[]))) OR edited_by_user_id = ANY($1::uuid[]) OR reviewed_by_user_id = ANY($1::uuid[])`, { clinical: true }],
  ["medical_reports", `DELETE FROM medical_reports WHERE patient_user_id = ANY($1::uuid[]) OR doctor_user_id = ANY($1::uuid[])`, { clinical: true }],
  ["transcripts", `DELETE FROM transcripts WHERE consultation_id IN (SELECT id FROM consultations WHERE patient_user_id = ANY($1::uuid[]) OR doctor_user_id = ANY($1::uuid[]))`, { clinical: true }],
  ["consultation_recordings", `DELETE FROM consultation_recordings WHERE consultation_id IN (SELECT id FROM consultations WHERE patient_user_id = ANY($1::uuid[]) OR doctor_user_id = ANY($1::uuid[]))`, { clinical: true }],
  ["consultation_consents", `DELETE FROM consultation_consents WHERE consultation_id IN (SELECT id FROM consultations WHERE patient_user_id = ANY($1::uuid[]) OR doctor_user_id = ANY($1::uuid[]))`, { clinical: true }],
  ["consultations", `DELETE FROM consultations WHERE patient_user_id = ANY($1::uuid[]) OR doctor_user_id = ANY($1::uuid[])`, { clinical: true }],
  ["care_relationships", `DELETE FROM care_relationships WHERE patient_user_id = ANY($1::uuid[]) OR doctor_user_id = ANY($1::uuid[])`],
  ["doctor_time_off", `DELETE FROM doctor_time_off WHERE doctor_user_id = ANY($1::uuid[])`],
  ["doctor_availability", `DELETE FROM doctor_availability WHERE doctor_user_id = ANY($1::uuid[])`],
  ["appointments", `DELETE FROM appointments WHERE patient_user_id = ANY($1::uuid[]) OR doctor_user_id = ANY($1::uuid[])`, { clinical: true }],
  ["user_invitations", `DELETE FROM user_invitations WHERE user_id = ANY($1::uuid[]) OR created_by = ANY($1::uuid[])`],
  ["patient_profiles", `DELETE FROM patient_profiles WHERE user_id = ANY($1::uuid[])`],
  ["doctor_profiles", `DELETE FROM doctor_profiles WHERE user_id = ANY($1::uuid[])`],
  ["staff_profiles", `DELETE FROM staff_profiles WHERE user_id = ANY($1::uuid[])`],
  ["user_roles", `DELETE FROM user_roles WHERE user_id = ANY($1::uuid[])`],
  ["sessions", `DELETE FROM sessions WHERE user_id = ANY($1::uuid[])`],
  ["users", `DELETE FROM users WHERE id = ANY($1::uuid[])`],
];

/** Retained by design, reported for visibility only. */
const REPORT_ONLY = [
  ["audit_logs (append-only, retained)", `SELECT count(*)::int AS n FROM audit_logs WHERE actor_user_id = ANY($1::uuid[])`],
];

function probe(sql) {
  return sql.replace(/^DELETE FROM (\w+)/, "SELECT count(*)::int AS n FROM $1");
}

async function main() {
  const client = await pool.connect();
  try {
    const { rows } = await client.query(
      `SELECT id, full_name, email, created_at FROM users
        WHERE email LIKE $1 ORDER BY created_at`,
      [`%${FIXTURE_DOMAIN}`]
    );

    if (rows.length === 0) {
      console.log(`No fixture accounts found (domain ${FIXTURE_DOMAIN}). Nothing to do.`);
      return;
    }

    const ids = rows.map((row) => row.id);
    console.log(`Fixture accounts: ${ids.length}`);
    for (const row of rows) {
      console.log(`  ${row.created_at.toISOString()}  ${row.email}  (${row.full_name})`);
    }

    console.log("\nRows owned by those accounts:");
    let clinical = 0;
    for (const [label, sql, opts] of STATEMENTS) {
      try {
        const result = await client.query(probe(sql), [ids]);
        const n = result.rows[0]?.n ?? 0;
        if (n > 0) {
          console.log(`  ${label}: ${n}${opts?.clinical ? "  (clinical)" : ""}`);
          if (opts?.clinical) clinical += n;
        }
      } catch (err) {
        console.log(`  ${label}: unavailable (${err.message.slice(0, 70)})`);
      }
    }
    for (const [label, sql] of REPORT_ONLY) {
      const result = await client.query(sql, [ids]);
      if (result.rows[0].n > 0) console.log(`  ${label}: ${result.rows[0].n}`);
    }

    if (clinical > 0 && !INCLUDE_CLINICAL) {
      console.log(
        `\n${clinical} clinical rows are attached to these accounts and will be kept.\n` +
          "Pass --include-clinical to remove them too (disables the report_versions immutability trigger for this transaction)."
      );
    }

    if (!APPLY) {
      console.log("\nDry run. Re-run with --apply to delete.");
      return;
    }

    console.log("\nApplying in one transaction…");
    await client.query("BEGIN");

    let deleted = 0;

    if (INCLUDE_CLINICAL) {
      for (const [table, trigger] of GUARDS) {
        await client.query(`ALTER TABLE ${table} DISABLE TRIGGER ${trigger}`);
        console.log(`  disabled ${trigger} for this transaction`);
      }
    }

    for (const [label, sql] of DETACH) {
      const result = await client.query(sql, [ids]);
      if (result.rowCount > 0) console.log(`  detach ${label}: ${result.rowCount}`);
    }

    for (const [label, sql, opts] of STATEMENTS) {
      if (opts?.clinical && !INCLUDE_CLINICAL) continue;
      const result = await client.query(sql, [ids]);
      if (result.rowCount > 0) {
        console.log(`  ${label}: -${result.rowCount}`);
        deleted += result.rowCount;
      }
    }

    if (INCLUDE_CLINICAL) {
      for (const [table, trigger] of GUARDS) {
        await client.query(`ALTER TABLE ${table} ENABLE TRIGGER ${trigger}`);
        console.log(`  re-enabled ${trigger}`);
      }
    }

    await client.query("COMMIT");
    console.log(`\nDone. ${deleted} rows deleted, ${ids.length} fixture accounts removed.`);
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error(`\nFailed — rolled back, nothing was deleted.\n  ${err.message}`);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main();
