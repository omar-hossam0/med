/**
 * Durable Agent 1 work. Each execution is one attempt. No transport call is
 * made inside a database transaction. Only a digest of the lease secret is kept.
 */
const crypto = require("node:crypto");
const { assertUuid, iso, sha256, withTransaction, localDateIn } = require("../utils/dbHelpers");
const { httpError } = require("../utils/httpError");
const { configuredSecret, safeEqual } = require("../middleware/serviceAuth");
const audit = require("./auditService");
const access = require("./accessService");
const colab = require("./colabDemo");
const { DRAFT_TYPES, inspectDrafts, validIncomplete } = require("../utils/reportDrafts");

const AGENT = "agent_1_report_generation";
const SCHEMA = "report-dispatch-v1";
const MAX_ATTEMPTS = 3;
const LEASE_SECONDS = 60;
const FAILURES = ["provider_timeout", "provider_unavailable", "invalid_output", "incomplete_output"];
const conflict = () => httpError(409, "claim_conflict", "This report claim is no longer valid.");

function enabled() {
  return process.env.AGENT_DISPATCH_ENABLED === "true" && configuredSecret(process.env.AGENT_SERVICE_TOKEN) &&
    (!colab.configured() || ["development", "test"].includes(process.env.NODE_ENV));
}

function demoSource(versionId, speechParam, manualParam) {
  return `EXISTS (
    SELECT 1 FROM transcript_versions v
    JOIN transcripts t ON t.id = v.transcript_id
    WHERE v.id = ${versionId} AND v.content_format = 'plain_text' AND t.language = 'en'
      AND ((t.source = 'manual' AND t.recording_id IS NULL AND v.content = ${manualParam})
        OR (v.content = ANY(${speechParam}::text[]) AND EXISTS (
          SELECT 1 FROM transcript_versions first_v JOIN agent_executions stt ON stt.id = first_v.generated_by_execution_id
           WHERE first_v.transcript_id = t.id AND first_v.version_number = 1
             AND stt.consultation_id = t.consultation_id AND stt.engine = 'colab_fixture'
             AND stt.agent_code = 'speech_to_text' AND stt.status = 'succeeded'
        )))
  )`;
}

async function canSendDemoSource(client, versionId) {
  const { rows: [row] } = await client.query(
    `SELECT ${demoSource("$1", "$2", "$3")} AS allowed`,
    [versionId, colab.DEMO_TEXTS, colab.MANUAL_DEMO_TEXT]);
  return row.allowed;
}

function jobIdentity(source, intent) {
  const input = { schema: SCHEMA, operation: AGENT, intent, consultation_id: source.consultation_id,
    source_transcript_version_id: source.id, content: source.content, format: source.content_format,
    language: source.language };
  return { key: AGENT + ":" + source.id + ":" + intent, hash: sha256(JSON.stringify(input)) };
}

// The reviewer's authority may have changed since approval. Lock the exact
// source, encounter, grant, role and consent through the short transaction.
async function eligibleSource(client, id) {
  const { rows: [source] } = await client.query(
    `SELECT tv.id, tv.content, tv.content_format, tv.reviewed_by_user_id, t.language,
            c.id AS consultation_id, c.patient_user_id, c.doctor_user_id,
            COALESCE(c.started_at, a.scheduled_start_at) AS visit_at,
            COALESCE(cl.timezone, 'Africa/Cairo') AS clinic_timezone
       FROM transcript_versions tv JOIN transcripts t ON t.id = tv.transcript_id
       JOIN consultations c ON c.id = t.consultation_id
       LEFT JOIN appointments a ON a.id = c.appointment_id
       LEFT JOIN clinic_locations cl ON cl.id = a.clinic_location_id
       JOIN consultation_consents cc ON cc.consultation_id = c.id AND cc.patient_user_id = c.patient_user_id
       JOIN users u ON u.id = tv.reviewed_by_user_id
       JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
       JOIN role_permissions rp ON rp.role_id = r.id JOIN permissions p ON p.id = rp.permission_id
      WHERE tv.id = $1 AND tv.review_decision = 'approved' AND c.status <> 'cancelled'
        AND cc.consent_type = 'ai_assisted_documentation' AND cc.status = 'granted'
        AND cc.granted_at <= clock_timestamp() AND cc.revoked_at IS NULL
        AND u.status = 'active' AND r.name = 'doctor' AND p.code = 'transcripts.approve'
      FOR UPDATE OF c FOR SHARE OF tv, t, cc, u, ur, r, rp, p`, [id]);
  if (!source) return null;
  if (source.doctor_user_id !== source.reviewed_by_user_id) {
    const grant = await client.query(
      `SELECT 1 FROM care_relationships
        WHERE patient_user_id = $1 AND doctor_user_id = $2 AND status = 'active'
          AND (expires_at IS NULL OR expires_at > clock_timestamp()) FOR SHARE`,
      [source.patient_user_id, source.reviewed_by_user_id]);
    if (!grant.rowCount) return null;
  }
  // Do not let a slow result supersede a newer approval.
  const { rows: [latest] } = await client.query(
    `SELECT tv.id FROM transcript_versions tv JOIN transcripts t ON t.id = tv.transcript_id
      WHERE t.consultation_id = $1 AND tv.review_decision = 'approved'
      ORDER BY tv.reviewed_at DESC, tv.id DESC LIMIT 1`, [source.consultation_id]);
  return latest?.id === source.id ? source : null;
}

