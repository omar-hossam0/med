/**
 * Durable storage for uploaded patient documents.
 *
 * One interface, one implementation today (`local`), one place to swap it:
 *
 *   put({ buffer, mimeType, patientId, documentId, versionNumber })
 *     -> { provider, key, checksumSha256, sizeBytes, mimeType }
 *   get({ provider, key })                     -> Buffer
 *   getSignedUrl({ provider, key, ttlSeconds }) -> string | null
 *   remove({ provider, key })                  -> void (idempotent)
 *
 * Rules that are not negotiable:
 *
 * - **The key is generated here, never supplied.** It is derived from
 *   (patient, document, version), all of which are UUIDs or integers, so a path
 *   traversal attempt is structurally impossible rather than filtered.
 * - **The checksum is computed on write.** It is the only way to prove that the
 *   bytes the OCR service read are the bytes that were stored.
 * - **The file type is decided by magic bytes**, not by the client's
 *   `Content-Type`. A renamed executable must be rejected before it is stored.
 * - `remove` succeeds when the object is already gone, so a retried cleanup
 *   cannot fail.
 */

const crypto = require("crypto");
const fs = require("fs/promises");
const path = require("path");
const { httpError } = require("../utils/httpError");

const PROVIDER = (process.env.STORAGE_PROVIDER || "local").trim().toLowerCase();
const LOCAL_ROOT = path.resolve(
  __dirname,
  "..",
  process.env.STORAGE_LOCAL_ROOT || "storage"
);

const MAX_BYTES = Number(process.env.STORAGE_MAX_BYTES || process.env.OCR_MAX_BYTES || 20 * 1024 * 1024);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Every key this service will ever read or write. Anything else is refused, so
 * a corrupted or hostile row cannot make the process read an arbitrary path.
 */
const KEY_RE = /^patients\/[0-9a-f-]{36}\/documents\/[0-9a-f-]{36}\/v[1-9][0-9]*$/i;

const MIME_BY_KIND = {
  pdf: "application/pdf",
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
  tiff: "image/tiff",
};

const ALLOWED_MIME = new Set(Object.values(MIME_BY_KIND));

/** Classify by magic bytes. Returns a MIME type, or null. */
function detectMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  if (buffer.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (
    buffer.subarray(0, 4).toString("latin1") === "RIFF" &&
    buffer.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return "image/webp";
  }
  if (
    buffer.subarray(0, 4).equals(Buffer.from([0x49, 0x49, 0x2a, 0x00])) ||
    buffer.subarray(0, 4).equals(Buffer.from([0x4d, 0x4d, 0x00, 0x2a]))
  ) {
    return "image/tiff";
  }
  return null;
}

function buildKey({ patientId, documentId, versionNumber }) {
  if (!UUID_RE.test(String(patientId || ""))) {
    throw httpError(400, "validation_error", "A valid patient id is required to store a document.");
  }
  if (!UUID_RE.test(String(documentId || ""))) {
    throw httpError(400, "validation_error", "A valid document id is required to store a document.");
  }
  const version = Number(versionNumber);
  if (!Number.isInteger(version) || version < 1) {
    throw httpError(400, "validation_error", "A valid document version is required.");
  }
  return `patients/${patientId.toLowerCase()}/documents/${documentId.toLowerCase()}/v${version}`;
}

function assertKey(key) {
  if (typeof key !== "string" || !KEY_RE.test(key)) {
    // A 404 rather than a 400: an unreadable key is indistinguishable from a
    // missing object, and the difference is not the caller's business.
    throw httpError(404, "document_file_not_found", "Stored document file not found.");
  }
  return key;
}

/** Resolve a validated key inside the root, refusing anything that escapes it. */
function resolvePath(key) {
  assertKey(key);
  const resolved = path.resolve(LOCAL_ROOT, key);
  const rootWithSep = LOCAL_ROOT.endsWith(path.sep) ? LOCAL_ROOT : LOCAL_ROOT + path.sep;
  if (!resolved.startsWith(rootWithSep)) {
    throw httpError(404, "document_file_not_found", "Stored document file not found.");
  }
  return resolved;
}

/* ------------------------------------------------------------------ */
/* Providers                                                          */
/* ------------------------------------------------------------------ */

