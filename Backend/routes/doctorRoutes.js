const express = require("express");
const { beforeUpload } = require("../services/transcriptionService");
const { MAX_BYTES } = require("../services/syntheticAudio");
const doctorController = require("../controllers/doctorController");
const medicalRagController = require("../controllers/medicalRagController");
const aiSchedulingController = require("../controllers/aiSchedulingController");
const { requireAuth, requireRole, requirePermission } = require("../middleware/auth");
const { verifyCsrf } = require("../middleware/csrf");
const privateNoStore = require("../middleware/privateNoStore");
const {
  clinicalReadLimiter,
  clinicalMutationLimiter,
  medicalRagLimiter,
} = require("../middleware/rateLimiter");

const router = express.Router();

router.use(requireAuth, requireRole("doctor"));

const readClinical = [clinicalReadLimiter];
const mutate = [clinicalMutationLimiter, verifyCsrf];
// Generated answers cost an LLM round trip; they get their own, lower ceiling.
const medicalAi = [medicalRagLimiter, verifyCsrf];

/* --------------------------- own workspace ------------------------------ */

// There is no overview or directory permission. Scope the underlying records
// and check each appointment or consultation permission in the dashboard.
router.get("/dashboard", doctorController.getDashboard);
router.get("/me", doctorController.getMe);
router.patch("/me", mutate, doctorController.updateMe);
router.get("/locations", doctorController.getLocations);
router.get("/availability", doctorController.getAvailability);
router.post("/availability", mutate, doctorController.createAvailability);
router.patch("/availability/:id", mutate, doctorController.updateAvailability);
router.post("/time-off", mutate, doctorController.createTimeOff);
router.delete("/time-off/:id", mutate, doctorController.cancelTimeOff);

/* ---------------------------- appointments ------------------------------ */

router.get("/appointments", requirePermission("appointments.view_own"), doctorController.listAppointments);
router.post("/appointments/:id/start", mutate, doctorController.startAppointment);
router.post("/appointments/:id/complete", mutate, doctorController.completeAppointment);

/* --------------------------- consultations ------------------------------ */

router.use("/consultations", requirePermission("consultations.view_authorized"));
router.get("/consultations", doctorController.listConsultations);
router.get("/consultations/:id", readClinical, doctorController.getConsultation);
// One snapshot for the six-step workspace: consent, recording metadata,
// transcript, reports, proposals and follow-ups plus the derived gates.
router.get("/consultations/:id/workflow", requirePermission("transcripts.review"), readClinical, doctorController.getConsultationWorkflow);
router.post("/consultations/:id/start", mutate, doctorController.startConsultation);
router.post("/consultations/:id/complete", mutate, doctorController.completeConsultation);
router.post("/consultations/:id/consents", mutate, doctorController.createConsent);
router.post("/consultations/:id/consents/:consentId/revoke", mutate, doctorController.revokeConsent);
router.post("/consultations/:id/recordings", mutate, doctorController.registerRecording);
router.patch("/consultations/:id/recordings/:recordingId", mutate, doctorController.updateRecording);
router.put("/consultations/:id/recordings/:recordingId/audio", requirePermission("transcripts.review"),
  mutate, beforeUpload, express.raw({ type: "audio/wav", limit: MAX_BYTES, inflate: false }), doctorController.uploadRecording);
router.post("/consultations/:id/recordings/:recordingId/fixture", requirePermission("transcripts.review"), mutate, doctorController.uploadApprovedFixture);
router.post("/consultations/:id/recordings/:recordingId/transcribe", requirePermission("transcripts.review"),
  mutate, doctorController.transcribeRecording);

/* ---------------------------- transcripts ------------------------------- */

router.use("/transcripts", requirePermission("transcripts.review"));
router.get("/consultations/:id/transcripts", requirePermission("transcripts.review"), readClinical, doctorController.listConsultationTranscripts);
router.get("/transcripts/:id", readClinical, doctorController.getTranscript);
router.post("/transcripts", mutate, doctorController.createTranscript);
router.post("/transcripts/:id/versions", mutate, doctorController.createTranscriptVersion);
router.post(
  "/transcript-versions/:id/regenerate",
  requirePermission("transcripts.approve"),
  mutate,
  doctorController.regenerateReports
);
router.post(
  "/transcript-versions/:id/review",
  requirePermission("transcripts.approve"),
  mutate,
  doctorController.reviewTranscriptVersion
);

/* ------------------------------ reports --------------------------------- */

router.get("/consultations/:id/reports", readClinical, doctorController.listConsultationReports);
router.get("/reports/:id", readClinical, doctorController.getReport);
router.get("/reports/:id/versions/:versionId", readClinical, doctorController.getReportVersion);
router.post("/reports/:id/versions", mutate, doctorController.createReportVersion);
router.post(
  "/report-versions/:id/review",
  requirePermission("reports.approve"),
  mutate,
  doctorController.reviewReportVersion
);
router.post("/reports/:id/publish", requirePermission("reports.approve"), mutate, doctorController.publishReport);
router.post("/reports/:id/withdraw", requirePermission("reports.approve"), mutate, doctorController.withdrawReport);

/* --------------------- Agent 2 + patient chart -------------------------- */

// Directory of patients this doctor has seen. Declared before the
// /patients/:id/* routes so the literal path is unambiguous.
router.get("/patients", doctorController.listPatients);
router.get("/patients/:id/proposals", readClinical, doctorController.listPatientProposals);
router.get("/patients/:id/record", readClinical, doctorController.getDoctorChart);
router.post("/patients/:id/record-entries", mutate, doctorController.createRecordEntry);
router.get("/proposals/:id", readClinical, doctorController.getProposal);
router.post("/proposals/:id/review", mutate, doctorController.reviewProposal);
router.post("/proposals/:id/apply", mutate, doctorController.applyProposal);

/* ---------------------- Medical AI (Python RAG) ------------------------- */

// Generated, evidence-cited answers from this patient's indexed documents.
// The existing verbatim reference retrieval stays on /api/reference/rag/*;
// these two routes are the only path to the Medical RAG service.
router.post("/patients/:id/rag/ask", privateNoStore, ...medicalAi, medicalRagController.ask);
router.post("/patients/:id/rag/summary", privateNoStore, ...medicalAi, medicalRagController.summary);
router.get("/patients/:id/rag/sources", privateNoStore, readClinical, medicalRagController.listEvidenceSources);
router.get("/patients/:id/rag/conversations", privateNoStore, readClinical, medicalRagController.listConversations);
router.get("/rag/conversations/:id", privateNoStore, readClinical, medicalRagController.getConversation);

/* ------------------- AI scheduling clinical review ----------------------- */

// Only the doctor who owns the scheduling run may read or decide its reviews,
// and the detail/decision paths re-check care access. No new permission is
// introduced: a doctor role plus run ownership is the narrowest correct rule.
router.get("/ai-scheduling/reviews", privateNoStore, readClinical, aiSchedulingController.listReviews);
router.get("/ai-scheduling/reviews/:id", privateNoStore, readClinical, aiSchedulingController.getReview);
router.post("/ai-scheduling/reviews/:id/decision", mutate, aiSchedulingController.decideReview);

/* ------------------------- follow-ups ----------------------------------- */

router.get("/patients/:id/follow-ups", doctorController.listPatientFollowUps);
router.post("/follow-ups/:id/accept", mutate, doctorController.acceptFollowUp);
router.post("/follow-ups/:id/decline", mutate, doctorController.declineFollowUp);
router.post("/follow-ups/:id/proposals", mutate, doctorController.createProposals);

module.exports = router;
