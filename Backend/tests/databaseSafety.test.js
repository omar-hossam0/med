/** Offline T05 checks. No sockets, application credentials or persistent SQL. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { testTarget, verifyTarget } = require("../config/testTarget");
const {
  readMigrations, checksum, validateHistory, inspectHistory, transactionBody,
} = require("../scripts/lib/migrations");

const target = "medora_test_local";
const migrations = readMigrations();
const history = (files) => new Map(files.map((m) => [m.version, m.checksum]));
const state = { correct_schema: true, tracked: true, populated: true };

test("test configuration requires explicit opt-in and a distinct disposable name", () => {
  for (const enabled of [undefined, "0", "true", " 1"]) {
    assert.equal(testTarget({ enabled, name: target }), null);
  }
  const select = (name, application) => testTarget({ enabled: "1", name }, application);
  for (const name of [undefined, "", " ", "medora_db", "postgres", "template1", "live",
    "medora_test ", "MEDORA_TEST", "medora_test/other", "medora_test_" + "x".repeat(52)]) {
    assert.throws(() => select(name), /Refusing/);
  }
  assert.throws(() => select(target, target.toUpperCase()), /Refusing/);
  assert.equal(select("medora_test"), "medora_test");
  assert.equal(select(target), target);
});

test("each physical connection checks actual database and public schema before history", async () => {
  for (const identity of [[], [{ db: "medora_db", schema: "public" }], [{ db: target, schema: "private" }]]) {
    let queries = 0;
    await assert.rejects(verifyTarget({ query: async () => { queries++; return { rows: identity }; } }, target), /Refusing/);
    assert.equal(queries, 1);
  }
  const replies = [[{ db: target, schema: "public" }], [state], migrations];
  await verifyTarget({ query: async (sql) => {
    assert.match(sql.trim(), /^SELECT/);
    return { rows: replies.shift() };
  } }, target);
  assert.equal(replies.length, 0);
});

test("standalone writers refuse absent or unsafe flags before loading integrations", () => {
  // Never execute a tool against a real pool, even if a future change breaks its guard.
  const code = `
    require("dotenv").config = () => ({ parsed: {} });
    const pg = require("pg");
    pg.Pool = class { constructor(options) { this.options = options; } };
    try { require(process.argv[1]); } catch (e) {
      process.exit(/Refusing database/.test(e.message) ? 9 : 10);
    }
  `;
  for (const name of ["tests/schema-v2.test.js", "scripts/probe-patient-writes.js",
    "scripts/verify-ai-scheduling.js", "scripts/verify-rag-integration.js",
    "scripts/verify-ocr-integration.js", "scripts/purge-test-fixtures.js"]) {
    for (const enabled of ["0", "1"]) {
      const result = spawnSync(process.execPath, ["-e", code, "./" + name, "--apply"], {
        cwd: path.join(__dirname, ".."), timeout: 8000, windowsHide: true, encoding: "utf8",
        env: { ...process.env, MEDORA_RUN_DB_TESTS: enabled, MEDORA_TEST_DB_NAME: "medora_db" },
      });
      assert.equal(result.status, name.includes("verify-ocr") && enabled === "0" ? 2 : 9, name);
    }
  }
});

test("offline fixtures stay disarmed even if flags change after importing the pool", async (t) => {
  const original = process.env;
  process.env = { ...original, MEDORA_RUN_DB_TESTS: "0" };
  t.after(() => { process.env = original; });
  t.mock.method(require("dotenv"), "config", () => {
    process.env.MEDORA_RUN_DB_TESTS = "1";
    process.env.MEDORA_TEST_DB_NAME = target;
    return { parsed: {} };
  });
  const pool = require("../config/db");
  const fixtures = require("./helpers/fixtures");
  assert.equal(pool.isTestDatabase, false);
  assert.equal(fixtures.DB_ENABLED, false);
  for (const fn of [fixtures.createPatient, fixtures.mintSession, fixtures.cleanup]) {
    assert.throws(() => fn(), /disposable target/);
  }
  assert.throws(() => require("../config/testDb"), /Refusing/);
  if (process.env.NODE_TEST_CONTEXT) await assert.rejects(pool.query("SELECT 1"), /disabled/);
});

test("duplicate migration numbers, including padding aliases, fail during discovery", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "medora-safety-"));
  const files = ["001_first.sql", "001_duplicate.sql", "1_alias.sql"];
  try {
    for (const file of files) fs.writeFileSync(path.join(dir, file), "SELECT 1;");
    assert.throws(() => readMigrations(dir), /Duplicate migration version/);
    fs.unlinkSync(path.join(dir, files[1]));
    assert.throws(() => readMigrations(dir), /Duplicate migration version/);
  } finally {
    for (const file of files) {
      const name = path.join(dir, file);
      if (fs.existsSync(name)) fs.unlinkSync(name);
    }
    fs.rmdirSync(dir);
  }
});

test("normalized history accepts only an exact applied prefix", () => {
  assert.equal(checksum("a\r\nb\r\n"), checksum("a\nb\n"));
  assert.deepEqual(validateHistory(migrations, history(migrations)), []);
  assert.deepEqual(validateHistory(migrations, history(migrations.slice(0, -1))), migrations.slice(-1));
  const gap = history(migrations);
  gap.delete(migrations[1].version);
  assert.throws(() => validateHistory(migrations, gap), /History gap/);
  assert.throws(() => validateHistory(migrations, new Map([["999999", "unknown"]])), /Unknown applied/);
});

test("history drift, duplicate rows and populated untracked databases stop at metadata reads", async () => {
  for (const [metadata, records, expected] of [
    [state, [{ ...migrations[0], checksum: "drift" }], /Checksum mismatch/],
    [state, [migrations[0], migrations[0]], /Duplicate history/],
    [{ ...state, tracked: false }, [], /no migration history/],
    [{ ...state, correct_schema: false }, [], /public schema/],
  ]) {
    const replies = [[metadata], records];
    const client = { query: async (sql) => {
      assert.match(sql.trim(), /^SELECT/);
      return { rows: replies.shift() };
    } };
    await assert.rejects(inspectHistory(client, migrations), expected);
  }
});

test("runner refuses invalid history before creating, inserting or applying SQL", async (t) => {
  const pool = require("../config/db");
  const { runMigrations } = require("../scripts/migrate");
  const calls = [];
  t.mock.method(pool, "connect", async () => ({
    query: async (sql) => {
      calls.push(sql.trim());
      if (sql.includes("correct_schema")) return { rows: [state] };
      if (sql.includes("SELECT version")) return { rows: [{ version: migrations[0].version, checksum: "drift" }] };
      return { rows: [] };
    },
    release() {},
  }));
  t.mock.method(pool, "end", async () => {});
  t.mock.method(console, "log", () => {});
  await assert.rejects(runMigrations(), /Checksum mismatch/);
  assert.ok(calls.every((s) => s.startsWith("SELECT")));
});

test("historical transaction wrappers never commit before the runner records history", () => {
  for (const m of migrations) {
    const body = transactionBody(m);
    assert.equal(checksum(m.sql), m.checksum);
    if (["016", "018"].includes(m.version)) {
      assert.notEqual(body.length, m.sql.length);
      assert.doesNotMatch(body, /^(BEGIN|COMMIT);/mi);
    } else assert.equal(body === m.sql, true);
  }
  assert.throws(() => transactionBody({ version: "999", sql: "BEGIN;\nCOMMIT;" }), /boundary/);
});
