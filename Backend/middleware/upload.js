/**
 * Multipart parsing for document uploads.
 *
 * `memoryStorage` is deliberate: the bytes are hashed, validated by magic bytes
 * and written to storage within the same request. Spooling a 20 MB file to a
 * temporary path first would add an unmanaged copy of patient data on disk.
 *
 * The size limit is enforced by multer while streaming, so an oversize upload is
 * aborted rather than fully buffered. Its error is translated into the same
 * 413 the rest of the API uses; otherwise the central handler would report a 500.
 */
const multer = require("multer");
const { httpError } = require("../utils/httpError");
const storageService = require("../services/storageService");

const parser = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: storageService.MAX_BYTES,
    files: 1,
    fields: 8,
    parts: 10,
  },
});

function singleDocumentFile(req, res, next) {
  parser.single("file")(req, res, (err) => {
    if (!err) return next();

    if (err.code === "LIMIT_FILE_SIZE") {
      return next(httpError(413, "file_too_large", "This document is too large to upload."));
    }
    if (err.code === "LIMIT_UNEXPECTED_FILE") {
      return next(httpError(400, "validation_error", "Send exactly one file in the 'file' field."));
    }
    if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_PART_COUNT" || err.code === "LIMIT_FIELD_COUNT") {
      return next(httpError(400, "validation_error", "The upload has too many parts."));
    }
    // Never surface multer's raw message: it can contain boundary text.
    return next(httpError(400, "invalid_multipart", "The upload could not be parsed."));
  });
}

/**
 * Profile photos: images only, 2 MB, same in-memory handling.
 *
 * A separate parser rather than a parameter on the document one: the limit and
 * the accepted set are genuinely different, and a shared parser would make the
 * avatar cap depend on the document configuration.
 */
const avatarParser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 4, parts: 6 },
});

function singleAvatarFile(req, res, next) {
  avatarParser.single("file")(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") {
      return next(httpError(413, "file_too_large", "The image must be 2 MB or smaller."));
    }
    return next(httpError(400, "invalid_multipart", "The upload could not be parsed."));
  });
}

module.exports = { singleDocumentFile, singleAvatarFile };
