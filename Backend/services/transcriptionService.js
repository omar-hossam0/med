/** Single-process synthetic transcription. Lock order is visit, recording, attempt. */
const crypto = require("node:crypto");
const access = require("./accessService");
const audit = require("./auditService");
const audio = require("./syntheticAudio");
const colab = require("./colabDemo");
const { safeEqual } = require("../middleware/serviceAuth");
const { assertUuid, sha256, withTransaction } = require("../utils/dbHelpers");
const { httpError } = require("../utils/httpError");

const MAX_ATTEMPTS = 3;
const LEASE_MS = 60000;
const RECOGNITION_ERRORS = new Set(["recognizer_failed", "provider_timeout", "provider_unavailable", "invalid_output"]);
const conflict = () => httpError(409, "claim_conflict", "This transcription claim is no longer valid.");
const notFound = () => httpError(404, "not_found", "Recording not found.");
const expired = row => new Date(row.retention_expires_at).getTime() <= Date.now();
const stale = job => job?.status === "running" && Date.now() - new Date(job.started_at).getTime() >= LEASE_MS;
const key = id => "synthetic-stt-v1:" + id;

function assertOwner(visit, ctx) {
  if (visit.doctor_user_id !== ctx.actorId || !ctx.user.permissions.includes("transcripts.review")) {
    throw httpError(403, "clinical_access_denied", "Only the assigned doctor can transfer this fixture.");
  }
  if (!["in_progress", "completed"].includes(visit.status)) {
    throw httpError(409, "invalid_visit_state", "An active or completed consultation is required.");
  }
}

async function recording(client, visit, id) {
  const { rows: [row] } = await client.query(
    `SELECT * FROM consultation_recordings WHERE id = $1 AND consultation_id = $2
       AND storage_provider = $3 FOR UPDATE`, [id, visit.id, audio.PROVIDER]);
  if (!row || row.created_by_user_id !== visit.doctor_user_id) throw notFound();
  return row;
}

async function consent(client, visit, row, transcribing) {
  const { rows } = await client.query(
    `SELECT id, consent_type FROM consultation_consents WHERE consultation_id = $1 AND patient_user_id = $2
       AND status = 'granted' AND revoked_at IS NULL AND granted_at <= clock_timestamp()
       AND ((consent_type = 'audio_recording' AND id = $3) OR consent_type = 'transcription')
       FOR SHARE`, [visit.id, visit.patient_user_id, row.consent_id]);
  return rows.some(r => r.consent_type === "audio_recording") &&
    (!transcribing || rows.some(r => r.consent_type === "transcription"));
}

async function authorize(client, ctx, transcribing) {
  audio.requireEnabled();
  const id = assertUuid(ctx.params.recordingId, "Recording");
  const visit = await access.assertConsultationAccess(client, ctx, ctx.params.id, { forUpdate: true });
  assertOwner(visit, ctx);
  const row = await recording(client, visit, id);
  if (!await consent(client, visit, row, transcribing)) {
    throw httpError(403, "consent_required", "Current consent is required for this operation.");
  }
  if (expired(row) || row.status === "deleted") throw httpError(410, "recording_expired", "Recording unavailable.");
  return { visit, row };
}

async function event(client, visit, row, action, actor = null, execution = null) {
  await audit.record(client, {
    actorType: actor ? "user" : "service", actorUserId: actor,
    eventType: "recording." + action, eventCategory: "clinical_access",
    entityType: "consultation_recording", entityId: row.id, patientUserId: visit.patient_user_id,
    metadata: { consultation_id: visit.id, execution_id: execution },
  });
}

async function retire(client, visit, row, reason) {
  await client.query(
    `UPDATE agent_executions SET status = 'cancelled', completed_at = clock_timestamp(),
       error_code = $2, metadata = metadata - 'claim_hash'
     WHERE agent_code = 'speech_to_text' AND idempotency_key = $1 AND status = 'running'`,
    [key(row.id), reason]);
  await client.query(
    "UPDATE consultation_recordings SET status='deleted', deleted_at=clock_timestamp() WHERE id=$1", [row.id]);
  await event(client, visit, row, reason);
}

