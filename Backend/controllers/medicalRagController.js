/** Thin HTTP layer for the Medical RAG gateway. */
const { handler } = require("../utils/controllerHelpers");
const medicalRagService = require("../services/medicalRagService");

module.exports = {
  /** POST /api/doctor/patients/:id/rag/ask */
  ask: handler(medicalRagService.ask),

  /** POST /api/doctor/patients/:id/rag/summary */
  summary: handler(medicalRagService.summary),

  /** GET /api/doctor/patients/:id/rag/conversations */
  listConversations: handler(medicalRagService.listConversations),
  listEvidenceSources: handler(medicalRagService.listEvidenceSources),

  /** GET /api/doctor/rag/conversations/:id */
  getConversation: handler(medicalRagService.getConversation),

  /** POST /api/internal/agents/rag/documents — service token only, 202 Accepted. */
  ingest: handler(medicalRagService.ingest, 202),

  /** GET /api/internal/agents/rag/health — liveness, never a readiness claim. */
  readiness: handler(medicalRagService.readiness),
};
