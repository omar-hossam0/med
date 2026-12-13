const { inspectHistory, readMigrations } = require("../scripts/lib/migrations");

// Never infer permission to write from a configured password or a suffix
// alone. The operator supplies both test flags in the invoking process.
function testTarget({ enabled, name }, applicationDatabase) {
  if (enabled !== "1") return null;
  const application = (applicationDatabase || "medora_db").trim().toLowerCase();
  if (typeof name !== "string" || name.length > 63 ||
      !/^(?:medora_test(?:_[a-z0-9_]+)?|medora_t04_[a-f0-9]{12})$/.test(name) ||
      !application || name === application) {
    throw new Error("Refusing database tests. Set MEDORA_TEST_DB_NAME to a separate disposable medora_test database.");
  }
  return name;
}

async function verifyTarget(client, expected) {
  // pg-pool awaits this hook on every new physical connection, before the
  // client can be checked out by a fixture, service, or cleanup callback.
  const { rows } = await client.query(
    "SELECT current_database() AS db, current_schema() AS schema"
  );
  if (!expected || rows.length !== 1 || rows[0].db !== expected || rows[0].schema !== "public") {
    throw new Error("Refusing database tests. Connected database or schema differs from the authorized target.");
  }
  await inspectHistory(client, readMigrations());
}

module.exports = { testTarget, verifyTarget };