async function record(client, row, status, errorCode = null) {
  await audit.record(client, {
    actorType: "service", eventType: "agent." + status, eventCategory: "system",
    entityType: "agent_execution", entityId: row.id, patientUserId: row.patient_user_id,
    metadata: { agent_code: AGENT, attempt: row.attempt_number, status, error_code: errorCode },
  });
}

async function queue(client, source, intent, previous = null) {
  const { key, hash } = jobIdentity(source, intent);
  const attempt = previous ? previous.attempt_number + 1 : 1;
  const { rows: [row] } = await client.query(
    `INSERT INTO agent_executions
       (agent_code, status, consultation_id, patient_user_id, source_transcript_version_id,
        requested_by_user_id, idempotency_key, input_hash, attempt_number, retry_of_execution_id, metadata)
     VALUES ($1, 'queued', $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
     ON CONFLICT (agent_code, idempotency_key, attempt_number) DO NOTHING RETURNING *`,
    [AGENT, source.consultation_id, source.patient_user_id, source.id, source.reviewed_by_user_id,
      key, hash, attempt, previous?.id || null, JSON.stringify({ dispatch: SCHEMA, intent })]);
  if (row) await record(client, row, "queued");
  return Boolean(row);
}

async function enqueueApproval(client, versionId) {
  const source = await eligibleSource(client, versionId);
  // Missing consent never blocks manual approval. Pausing the worker still
  // leaves eligible approvals durably queued for a later restart.
  if (source) await queue(client, source, "initial");
}

async function regenerate(ctx) {
  // An explicit "generate now" request must not queue silently into a paused
  // deployment: the doctor would see success and no reports would ever appear.
  if (!enabled()) {
    throw httpError(
      503,
      "dispatch_paused",
      "Report generation is not configured in this deployment. The approved transcript is preserved."
    );
  }
  const id = assertUuid(ctx.params.id, "Transcript version");
  const intent = assertUuid(ctx.body.generation_id, "Generation").toLowerCase();
  return withTransaction(async client => {
    const version = await access.assertTranscriptVersionAccess(client, ctx, id, { forReview: true });
    if (version.review_decision !== "approved") {
      throw httpError(409, "transcript_not_approved", "A doctor-approved transcript version is required.");
    }
    if (version.reviewed_by_user_id !== ctx.actorId) {
      throw httpError(403, "reviewer_required", "Only the approving doctor can request generation.");
    }
    const source = await eligibleSource(client, id);
    if (!source) throw httpError(409, "source_ineligible", "A current approval and AI consent are required.");
    if (colab.configured() && !await canSendDemoSource(client, id)) {
      throw httpError(409, "demo_source_ineligible", "The Colab demo accepts only the approved synthetic transcripts.");
    }
    const { key } = jobIdentity(source, intent);
    const { rows: [work] } = await client.query(
      `SELECT EXISTS (
         SELECT 1 FROM agent_executions WHERE agent_code = $1 AND idempotency_key = $2
       ) AS duplicate, EXISTS (
         SELECT 1 FROM agent_executions
          WHERE agent_code = $1 AND source_transcript_version_id = $3 AND metadata->>'dispatch' = $4
            AND status IN ('queued', 'running')
       ) AS pending`, [AGENT, key, id, SCHEMA]);
    if (work.duplicate) return { queued: false, duplicate: true };
    if (work.pending) throw httpError(409, "generation_in_progress", "This transcript already has an active generation request.");
    const queued = await queue(client, source, intent);
    return { queued, duplicate: !queued };
  });
}