const localProvider = {
  name: "local",

  async put({ buffer, key }) {
    const target = resolvePath(key);
    const directory = path.dirname(target);
    await fs.mkdir(directory, { recursive: true });

    // Write to a temporary sibling then rename: a crash mid-write leaves a
    // partial temp file, never a partial document at the real key.
    const temporary = `${target}.tmp-${crypto.randomUUID()}`;
    await fs.writeFile(temporary, buffer, { mode: 0o600 });
    await fs.rename(temporary, target);
  },

  async get({ key }) {
    const target = resolvePath(key);
    try {
      return await fs.readFile(target);
    } catch (err) {
      if (err.code === "ENOENT") {
        throw httpError(404, "document_file_not_found", "Stored document file not found.");
      }
      throw err;
    }
  },

  async remove({ key }) {
    const target = resolvePath(key);
    try {
      await fs.unlink(target);
    } catch (err) {
      // Idempotent: an object that is already gone is a success.
      if (err.code !== "ENOENT") throw err;
    }
  },

  /**
   * A local disk has no time-limited URL. The API serves the bytes through an
   * authorised endpoint instead, which is strictly better than a URL that
   * anyone can replay. Returning null is the honest answer, not a stub.
   */
  async getSignedUrl() {
    return null;
  },
};

const PROVIDERS = {
  local: localProvider,
};

function provider() {
  const selected = PROVIDERS[PROVIDER];
  if (!selected) {
    throw httpError(
      503,
      "storage_not_configured",
      `Storage provider "${PROVIDER}" is not available. Supported: ${Object.keys(PROVIDERS).join(", ")}.`
    );
  }
  return selected;
}

/* ------------------------------------------------------------------ */
/* Public interface                                                   */
/* ------------------------------------------------------------------ */

/**
 * Validate an upload without touching storage.
 *
 * Split out so the upload endpoint can reject a bad file *before* it opens a
 * transaction, rather than discovering the problem after a document row exists.
 * `put` runs the same checks again: this function is a convenience, not the
 * security boundary.
 *
 * @returns {{mimeType: string, sizeBytes: number}}
 */
function validateUpload({ buffer, mimeType }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw httpError(400, "validation_error", "The uploaded file is empty.");
  }
  if (buffer.length > MAX_BYTES) {
    throw httpError(413, "file_too_large", "This document is too large to upload.");
  }

  const detected = detectMime(buffer);
  if (!detected) {
    throw httpError(
      400,
      "unsupported_file_type",
      "Unsupported file format. Upload a PDF, PNG, JPEG, WEBP or TIFF document."
    );
  }

  const declared = typeof mimeType === "string" ? mimeType.trim().toLowerCase() : "";
  if (declared && declared !== "application/octet-stream" && declared !== detected) {
    throw httpError(400, "mime_mismatch", "The file's contents do not match the declared type.");
  }

  return { mimeType: detected, sizeBytes: buffer.length };
}

/**
 * Store a document file.
 *
 * @param {object} args
 * @param {Buffer} args.buffer
 * @param {string} [args.mimeType]      the client's claim; verified, not trusted
 * @param {string} args.patientId
 * @param {string} args.documentId
 * @param {number} args.versionNumber
 * @returns {Promise<{provider: string, key: string, checksumSha256: string, sizeBytes: number, mimeType: string}>}
 */
async function put({ buffer, mimeType, patientId, documentId, versionNumber }) {
  const { mimeType: detected, sizeBytes } = validateUpload({ buffer, mimeType });

  const key = buildKey({ patientId, documentId, versionNumber });
  const checksumSha256 = crypto.createHash("sha256").update(buffer).digest("hex");

  await provider().put({ buffer, key });

  return {
    provider: provider().name,
    key,
    checksumSha256,
    sizeBytes,
    mimeType: detected,
  };
}

/** Read a stored file back. */
async function get({ provider: providerName, key }) {
  if (providerName && providerName !== provider().name) {
    throw httpError(404, "document_file_not_found", "Stored document file not found.");
  }
  return provider().get({ key });
}

/**
 * A time-limited URL, when the provider supports one.
 * @returns {Promise<string|null>} null for the local provider.
 */
async function getSignedUrl({ provider: providerName, key, ttlSeconds = 300 }) {
  if (providerName && providerName !== provider().name) return null;
  return provider().getSignedUrl({ key, ttlSeconds });
}

/** Delete a stored file. Safe to call twice. */
async function remove({ provider: providerName, key }) {
  if (providerName && providerName !== provider().name) {
    // A row pointing at another provider's key is a data problem, not a reason
    // to delete something else. Nothing to do here.
    return;
  }
  await provider().remove({ key });
}

module.exports = {
  put,
  get,
  getSignedUrl,
  remove,
  validateUpload,
  detectMime,
  buildKey,
  // Exported for tests and diagnostics.
  MAX_BYTES,
  LOCAL_ROOT,
  PROVIDER,
  ALLOWED_MIME,
};
