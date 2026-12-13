const express = require("express");
const documentController = require("../controllers/documentController");
const { requireAuth, requireRole } = require("../middleware/auth");
const { verifyCsrf } = require("../middleware/csrf");
const { clinicalReadLimiter, clinicalMutationLimiter, documentUploadLimiter } = require("../middleware/rateLimiter");
const { singleDocumentFile } = require("../middleware/upload");

const router = express.Router();

// Doctors only. A role is not sufficient for clinical data: each service call
// also requires an active care relationship or a live appointment/consultation
// for that patient (accessService.assertCareAccess), and a denial is audited.
//
// There is deliberately NO staff or admin upload path: the permission matrix
// forbids Staff from full clinical data and Admin from clinical involvement.
router.use(requireAuth, requireRole("doctor"));

const upload = [documentUploadLimiter, verifyCsrf, singleDocumentFile];
const mutate = [clinicalMutationLimiter, verifyCsrf];

router.get("/patients/:id/documents", clinicalReadLimiter, documentController.listForPatient);
router.post("/patients/:id/documents", upload, documentController.uploadForPatient);

router.get("/documents/:id", clinicalReadLimiter, documentController.getForDoctor);
// Original file. Care access is enforced in the service, and the read is
// audited as a clinical access event.
router.get("/documents/:id/file", clinicalReadLimiter, documentController.doctorFile);
router.post("/documents/:id/retry", mutate, documentController.retryForDoctor);

module.exports = router;