async function verifySource(client, row) {
  const source = await eligibleSource(client, row.source_transcript_version_id);
  if (!source || source.patient_user_id !== row.patient_user_id ||
      source.consultation_id !== row.consultation_id || source.reviewed_by_user_id !== row.requested_by_user_id) return null;
  const { key, hash } = jobIdentity(source, row.metadata.intent);
  return key === row.idempotency_key && hash === row.input_hash ? source : null;
}

async function terminate(client, row, source, code, incomplete = {}) {
  const status = source ? "failed" : "cancelled";
  const retry = Boolean(source && row.attempt_number < MAX_ATTEMPTS &&
    !["invalid_output", "incomplete_output"].includes(code));
  await client.query(
    `UPDATE agent_executions SET status = $2, error_code = $3, completed_at = clock_timestamp(),
       metadata = (metadata - 'claim_hash') || $4::jsonb WHERE id = $1`, [
      row.id, status, code, JSON.stringify(code === "incomplete_output" ? { incomplete } : {}),
    ]);
  await record(client, row, status, code);
  if (retry) await queue(client, source, row.metadata.intent, row);
  return { execution: { id: row.id, status }, retryQueued: retry };
}

function provenance(body) {
  const values = [body.model_provider, body.model_name, body.model_version, body.prompt_version];
  if (!values.every((v, i) => typeof v === "string" && v.length <= [80, 120, 80, 50][i] &&
      /^[a-z0-9][a-z0-9._:/-]*$/i.test(v))) {
    throw httpError(400, "validation_error", "Provider, model and prompt versions are required.");
  }
  return values;
}

async function claim({ body }) {
  if (!enabled()) return { disabled: true, job: null };
  const labels = provenance(body);
  const demo = colab.configured();
  if (demo !== (body.model_provider === colab.LABELS.model_provider) ||
      (demo && (!["development", "test"].includes(process.env.NODE_ENV) ||
        Object.entries(colab.LABELS).some(([key, value]) => body[key] !== value)))) {
    return { disabled: true, job: null };
  }
  return withTransaction(async client => {
    // The demo leaves unrelated queued jobs available to their normal worker.
    const fixtureOnly = demo ? `AND ${demoSource("work.source_transcript_version_id", "$4", "$5")}` : "";
    const params = [AGENT, SCHEMA, LEASE_SECONDS];
    if (demo) params.push(colab.DEMO_TEXTS, colab.MANUAL_DEMO_TEXT);
    const { rows: [row] } = await client.query(
      `SELECT * FROM agent_executions work
        WHERE agent_code = $1 AND metadata->>'dispatch' = $2
          ${fixtureOnly}
          AND (status = 'queued' OR (status = 'running'
            AND started_at <= clock_timestamp() - $3 * interval '1 second'))
        ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`, params);
    if (!row) return { job: null };
    const source = await verifySource(client, row);
    if (!source || row.status === "running") {
      await terminate(client, row, source, source ? "lease_expired" : "source_ineligible");
      return { job: null };
    }
    const secret = crypto.randomBytes(32).toString("hex");
    await client.query(
      `UPDATE agent_executions SET status = 'running', started_at = clock_timestamp(),
         model_provider = $2, model_name = $3, model_version = $4, prompt_version = $5,
         metadata = metadata || jsonb_build_object('claim_hash', $6::text) WHERE id = $1`,
      [row.id, ...labels, sha256(secret)]);
    await record(client, row, "running");
    return { job: {
      execution_id: row.id, attempt_number: row.attempt_number, idempotency_key: row.idempotency_key,
      claim_token: secret, input_hash: row.input_hash, source_transcript_version_id: source.id,
      consultation_id: source.consultation_id,
      input: { schema: SCHEMA, intent: row.metadata.intent, content: source.content,
        format: source.content_format, language: source.language,
        consultation_date: source.visit_at ? localDateIn(source.clinic_timezone, new Date(source.visit_at)) : null },
    } };
  });
}

function validDrafts(reports) {
  return Boolean(inspectDrafts(reports)?.drafts);
}

