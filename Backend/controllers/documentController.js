/** Thin HTTP layer for /api/patient/documents and /api/doctor/*documents*. */
const { handler } = require("../utils/controllerHelpers");
const { requestContext } = require("../services/auditService");
const documentService = require("../services/documentService");
const reviewService = require("../services/documentOcrReviewService");

/**
 * File responses are the one place a controller writes to `res` itself: the
 * generic `handler` always answers with JSON, and a clinical document must be
 * streamed with its own headers.
 */
async function sendFile(req, res, next, load) {
  try {
    const file = await load({
      params: req.params || {},
      query: req.query || {},
      user: req.user,
      actorId: req.user ? req.user.id : null,
      context: requestContext(req),
      req,
    });

    res.setHeader("Content-Type", file.mimeType);
    // `inline` so the browser previews a PDF/PNG instead of forcing a download.
    res.setHeader("Content-Disposition", `inline; filename="${file.filename}"`);
    // A medical file must never land in a shared cache.
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Length", String(file.size));
    res.status(200).send(file.bytes);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  uploadOwn: handler(documentService.uploadOwnDocument, 202),
  listOwn: handler(documentService.listOwnDocuments),
  getOwn: handler(documentService.getOwnDocument),
  deleteOwn: handler(documentService.deleteOwnDocument),
  retryOwn: handler(documentService.retryOwnDocument, 202),

  uploadForPatient: handler(documentService.uploadForPatient, 202),
  listForPatient: handler(documentService.listPatientDocumentsForDoctor),
  getForDoctor: handler(documentService.getDocumentForDoctor),
  retryForDoctor: handler(documentService.retryDocumentForDoctor, 202),
  listOcrReviews: handler(reviewService.list),
  createOcrReview: handler(reviewService.create, 201),

  /** GET /api/patient/documents/:id/file */
  ownFile: (req, res, next) => sendFile(req, res, next, documentService.getOwnFile),

  /** GET /api/doctor/documents/:id/file */
  doctorFile: (req, res, next) => sendFile(req, res, next, documentService.getFileForDoctor),
};
