/**
 * Unit tests for services/storageService.js (local provider).
 *
 * These assert the properties the OCR pipeline depends on: the bytes come back
 * byte-identical, the checksum describes what was written, a renamed executable
 * is refused, and a retried delete does not fail.
 *
 * Run: node --test tests/storageService.test.js
 */

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");

// A real 1x1 transparent PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

const PATIENT_ID = "11111111-1111-4111-8111-111111111111";
const DOCUMENT_ID = "22222222-2222-4222-8222-222222222222";

let storage;
let root;

before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "medora-storage-"));
  // Configuration is read at module load, so the environment must be set first.
  process.env.STORAGE_PROVIDER = "local";
  process.env.STORAGE_LOCAL_ROOT = root;
  process.env.STORAGE_MAX_BYTES = "2048";
  storage = require("../services/storageService");
});

after(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

function putArgs(overrides = {}) {
  return {
    buffer: PNG,
    mimeType: "image/png",
    patientId: PATIENT_ID,
    documentId: DOCUMENT_ID,
    versionNumber: 1,
    ...overrides,
  };
}

test("round-trips the exact bytes and reports a matching checksum", async () => {
  const stored = await storage.put(putArgs());

  assert.equal(stored.provider, "local");
  assert.equal(
    stored.key,
    `patients/${PATIENT_ID}/documents/${DOCUMENT_ID}/v1`,
    "the key is derived from ids, never from client input"
  );
  assert.equal(stored.sizeBytes, PNG.length);
  assert.equal(stored.mimeType, "image/png");

  const expected = crypto.createHash("sha256").update(PNG).digest("hex");
  assert.equal(stored.checksumSha256, expected);

  const readBack = await storage.get({ provider: "local", key: stored.key });
  assert.deepEqual(readBack, PNG, "the stored bytes must be identical");
});

test("a second version gets a distinct key", async () => {
  const v1 = await storage.put(putArgs({ versionNumber: 1 }));
  const v2 = await storage.put(putArgs({ versionNumber: 2 }));

  assert.notEqual(v1.key, v2.key);
  assert.ok(v2.key.endsWith("/v2"));
});

test("rejects an executable renamed as a PDF", async () => {
  const disguised = Buffer.concat([Buffer.from("MZ\x90\x00", "latin1"), Buffer.alloc(64)]);

  await assert.rejects(
    storage.put(putArgs({ buffer: disguised, mimeType: "application/pdf" })),
    (err) => {
      assert.equal(err.statusCode, 400);
      assert.equal(err.code, "unsupported_file_type");
      return true;
    }
  );
});

test("rejects a declared type that contradicts the bytes", async () => {
  await assert.rejects(storage.put(putArgs({ mimeType: "application/pdf" })), (err) => {
    assert.equal(err.code, "mime_mismatch");
    return true;
  });
});

test("accepts application/octet-stream as a missing claim", async () => {
  const stored = await storage.put(putArgs({ mimeType: "application/octet-stream" }));
  assert.equal(stored.mimeType, "image/png");
});

test("rejects a buffer over the configured cap", async () => {
  const oversized = Buffer.concat([PNG, Buffer.alloc(4096)]);
  await assert.rejects(storage.put(putArgs({ buffer: oversized })), (err) => {
    assert.equal(err.statusCode, 413);
    assert.equal(err.code, "file_too_large");
    return true;
  });
});

test("rejects an empty buffer", async () => {
  await assert.rejects(storage.put(putArgs({ buffer: Buffer.alloc(0) })), (err) => {
    assert.equal(err.statusCode, 400);
    return true;
  });
});

test("remove is idempotent", async () => {
  const stored = await storage.put(putArgs());

  await storage.remove({ provider: "local", key: stored.key });
  await storage.remove({ provider: "local", key: stored.key }); // must not throw

  await assert.rejects(storage.get({ provider: "local", key: stored.key }), (err) => {
    assert.equal(err.statusCode, 404);
    return true;
  });
});

test("refuses a key that escapes the storage root", async () => {
  for (const key of ["../../etc/passwd", "patients/../../secret", "/etc/passwd", "patients/x/documents/y/v1"]) {
    await assert.rejects(storage.get({ provider: "local", key }), (err) => {
      assert.equal(err.statusCode, 404, `key should be refused: ${key}`);
      return true;
    });
    await assert.rejects(storage.remove({ provider: "local", key }), (err) => {
      assert.equal(err.statusCode, 404, `key should be refused: ${key}`);
      return true;
    });
  }
});

test("buildKey refuses non-UUID identifiers", () => {
  assert.throws(() => storage.buildKey({ patientId: "../x", documentId: DOCUMENT_ID, versionNumber: 1 }));
  assert.throws(() => storage.buildKey({ patientId: PATIENT_ID, documentId: "not-a-uuid", versionNumber: 1 }));
  assert.throws(() => storage.buildKey({ patientId: PATIENT_ID, documentId: DOCUMENT_ID, versionNumber: 0 }));
});

test("the local provider has no signed URL", async () => {
  const stored = await storage.put(putArgs());
  assert.equal(await storage.getSignedUrl({ provider: "local", key: stored.key }), null);
});

test("detectMime recognises every supported format", () => {
  assert.equal(storage.detectMime(PNG), "image/png");
  assert.equal(storage.detectMime(Buffer.from("%PDF-1.7 ...")), "application/pdf");
  assert.equal(storage.detectMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), "image/jpeg");
  assert.equal(
    storage.detectMime(Buffer.from("RIFF\x00\x00\x00\x00WEBPVP8 ", "latin1")),
    "image/webp"
  );
  assert.equal(storage.detectMime(Buffer.from([0x49, 0x49, 0x2a, 0x00, 0, 0, 0, 0, 0, 0, 0, 0])), "image/tiff");
  assert.equal(storage.detectMime(Buffer.from("GIF89a............")), null);
  assert.equal(storage.detectMime(Buffer.from("short")), null);
});