async function complete({ body }, saveDrafts) {
  if (!enabled()) throw httpError(503, "dispatch_paused", "Report dispatch is paused.");
  if (!body.execution_id || typeof body.claim_token !== "string") throw conflict();
  const id = assertUuid(body.execution_id, "Execution");
  const result = await withTransaction(async client => {
    const { rows: [row] } = await client.query(
      `SELECT * FROM agent_executions WHERE id = $1 AND agent_code = $2
        AND metadata->>'dispatch' = $3 AND status = 'running' FOR UPDATE`, [id, AGENT, SCHEMA]);
    if (!row || row.attempt_number !== body.attempt_number || row.input_hash !== body.input_hash ||
        row.idempotency_key !== body.idempotency_key || row.consultation_id !== body.consultation_id ||
        row.source_transcript_version_id !== body.source_transcript_version_id ||
        !safeEqual(row.metadata.claim_hash, sha256(body.claim_token))) throw conflict();
    const source = await verifySource(client, row);
    const { rows: [lease] } = await client.query(
      "SELECT started_at + $2 * interval '1 second' > clock_timestamp() AS valid FROM agent_executions WHERE id = $1",
      [row.id, LEASE_SECONDS]);
    if (!source || !lease.valid) {
      await terminate(client, row, source, source ? "lease_expired" : "source_ineligible");
      return null;
    }
    if (body.error_code !== undefined) {
      const code = FAILURES.includes(body.error_code) && body.reports === undefined ? body.error_code : "invalid_output";
      if (code === "incomplete_output" && !validIncomplete(body.incomplete)) {
        return terminate(client, row, source, "invalid_output");
      }
      return terminate(client, row, source, code, body.incomplete);
    }
    const checked = inspectDrafts(body.reports);
    if (!checked) return terminate(client, row, source, "invalid_output");
    if (checked.incomplete) return terminate(client, row, source, "incomplete_output", checked.incomplete);
    const reports = await saveDrafts(client, {
      consultation: { id: source.consultation_id, patient_user_id: source.patient_user_id,
        doctor_user_id: source.doctor_user_id },
      transcriptVersionId: source.id, executionId: row.id,
      contentByType: checked.drafts,
    });
    await client.query(
      `UPDATE agent_executions SET status = 'succeeded', completed_at = clock_timestamp(),
         output_hash = $2, metadata = (metadata - 'claim_hash') || jsonb_build_object('report_count', $3::int)
       WHERE id = $1`, [row.id, sha256(JSON.stringify(body.reports)), reports.length]);
    await record(client, row, "succeeded");
    return { execution: { id: row.id, status: "succeeded", agentCode: AGENT }, reports };
  });
  // Commit cancellation or expiry before returning the conflict.
  if (!result) throw conflict();
  return result;
}

async function snapshot(client, consultation) {
  const { rows: [row] } = await client.query(
    `SELECT id, status, attempt_number, source_transcript_version_id, metadata->'incomplete' AS incomplete,
            COALESCE(error_code, (SELECT prior.error_code FROM agent_executions prior
              WHERE prior.id = current_job.retry_of_execution_id AND current_job.status = 'queued')) AS error_code,
            created_at, started_at, completed_at,
            (SELECT jsonb_object_agg(r.report_type, v.id)
               FROM report_versions v JOIN medical_reports r ON r.id = v.report_id
              WHERE v.generated_by_execution_id = current_job.id
                AND v.source_transcript_version_id = current_job.source_transcript_version_id
                AND r.consultation_id = current_job.consultation_id) AS versions
       FROM agent_executions current_job WHERE consultation_id = $1 AND patient_user_id = $2
         AND agent_code = $3 AND metadata->>'dispatch' = $4
       ORDER BY created_at DESC, attempt_number DESC, id DESC LIMIT 1`,
    [consultation.id, consultation.patient_user_id, AGENT, SCHEMA]);
  const status = row?.status ?? "idle";
  const incomplete = validIncomplete(row?.incomplete) ? row.incomplete : {};
  const allReady = DRAFT_TYPES.every(type => row?.versions?.[type]);
  let state = status;
  if (status === "queued") state = "waiting";
  if (status === "succeeded") state = allReady ? "ready" : "incomplete";
  if (status === "failed" && row.error_code === "incomplete_output") state = "incomplete";
  const outputs = Object.fromEntries(DRAFT_TYPES.map(type => {
    const versionId = row?.versions?.[type] ?? null;
    const terminal = ["failed", "cancelled", "incomplete"].includes(state);
    const outputState = versionId ? "ready" : incomplete[type] ?? (terminal ? "not_saved" : "pending");
    return [type, { state: outputState, versionId }];
  }));
  return {
    disabled: !enabled(), status, state, attempt: row?.attempt_number ?? 0,
    executionId: row?.id ?? null, outputs, report3: "reserved",
    sourceVersionId: row?.source_transcript_version_id || null,
    retryable: row?.status === "queued" && row.attempt_number > 1,
    errorCode: [...FAILURES, "source_ineligible", "lease_expired"].includes(row?.error_code) ? row.error_code : null, queuedAt: iso(row?.created_at),
    startedAt: iso(row?.started_at), completedAt: iso(row?.completed_at),
  };
}

module.exports = { enqueueApproval, regenerate, claim, complete, snapshot, jobIdentity, validDrafts, canSendDemoSource };
