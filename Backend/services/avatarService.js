/**
 * Profile pictures.
 *
 * Every role uses the same code path: a patient, a doctor, a receptionist and an
 * administrator all own exactly one picture, identified by their `users.id`.
 *
 * The bytes live in PostgreSQL (`user_avatars.bytes`), not in object storage.
 * That is a deliberate difference from medical documents: a profile picture is
 * public-facing, small (≤ 2 MB), has no retention or citation history, and must
 * be readable in every list that renders a person. Keeping it in the database
 * makes the avatar a single round trip with no orphaned objects to reconcile.
 *
 * Nothing here trusts the client: the MIME type is re-derived from the file
 * signature, the size is re-checked, and the row key is the session's user id.
 */
const crypto = require("crypto");
const pool = require("../config/db");
const { httpError } = require("../utils/httpError");

const MAX_BYTES = 2 * 1024 * 1024;

/**
 * Accepted image types, each with the magic bytes that prove it.
 *
 * The browser-supplied `Content-Type` and the filename are both advisory: a
 * `.png` can be anything. Only the signature decides what gets stored, so a
 * crafted upload cannot smuggle a non-image into a response the browser will
 * then render inline.
 */
const SIGNATURES = [
  { mime: "image/jpeg", bytes: [0xff, 0xd8, 0xff] },
  { mime: "image/png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  // RIFF....WEBP — the tag sits at offset 8, checked separately below.
  { mime: "image/webp", bytes: [0x52, 0x49, 0x46, 0x46] },
];

function detectMime(buffer) {
  if (!buffer || buffer.length < 12) return null;
  for (const signature of SIGNATURES) {
    if (signature.mime === "image/webp") {
      const isRiff = signature.bytes.every((byte, index) => buffer[index] === byte);
      const isWebp = buffer.slice(8, 12).toString("ascii") === "WEBP";
      if (isRiff && isWebp) return "image/webp";
      continue;
    }
    if (signature.bytes.every((byte, index) => buffer[index] === byte)) return signature.mime;
  }
  return null;
}

/** The URL every avatar field in the API points at. */
function avatarUrlFor(userId) {
  return `/api/avatars/${userId}`;
}

/** `null` when the account has no picture, so clients can fall back to initials. */
async function avatarUrl(executor, userId) {
  const { rows } = await executor.query(
    `SELECT 1 FROM user_avatars WHERE user_id = $1`,
    [userId]
  );
  return rows.length > 0 ? avatarUrlFor(userId) : null;
}

/** Replace the caller's picture. One row per user: a new upload overwrites. */
async function uploadOwnAvatar(ctx) {
  const file = ctx.req?.file;
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw httpError(400, "validation_error", "Choose an image to upload.");
  }
  if (file.buffer.length > MAX_BYTES) {
    throw httpError(413, "file_too_large", "The image must be 2 MB or smaller.");
  }

  const mimeType = detectMime(file.buffer);
  if (!mimeType) {
    throw httpError(400, "unsupported_media_type", "The file must be a JPEG, PNG or WebP image.");
  }

  await pool.query(
    `INSERT INTO user_avatars (user_id, mime_type, byte_size, bytes, updated_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (user_id) DO UPDATE
       SET mime_type = EXCLUDED.mime_type,
           byte_size = EXCLUDED.byte_size,
           bytes = EXCLUDED.bytes,
           updated_at = now()`,
    [ctx.actorId, mimeType, file.buffer.length, file.buffer]
  );

  return { avatar: avatarUrlFor(ctx.actorId), mimeType, byteSize: file.buffer.length };
}

/**
 * The caller's own picture URL, for the account menu and profile screens.
 *
 * Deliberately session-scoped: a client never has to know its own user id to
 * render its own avatar, and the answer cannot be spoofed.
 */
async function getOwnAvatar(ctx) {
  return { avatar: await avatarUrl(pool, ctx.actorId) };
}

/** Remove the caller's picture. Idempotent. */
async function removeOwnAvatar(ctx) {
  await pool.query(`DELETE FROM user_avatars WHERE user_id = $1`, [ctx.actorId]);
  return { avatar: null };
}

/**
 * Serve one account's picture.
 *
 * Avatars are not clinical data and they appear in directories, so any
 * authenticated account may read any avatar — the same rule that lets a
 * receptionist see a doctor's name. They are NOT public: no unauthenticated
 * route exists.
 */
async function getAvatar(ctx) {
  const userId = String(ctx.params.userId || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
    throw httpError(404, "not_found", "No picture for that account.");
  }

  const { rows } = await pool.query(
    `SELECT mime_type, bytes, updated_at FROM user_avatars WHERE user_id = $1`,
    [userId]
  );
  if (rows.length === 0) {
    // 404, not a placeholder: the client renders initials, which is honest.
    throw httpError(404, "not_found", "No picture for that account.");
  }

  const etag = `"${crypto.createHash("sha1").update(rows[0].bytes).digest("hex")}"`;
  if (ctx.req?.headers?.["if-none-match"] === etag) {
    return { notModified: true, etag };
  }

  return {
    bytes: rows[0].bytes,
    mimeType: rows[0].mime_type,
    etag,
    updatedAt: rows[0].updated_at,
  };
}

module.exports = {
  MAX_BYTES,
  avatarUrl,
  avatarUrlFor,
  detectMime,
  uploadOwnAvatar,
  getOwnAvatar,
  removeOwnAvatar,
  getAvatar,
};
