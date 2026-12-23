/** Thin HTTP layer for the AI Scheduling Agent gateway. */
const { handler } = require("../utils/controllerHelpers");
const aiSchedulingService = require("../services/aiSchedulingService");

module.exports = {
  /** GET /api/staff/ai-scheduling/eligible-requests */
  listEligible: handler(aiSchedulingService.listEligible),

  /** POST /api/staff/ai-scheduling/runs */
  createRun: handler(aiSchedulingService.createRun, 201),

  listRuns: handler(aiSchedulingService.listRuns),
  listProposals: handler(aiSchedulingService.listProposals),

  /** GET /api/staff/ai-scheduling/runs/:id */
  getRun: handler(aiSchedulingService.getRun),

  /** POST /api/staff/ai-scheduling/proposals/:id/confirm */
  confirmProposal: handler(aiSchedulingService.confirmProposal),

  /** GET /api/staff/ai-scheduling/health */
  readiness: handler(aiSchedulingService.readiness),

  /** GET /api/doctor/ai-scheduling/reviews */
  listReviews: handler(aiSchedulingService.listReviews),

  /** GET /api/doctor/ai-scheduling/reviews/:id */
  getReview: handler(aiSchedulingService.getReview),

  /** POST /api/doctor/ai-scheduling/reviews/:id/decision */
  decideReview: handler(aiSchedulingService.decideReview),
};
