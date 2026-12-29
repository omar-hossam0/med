const { PROFILE_SECTIONS, profileDraftContent } = require("../utils/reportContent");
const { httpError } = require("../utils/httpError");
const { sha256 } = require("../utils/dbHelpers");
const { insertExecution } = require("./executionRegistration");

const ENGINE = "profile_sections";
const supported = new Set([...PROFILE_SECTIONS.map(([key]) => key), "consultation_date", "full_report_text"]);

// Report 2 contains narrative sections. Preserve negation and uncertainty verbatim.
// A mention of a drug, diagnosis or test is not a prescription, diagnosis or order.
function buildProposals(version, history) {
  const profile = profileDraftContent(version.content);
  if (!profile || version.content_schema_version !== "v1" ||
      Object.keys(version.content).some(key => !supported.has(key))) {
    throw httpError(422, "invalid_report_content", "Save a valid structured profile before approving Report 2.");
  }
  const proposals = [];
  for (const [key, label] of PROFILE_SECTIONS) {
    const description = profile[key];
    if (!description) continue;
    const title = key === "assessment_and_diagnosis" ? "Assessment and diagnosis" : label;
    const previous = history.find(row => row.title === title);
    const date = profile.consultation_date ?? null;
    if (previous && previous.description === description && previous.occurred_on === date) continue;
    proposals.push({
      previousId: previous?.id ?? null,
      changes: { entry_type: "other", title, description, occurred_on: date, record_status: "historical" },
      conflict: previous ? { previous_text: previous.description, previous_date: previous.occurred_on ?? "Not recorded" } : null,
    });
  }
  return proposals;
}

// Called inside the approval transaction, holding the report and version locks.
// An unsuccessful generation rolls back the approval and any supersessions.
async function generateProfileProposals(client, version, actorId) {
  const newer = await client.query(
    `SELECT 1 FROM report_versions WHERE report_id = $1 AND version_number > $2 AND review_decision = 'approved'`,
    [version.report_id, version.version_number]);
  if (newer.rowCount) {
    throw httpError(409, "version_conflict", "A newer version of this profile is already approved.");
  }

  // Wait for any in-flight application before reading the current chart.
  const superseded = await client.query(
    `UPDATE record_update_proposals p SET status = 'superseded',
            reviewed_by_user_id = COALESCE(p.reviewed_by_user_id, $2), reviewed_at = COALESCE(p.reviewed_at, now())
       FROM report_versions rv
      WHERE rv.id = p.source_report_version_id AND rv.report_id = $1
        AND p.patient_user_id = $3 AND p.status IN ('proposed','approved')
      RETURNING p.id`,
    [version.report_id, actorId, version.patient_user_id]);

  const { rows } = await client.query(
    `SELECT h.id, h.title, h.description, to_char(h.occurred_on, 'YYYY-MM-DD') AS occurred_on
       FROM medical_history_entries h
       JOIN report_versions rv ON rv.id = h.source_report_version_id
       JOIN record_update_proposals p ON p.id = h.source_proposal_id
       JOIN agent_executions e ON e.id = p.agent_execution_id
      WHERE rv.report_id = $1 AND h.patient_user_id = $2 AND e.engine = $3
        AND h.superseded_by_id IS NULL AND p.status = 'applied'`,
    [version.report_id, version.patient_user_id, ENGINE]);
  const proposals = buildProposals(version, rows);
  const now = new Date();
  const execution = await insertExecution(client, {
    idempotencyKey: `profile-sections:${version.id}`, attemptNumber: 1,
  }, {
    // Migration 009 requires this legacy execution code for provenance.
    agentCode: "agent_2_profile_organization", engine: ENGINE, engineVersion: "1",
    status: "succeeded", requestedByUserId: actorId,
    patientUserId: version.patient_user_id, consultationId: version.consultation_id,
    sourceReportVersionId: version.id, input: { version: version.id, hash: version.content_hash },
    outputHash: sha256(JSON.stringify(proposals)), startedAt: now, completedAt: now,
    metadata: { proposal_count: proposals.length },
  });
  const proposalIds = [];
  for (const { previousId, changes, conflict } of proposals) {
    const result = await client.query(
      `INSERT INTO record_update_proposals
         (patient_user_id, agent_execution_id, source_report_version_id, target_entity_type, target_entity_id,
          proposal_type, proposed_changes, rationale, conflict_detected, conflict_details, status)
       VALUES ($1,$2,$3,'medical_history_entry',$4,$5,$6,$7,$8,$9,'proposed') RETURNING id`,
      [version.patient_user_id, execution.id, version.id, previousId, previousId ? "correct" : "create",
        changes, `${changes.title} from approved Report 2 v${version.version_number}.`, !!conflict, conflict]);
    proposalIds.push(result.rows[0].id);
  }
  return { proposalIds, supersededProposalIds: superseded.rows.map(row => row.id), executionId: execution.id };
}

module.exports = { generateProfileProposals };