async function cancelForConsent(client, visit) {
  const { rows } = await client.query(
    `SELECT * FROM consultation_recordings WHERE consultation_id=$1 AND storage_provider=$2
       AND status <> 'deleted' FOR UPDATE`, [visit.id, audio.PROVIDER]);
  for (const row of rows) await retire(client, visit, row, "consent_revoked");
  return rows.map(row => row.id);
}

// Expiry discards the memory object before attempting to update metadata.
// The read and write gates also enforce the deadline after process loss.
async function expire(visit, id) {
  await withTransaction(async client => {
    await client.query("SELECT id FROM consultations WHERE id=$1 FOR UPDATE", [visit.id]);
    const row = await recording(client, visit, id);
    if (row.status !== "deleted" && expired(row)) await retire(client, visit, row, "expired");
  });
}

async function beforeUpload(req, res, next) {
  try {
    if (!req.is("audio/wav")) throw httpError(415, "unsupported_media_type", "Use audio/wav.");
    await withTransaction(client => authorize(client, { params: req.params, user: req.user, actorId: req.user.id }, false));
    next();
  } catch (err) { next(err); }
}

async function upload(ctx) {
  // Recheck after the body arrives. Never hold a row lock while receiving bytes.
  let staged;
  try {
    const result = await withTransaction(async client => {
      const { visit, row } = await authorize(client, ctx, false);
      try {
        audio.validate(ctx.body);
      } catch (err) {
        // Persist the failure for refresh without invalidating a previous
        // successful upload or disturbing a running transcription.
        if (err.code !== "fixture_required" || row.status !== "pending_upload") throw err;
        await client.query("UPDATE consultation_recordings SET status='failed' WHERE id=$1", [row.id]);
        await event(client, visit, row, "upload_failed", ctx.actorId);
        return { error: err };
      }
      if (audio.get(row)) return { recording: { id: row.id, status: row.status }, duplicate: true };
      if (row.status === "processing") {
        await client.query(
          `UPDATE agent_executions SET status='failed', error_code='audio_lost', completed_at=clock_timestamp(),
             metadata=metadata-'claim_hash' WHERE agent_code='speech_to_text'
             AND idempotency_key=$1 AND status='running'`, [key(row.id)]);
      }
      const { rows: [saved] } = await client.query(
        `UPDATE consultation_recordings SET status='uploaded', checksum_sha256=$2, size_bytes=$3,
           duration_seconds=$4 WHERE id=$1 RETURNING *`, [row.id, audio.DIGEST, audio.SIZE, audio.SECONDS]);
      await event(client, visit, saved, "uploaded", ctx.actorId);
      const owner = { id: visit.id, patient_user_id: visit.patient_user_id, doctor_user_id: visit.doctor_user_id };
      audio.put(saved, ctx.body, () => expire(owner, row.id).catch(() => {
        console.error("[speech] Expired recording metadata could not be updated.");
      }));
      staged = saved.id;
      return { recording: { id: saved.id, status: saved.status }, duplicate: false };
    });
    if (result.error) throw result.error;
    return result;
  } catch (err) {
    if (staged) audio.discard(staged);
    throw err;
  } finally {
    if (Buffer.isBuffer(ctx.body)) ctx.body.fill(0);
  }
}

async function uploadApprovedFixture(ctx) {
  const bytes = require("node:fs").readFileSync(require("node:path").join(__dirname, "../tests/fixtures/synthetic-speech.wav"));
  return upload({ ...ctx, body: bytes });
}

function inputHash(visit, row) {
  return sha256(JSON.stringify([visit.id, visit.patient_user_id, visit.doctor_user_id, row.id,
    row.consent_id, row.storage_key, row.checksum_sha256, row.size_bytes, row.duration_seconds]));
}

