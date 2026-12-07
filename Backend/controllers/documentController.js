/** Thin HTTP layer for /api/patient/documents and /api/doctor/*documents*. */
const { handler } = require("../utils/controllerHelpers");
const documentService = require("../services/documentService");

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
};
