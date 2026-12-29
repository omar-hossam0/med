const auditService = require("./auditService");
const { httpError } = require("../utils/httpError");
const { sha256 } = require("../utils/dbHelpers");

async function insertExecution(client, envelope, fields) {
  const inputHash = sha256(JSON.stringify(fields.input));
  try {
    const { rows } = await client.query(
      `INSERT INTO agent_executions
         (agent_code, status, patient_user_id, consultation_id,
          source_transcript_version_id, source_report_version_id,
          reference_document_version_id, engine, engine_version,
          requested_by_user_id, idempotency_key, attempt_number,
          retry_of_execution_id, model_provider, model_name, model_version,
          prompt_version, input_hash, output_hash, started_at, completed_at,
          metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
               $14, $15, $16, $17, $18, $19, $20, $21, $22::jsonb)
       RETURNING *`,
      [
        fields.agentCode,
        fields.status || "queued",
        fields.patientUserId ?? null,
        fields.consultationId ?? null,
        fields.sourceTranscriptVersionId ?? null,
        fields.sourceReportVersionId ?? null,
        fields.referenceDocumentVersionId ?? null,
        fields.engine ?? null,
        fields.engineVersion ?? null,
        fields.requestedByUserId ?? null,
        envelope.idempotencyKey,
        envelope.attemptNumber,
        envelope.retryOfExecutionId ?? null,
        envelope.modelProvider ?? null,
        envelope.modelName ?? null,
        envelope.modelVersion ?? null,
        envelope.promptVersion ?? null,
        inputHash,
        fields.outputHash ?? null,
        fields.startedAt ?? null,
        fields.completedAt ?? null,
        JSON.stringify(fields.metadata || {}),
      ]
    );
    await auditService.record(client, {
      actorType: "service",
      eventType: "agent.execution_registered",
      eventCategory: "system",
      entityType: "agent_execution",
      entityId: rows[0].id,
      metadata: { agent_code: fields.agentCode, status: fields.status || "queued", attempt: envelope.attemptNumber },
    });
    return rows[0];
  } catch (err) {
    if (err.code === "23505" && String(err.constraint || "").includes("idempotency")) {
      throw httpError(409, "agent_execution_conflict", "This agent execution was already registered (idempotency key replay).");
    }
    if (err.code === "23514" && /has not been reviewed|was rejected/i.test(String(err.message))) {
      throw httpError(409, /transcript/i.test(String(err.message)) ? "transcript_not_approved" : "report_not_approved",
        "The agent input version has not been approved by a doctor.");
    }
    throw err;
  }
}

module.exports = { insertExecution };