async function hasTranscript(client, consultationId) {
  return (await client.query("SELECT 1 FROM transcripts WHERE consultation_id=$1 LIMIT 1", [consultationId])).rowCount > 0;
}

async function finish(client, visit, row, job, code) {
  await client.query(
    `UPDATE agent_executions SET status='failed', error_code=$2, completed_at=clock_timestamp(),
       metadata=metadata-'claim_hash' WHERE id=$1`, [job.id, code]);
  await client.query("UPDATE consultation_recordings SET status='failed' WHERE id=$1", [row.id]);
  await event(client, visit, row, code, null, job.id);
}

async function claim(ctx) {
  return withTransaction(async client => {
    const { visit, row } = await authorize(client, ctx, true);
    if (!audio.get(row)) throw httpError(409, "upload_required", "Upload the synthetic fixture first.");
    if (await hasTranscript(client, visit.id)) {
      throw httpError(409, "transcript_exists", "Continue editing the existing transcript.");
    }
    const { rows: [previous] } = await client.query(
      `SELECT * FROM agent_executions WHERE agent_code='speech_to_text' AND idempotency_key=$1
         ORDER BY attempt_number DESC LIMIT 1 FOR UPDATE`, [key(row.id)]);
    if (previous) {
      if (stale(previous)) await finish(client, visit, row, previous, "lease_expired");
      else if (previous.status !== "failed") throw conflict();
      if (previous.attempt_number >= MAX_ATTEMPTS) return null;
    }
    const secret = crypto.randomBytes(32).toString("hex");
    const attempt = (previous?.attempt_number || 0) + 1;
    const hash = inputHash(visit, row);
    const remote = colab.configured();
    const { rows: [job] } = await client.query(
      `INSERT INTO agent_executions (agent_code,status,consultation_id,patient_user_id,requested_by_user_id,
         idempotency_key,attempt_number,retry_of_execution_id,input_hash,engine,engine_version,started_at,metadata)
       VALUES ('speech_to_text','running',$1,$2,$3,$4,$5,$6,$7,$8,$9,clock_timestamp(),$10::jsonb)
       RETURNING id`, [visit.id, visit.patient_user_id, ctx.actorId, key(row.id), attempt, previous?.id || null,
        hash, remote ? "colab_fixture" : "synthetic_fixture", remote ? colab.STT_MODEL : "1",
        JSON.stringify({ recording_id: row.id, claim_hash: sha256(secret) })]);
    await client.query("UPDATE consultation_recordings SET status='processing' WHERE id=$1", [row.id]);
    await event(client, visit, row, "processing", ctx.actorId, job.id);
    return { row, remote, receipt: { consultation_id: visit.id, recording_id: row.id, execution_id: job.id,
      attempt_number: attempt, idempotency_key: key(row.id), input_hash: hash, claim_token: secret } };
  });
}

