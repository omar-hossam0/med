const express = require("express");
const internalAgentController = require("../controllers/internalAgentController");
const medicalRagController = require("../controllers/medicalRagController");
const { requireServiceAuth } = require("../middleware/serviceAuth");
const { agentRunLimiter } = require("../middleware/rateLimiter");

const router = express.Router();

// No browser session is accepted here. Every route requires the service token
// and report callbacks must present the lease returned by the claim route.
router.use(requireServiceAuth, agentRunLimiter);

router.post("/transcription", internalAgentController.transcription);
router.post("/reports/claim", internalAgentController.claimReport);
router.post("/reports", internalAgentController.reports);
router.post("/profile-organization", internalAgentController.profileOrganization);
router.post("/follow-up-scheduling", internalAgentController.followUpScheduling);
router.post("/extraction", internalAgentController.extraction);

// Medical RAG ingestion. This is the single reusable entry point the future OCR
// pipeline and the deterministic approved-report workflow both call; there is
// deliberately no browser-facing ingestion route.
router.post("/rag/documents", medicalRagController.ingest);
router.get("/rag/health", medicalRagController.readiness);

module.exports = router;
