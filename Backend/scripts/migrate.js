#!/usr/bin/env node

/**
 * Medora Healthcare — Database Migration Runner
 *
 * Applies every pending migration in database/migrations, in filename order,
 * exactly once, and records what it applied in the schema_migrations table.
 *
 * Behaviour:
 *   - discovers migrations from the directory (no hard-coded list)
 *   - skips versions already recorded in schema_migrations
 *   - detects checksum drift on an already-applied file and refuses to continue
 *   - runs each migration and its history row inside one transaction
 *   - holds a session-level advisory lock so two runners cannot interleave
 *   - stops on the first failure without dropping or resetting anything
 *
 * Usage:
 *   npm run db:migrate
 *
 * For a database that already has the schema but no history (for example one
 * migrated before this runner existed), use `npm run db:baseline -- 001 002`
 * first. Do not re-run migrations against a populated database to "fix" it.
 */

const pool = require("../config/db");
const {
  HISTORY_TABLE,
  ADVISORY_LOCK_KEY,
  CREATE_HISTORY_TABLE,
  readMigrations,
  inspectHistory,
  transactionBody,
} = require("./lib/migrations");

function banner(title) {
  console.log("\n==============================================");
  console.log(`  ${title}`);
  console.log("==============================================\n");
}

async function runMigrations() {
  banner("Medora Healthcare — Database Migration Runner");

  const migrations = readMigrations();
  const client = await pool.connect();
  let appliedCount = 0;

  try {
    // Serialise concurrent runners. Released in `finally`, and automatically
    // by PostgreSQL if this process dies with the connection still open.
    await client.query("SELECT pg_advisory_lock($1)", [ADVISORY_LOCK_KEY]);

    const { tracked, applied, pending } = await inspectHistory(client, migrations);
    const plan = pending.map((migration) => ({ ...migration, body: transactionBody(migration) }));
    if (!tracked) await client.query(CREATE_HISTORY_TABLE);

    for (const migration of plan) {
      console.log(`Applying migration ${migration.version}`);

      await client.query("BEGIN");
      try {
        // `pg` uses the simple query protocol when no parameters are passed,
        // so a file containing multiple statements executes as one batch.
        await client.query(migration.body);
        await client.query(
          `INSERT INTO ${HISTORY_TABLE} (version, name, checksum) VALUES ($1, $2, $3)`,
          [migration.version, migration.name, migration.checksum]
        );
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(
          `Migration ${migration.version} failed. Check the transaction and history before retrying.`
        );
      }

      appliedCount += 1;
    }
    console.log(`Applied ${appliedCount}, skipped ${applied.size}. Checksums matched.`);
  } finally {
    try {
      await client.query("SELECT pg_advisory_unlock($1)", [ADVISORY_LOCK_KEY]);
    } catch (_) {
      // The connection may already be broken; the lock dies with the session.
    }
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  runMigrations().catch((err) => {
    console.error(`\n[Migration Error] ${err.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { runMigrations };