async function complete({ body }, remote = false) {
  audio.requireEnabled();
  if (typeof body.claim_token !== "string" || !body.execution_id || body.storage_key !== undefined) throw conflict();
  const result = await withTransaction(async client => {
    const { rows: [visit] } = await client.query("SELECT * FROM consultations WHERE id=$1 FOR UPDATE",
      [assertUuid(body.consultation_id, "Consultation")]);
    if (!visit) throw conflict();
    const row = await recording(client, visit, assertUuid(body.recording_id, "Recording"));
    const { rows: [job] } = await client.query(
      `SELECT * FROM agent_executions WHERE id=$1 AND agent_code='speech_to_text' AND status='running'
         AND consultation_id=$2 AND idempotency_key=$3 AND engine IN ('synthetic_fixture','colab_fixture') FOR UPDATE`,
      [assertUuid(body.execution_id, "Execution"), visit.id, key(row.id)]);
    if (!job || (job.engine === "colab_fixture") !== remote ||
        row.status !== "processing" || job.patient_user_id !== visit.patient_user_id ||
        job.requested_by_user_id !== visit.doctor_user_id || job.metadata.recording_id !== row.id ||
        job.attempt_number !== body.attempt_number || job.idempotency_key !== body.idempotency_key ||
        job.input_hash !== body.input_hash || job.input_hash !== inputHash(visit, row) ||
        !safeEqual(job.metadata.claim_hash, sha256(body.claim_token))) throw conflict();

    const actor = await client.query(
      `SELECT p.code FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
         JOIN role_permissions rp ON rp.role_id=r.id JOIN permissions p ON p.id=rp.permission_id
       WHERE u.id=$1 AND u.status='active' AND r.name='doctor'
         AND p.code IN ('consultations.view_authorized','transcripts.review')
       FOR SHARE OF u,ur,r,rp,p`, [job.requested_by_user_id]);
    if (actor.rowCount !== 2 || !["in_progress","completed"].includes(visit.status) ||
        !await consent(client, visit, row, true) || expired(row) || await hasTranscript(client, visit.id)) {
      await retire(client, visit, row, "source_ineligible");
      return { discard: row.id, conflict: true };
    }
    const bytes = audio.get(row);
    if (!bytes || stale(job)) {
      await finish(client, visit, row, job, bytes ? "lease_expired" : "audio_lost");
      return { conflict: true };
    }
    const expected = audio.EXPECTED;
    if (body.error_code !== undefined || body.content !== expected.content || body.language !== expected.language) {
      const code = RECOGNITION_ERRORS.has(body.error_code) ? body.error_code : "invalid_output";
      await finish(client, visit, row, job, code);
      return { failure: true };
    }
    const { rows: [transcript] } = await client.query(
      `INSERT INTO transcripts (consultation_id,recording_id,source,language)
       VALUES ($1,$2,'speech_to_text',$3) RETURNING id`, [visit.id,row.id,body.language]);
    const hash = sha256(body.content);
    const { rows: [version] } = await client.query(
      `INSERT INTO transcript_versions (transcript_id,version_number,content,content_format,
         generated_by_execution_id,content_hash) VALUES ($1,1,$2,'plain_text',$3,$4) RETURNING id`,
      [transcript.id,body.content,job.id,hash]);
    await client.query(
      `UPDATE agent_executions SET status='succeeded', output_hash=$2, completed_at=clock_timestamp(),
         metadata=metadata-'claim_hash' WHERE id=$1`, [job.id,hash]);
    await client.query("UPDATE consultation_recordings SET status='deleted', deleted_at=clock_timestamp() WHERE id=$1", [row.id]);
    await event(client, visit, row, "transcribed", null, job.id);
    return { discard: row.id, execution: { id: job.id, status: "succeeded", agentCode: "speech_to_text" },
      transcriptId: transcript.id, versionId: version.id };
  });
  if (result.discard) audio.discard(result.discard);
  if (result.conflict) throw conflict();
  if (result.failure) throw httpError(422, "transcription_failed", "Transcription failed. Use manual entry or retry.");
  const { discard, ...response } = result;
  return response;
}

async function transcribe(ctx) {
  const work = await claim(ctx);
  if (!work) throw httpError(409, "attempt_limit", "Retry limit reached. Use manual entry.");
  let output;
  try {
    // The committed receipt never crosses the doctor-facing HTTP boundary.
    const source = audio.forRecognition(work.row);
    output = work.remote
      ? await colab.client().recognize(source?.bytes, source?.signal)
      : await audio.recognize(source?.bytes);
  } catch (error) {
    let code = "recognizer_failed";
    if (work.remote) {
      if (error.name === "TimeoutError") code = "provider_timeout";
      else if (error instanceof SyntaxError) code = "invalid_output";
      else code = "provider_unavailable";
    }
    output = { error_code: code };
  }
  return complete({ body: { ...work.receipt, ...output } }, work.remote);
}

module.exports = { assertOwner, beforeUpload, upload, uploadApprovedFixture, claim, complete, transcribe, cancelForConsent,
  expired, stale, key, MAX_ATTEMPTS };
