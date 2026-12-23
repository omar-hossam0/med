const express = require("express");
const documentController = require("../controllers/documentController");
const { requireAuth, requireRole } = require("../middleware/auth");
const { verifyCsrf } = require("../middleware/csrf");
const { clinicalReadLimiter, clinicalMutationLimiter, documentUploadLimiter } = require("../middleware/rateLimiter");
const { singleDocumentFile } = require("../middleware/upload");

const router = express.Router();
const privateNoStore = require("../middleware/privateNoStore");

// A patient may only ever reach their own documents: every service reads
// `patient_user_id` from the session, never from the request.
router.use(requireAuth, requireRole("patient"), privateNoStore);

// CSRF runs before multipart parsing: it only needs headers, and rejecting a
// forged request before buffering a file is cheaper.
const upload = [documentUploadLimiter, verifyCsrf, singleDocumentFile];
const mutate = [clinicalMutationLimiter, verifyCsrf];

router.get("/", clinicalReadLimiter, documentController.listOwn);
router.post("/", upload, documentController.uploadOwn);

router.get("/:id", clinicalReadLimiter, documentController.getOwn);
// The original file. Same ownership rule as the metadata read; the service
// re-checks it, so this route cannot be used to probe for other patients.
router.get("/:id/file", clinicalReadLimiter, documentController.ownFile);
router.delete("/:id", mutate, documentController.deleteOwn);
router.post("/:id/retry", mutate, documentController.retryOwn);

module.exports = router;
