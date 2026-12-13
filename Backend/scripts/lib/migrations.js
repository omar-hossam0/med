/**
 * Medora Healthcare — migration discovery and checksum helpers.
 *
 * Shared by scripts/migrate.js (apply) and scripts/baseline.js (record an
 * already-migrated database without executing anything).
 *
 * No side effects on import: this module must be safe to require from either
 * command without opening a database connection.
 */

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const MIGRATIONS_DIR = path.resolve(__dirname, "../../../database/migrations");

/** Name of the history table. Created by the runner if it does not exist. */
const HISTORY_TABLE = "schema_migrations";

/** Arbitrary but stable key for pg_advisory_lock, unique to this project. */
const ADVISORY_LOCK_KEY = 727001;

const CREATE_HISTORY_TABLE = `
  CREATE TABLE IF NOT EXISTS ${HISTORY_TABLE} (
    version    TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    checksum   TEXT NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
`;

/**
 * SHA-256 of a migration file, with CRLF normalised to LF.
 *
 * The normalisation matters on a mixed Windows/Linux team: the same file
 * checked out with different line endings must produce the same checksum,
 * otherwise every teammate sees a false "file was edited" drift warning.
 */
function checksum(sql) {
  return crypto
    .createHash("sha256")
    .update(sql.replace(/\r\n/g, "\n"))
    .digest("hex");
}

/**
 * Read every .sql file in database/migrations, ordered by filename.
 *
 * Returns [{ version, name, sql, checksum }] where version is the leading
 * numeric prefix ("001") and name is the full filename.
 */
function readMigrations(directory = MIGRATIONS_DIR) {
  if (!fs.existsSync(directory)) {
    throw new Error("Migrations directory not found.");
  }

  const files = fs
    .readdirSync(directory)
    .filter((f) => f.toLowerCase().endsWith(".sql"))
    .sort((a, b) => parseInt(a, 10) - parseInt(b, 10));

  if (files.length === 0) {
    throw new Error(`No .sql migration files found in ${MIGRATIONS_DIR}`);
  }

  const seen = new Map();

  return files.map((name) => {
    const match = /^(\d+)_.+\.sql$/i.exec(name);
    if (!match) {
      throw new Error(
        `Migration "${name}" does not start with a numeric version prefix (e.g. 003_).`
      );
    }

    const version = match[1];
    const number = Number(version);
    if (!Number.isSafeInteger(number) || number < 1) throw new Error("Invalid migration number.");
    if (seen.has(number)) {
      throw new Error(
        `Duplicate migration version ${version}: "${seen.get(number)}" and "${name}".`
      );
    }
    seen.set(number, name);

    const sql = fs.readFileSync(path.join(directory, name), "utf8");

    return { version, name, sql, checksum: checksum(sql) };
  });
}

/** Read applied versions as a Map<version, checksum>. */
async function readApplied(client) {
  const { rows } = await client.query(
    `SELECT version, checksum FROM public.${HISTORY_TABLE} ORDER BY version`
  );
  const applied = new Map(rows.map((r) => [r.version, r.checksum]));
  if (applied.size !== rows.length) throw new Error("Duplicate history rows.");
  return applied;
}

// A safe upgrade has exactly one pending suffix. Never fill a hole behind
// a later applied version or accept an applied file missing from disk.
function validateHistory(migrations, applied) {
  const known = new Set(migrations.map((m) => m.version));
  if ([...applied.keys()].some((v) => !known.has(v))) {
    throw new Error("Unknown applied migration version. Reconcile with the database owner.");
  }
  const pending = [];
  for (const m of migrations) {
    if (!applied.has(m.version)) {
      pending.push(m);
    } else if (applied.get(m.version) !== m.checksum) {
      throw new Error(`Checksum mismatch for migration ${m.version}. Stop and reconcile history.`);
    } else if (pending.length) {
      throw new Error(`History gap before migration ${m.version}. Stop and reconcile history.`);
    }
  }
  return pending;
}

async function inspectHistory(client, migrations, { baseline = false } = {}) {
  const { rows: [state] } = await client.query(`
    SELECT current_schema() = 'public' AS correct_schema,
           to_regclass('public.schema_migrations') IS NOT NULL AS tracked,
           EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace
                   AND relkind IN ('r','p') AND relname <> 'schema_migrations') AS populated
  `);
  if (!state.correct_schema) throw new Error("Expected the public schema.");
  const applied = state.tracked ? await readApplied(client) : new Map();
  if (!baseline && !applied.size && state.populated) {
    throw new Error("Populated database has no migration history. Reconcile before running migrations.");
  }
  return { tracked: state.tracked, applied, pending: validateHistory(migrations, applied) };
}

// Only these two historical files wrap their entire body in BEGIN/COMMIT.
// Hash the original files, but keep the runner's transaction open through
// the history insert. Never strip arbitrary SQL or PL/pgSQL block delimiters.
function transactionBody({ version, sql }) {
  const boundary = /^[ \t]*(BEGIN|COMMIT|ROLLBACK)[ \t]*;[ \t]*\r?$/gim;
  const statements = [...sql.matchAll(boundary)];
  if (!statements.length) return sql;
  if (["016", "018"].includes(version) && statements.length === 2 &&
      statements[0][1] === "BEGIN" && statements[1][1] === "COMMIT") {
    return sql.replace(boundary, "");
  }
  throw new Error(`Unexpected transaction boundary in migration ${version}.`);
}

module.exports = {
  MIGRATIONS_DIR,
  HISTORY_TABLE,
  ADVISORY_LOCK_KEY,
  CREATE_HISTORY_TABLE,
  checksum,
  readMigrations,
  readApplied,
  validateHistory,
  inspectHistory,
  transactionBody,
};
