const express = require("express");
const documentController = require("../controllers/documentController");
const { requireAuth, requireRole, requirePermission } = require("../middleware/auth");
const { verifyCsrf } = require("../middleware/csrf");
const { clinicalReadLimiter, clinicalMutationLimiter, documentUploadLimiter } = require("../middleware/rateLimiter");
const { singleDocumentFile } = require("../middleware/upload");

const router = express.Router();
const privateNoStore = require("../middleware/privateNoStore");

// Doctors only. A role is not sufficient for clinical data: each service call
// also requires an active care relationship or a live appointment/consultation
// for that patient (accessService.assertCareAccess), and a denial is audited.
//
// There is deliberately NO staff or admin upload path: the permission matrix
// forbids Staff from full clinical data and Admin from clinical involvement.
router.use(requireAuth, requireRole("doctor"), privateNoStore);

const upload = [documentUploadLimiter, verifyCsrf, singleDocumentFile];
const mutate = [clinicalMutationLimiter, verifyCsrf];

router.get("/patients/:id/documents", clinicalReadLimiter, documentController.listForPatient);
router.post("/patients/:id/documents", upload, documentController.uploadForPatient);

router.get("/documents/:id", clinicalReadLimiter, documentController.getForDoctor);
// Original file. Care access is enforced in the service, and the read is
// audited as a clinical access event.
router.get("/documents/:id/file", clinicalReadLimiter, documentController.doctorFile);
router.post("/documents/:id/retry", mutate, documentController.retryForDoctor);
router.get("/documents/:id/ocr-reviews", requirePermission("consultations.view_authorized"), clinicalReadLimiter, documentController.listOcrReviews);
router.post("/documents/:id/ocr-reviews", requirePermission("transcripts.review"), mutate, documentController.createOcrReview);

module.exports = router;
