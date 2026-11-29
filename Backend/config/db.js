const path = require("path");
const dotenv = require("dotenv");
const { Pool } = require("pg");

// Load .env from the Backend directory, or from process.cwd() as fallback
dotenv.config({ path: path.resolve(__dirname, "../.env") });
dotenv.config();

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
