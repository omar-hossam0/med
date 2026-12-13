// Mandatory preflight for standalone scripts, including rollback-only probes.
const pool = require("./db");

if (!pool.isTestDatabase) {
  throw new Error("Refusing database writes. Set MEDORA_RUN_DB_TESTS=1 and MEDORA_TEST_DB_NAME for a disposable database.");
}

module.exports = pool;
