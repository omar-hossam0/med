const path = require("path");
const dotenv = require("dotenv");
const { Pool, types } = require("pg");
const { testTarget, verifyTarget } = require("./testTarget");
const requestedTest = {
  enabled: process.env.MEDORA_RUN_DB_TESTS,
  name: process.env.MEDORA_TEST_DB_NAME,
};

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

const testDatabase = testTarget(requestedTest, process.env.DB_NAME);

const pool = new Pool({
  host: process.env.DB_HOST || "localhost",
  port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 5432,
  database: testDatabase || process.env.DB_NAME || "medora_db",
  onConnect: testDatabase ? (client) => verifyTarget(client, testDatabase) : undefined,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

// Both opt-in and target are fixed when the pool is constructed. Changing
// process.env after import must never arm a previously created application pool.
Object.defineProperty(pool, "isTestDatabase", { value: Boolean(testDatabase) });
if (!testDatabase && process.env.NODE_TEST_CONTEXT) {
  pool.connect = function disabledConnection(callback) {
    const error = new Error("Database connections are disabled in offline tests.");
    if (callback) return callback(error);
    return Promise.reject(error);
  };
}

module.exports = pool;
