const path = require("path");
const dotenv = require("dotenv");
const { Pool, types } = require("pg");

// Load .env from the Backend directory, or from process.cwd() as fallback
dotenv.config({ path: path.resolve(__dirname, "../.env") });
dotenv.config();

/**
 * Return PostgreSQL DATE (OID 1082) as the literal 'YYYY-MM-DD' string.
 *
 * The default parser builds a JS Date at *local* midnight, and every later
 * `toISOString()` then subtracts the UTC offset — so in Africa/Cairo (UTC+2) a
 * stored 2026-10-15 is read back as 2026-10-14. A calendar date has no timezone;
 * keeping it a string is the only representation that cannot drift.
 *
 * TIMESTAMPTZ is unaffected and still arrives as a Date, so existing
 * timestamp handling is unchanged.
 */
types.setTypeParser(1082, (value) => value);

// Database-backed test suites must target a disposable database. The override is
// only honoured while a test run is explicitly enabled, so the application can
// never start against the test database by accident.
const testDatabase =
  process.env.MEDORA_RUN_DB_TESTS === "1" ? process.env.MEDORA_TEST_DB_NAME : undefined;

const pool = new Pool({
  host: process.env.DB_HOST || "localhost",
  port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 5432,
  database: testDatabase || process.env.DB_NAME || "medora_db",
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

module.exports = pool;
