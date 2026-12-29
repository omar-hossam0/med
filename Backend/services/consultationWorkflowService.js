/**
 * Consultation workflow snapshot — GET /api/doctor/consultations/:id/workflow.
 *
 * The Consultation Workspace renders six steps that read from five different
 * domains (consent, recording metadata, transcripts, reports, proposals and
 * follow-ups). Fetching them separately would let the stepper disagree with
 * itself and would multiply round trips, so this endpoint returns one
 * consistent snapshot plus the approval gates derived from it.
 *
 * The snapshot is read-only. Every mutation still goes through its own
 * endpoint and its own transaction; nothing here bypasses a gate.
 */
const pool = require("../config/db");
const speech = require("./transcriptionService");
const audio = require("./syntheticAudio");
const colab = require("./colabDemo");
const reportDispatch = require("./reportDispatch");
const auditService = require("./auditService");
const accessService = require("./accessService");
const { assertUuid, iso, dateOnly } = require("../utils/dbHelpers");
const { REPORT_1, reportPresentation } = require("../utils/reportContent");
const {
  serializeProposal,
  serializeFollowUp,
  serializeAppointmentProposal,
} = require("../utils/clinicalSerializers");

const REPORT_TYPES = [
  "report_1_patient_summary",
  "report_2_structured_profile",
  "report_3_medical_report",
];

function consultationView(row) {
  return {
    id: row.id,
    appointmentId: row.appointment_id,
    patientUserId: row.patient_user_id,
    doctorUserId: row.doctor_user_id,
    status: row.status,
    startedAt: iso(row.started_at),
    endedAt: iso(row.ended_at),
    createdAt: iso(row.created_at),
    patientName: row.patient_name || null,
    specialty: row.specialty || null,
    appointmentReason: row.appointment_reason || null,
    scheduledStartAt: iso(row.scheduled_start_at),
  };
}

function consentView(row) {
  return {
    id: row.id,
    consentType: row.consent_type,
    status: row.status,
    method: row.method,
    grantedAt: iso(row.granted_at),
    revokedAt: iso(row.revoked_at),
    revocationReason: row.revocation_reason || null,
    createdAt: iso(row.created_at),
  };
}

function recordingView(row) {
  const managed = row.storage_provider === audio.PROVIDER;
  const stale = speech.stale({ status: row.job_status, started_at: row.job_started_at });
  let transferStatus = "metadata_only";
  if (managed) {
    if (row.status === "deleted") transferStatus = "deleted";
    else if (speech.expired(row)) transferStatus = "expired";
    else if (row.status === "failed" && !row.checksum_sha256) transferStatus = "failed";
    else if (audio.get(row)) transferStatus = "uploaded";
    else transferStatus = row.status === "pending_upload" ? "pending_upload" : "upload_required";
  }
  return {
    transferStatus,
    transferErrorCode: transferStatus === "failed" ? "fixture_required" :
      transferStatus === "upload_required" ? "audio_lost" : transferStatus === "expired" ? "recording_expired" : null,
    transcription: {
      status: stale ? "interrupted" : row.job_status || "idle",
      attempt: row.attempt_number || 0,
      errorCode: stale ? "lease_expired" : row.job_error || null,
      retryable: audio.enabled() && transferStatus === "uploaded" &&
        (stale || row.job_status === "failed") && row.attempt_number < speech.MAX_ATTEMPTS,
    },
    id: row.id,
    status: row.status,
    storageProvider: row.storage_provider,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes === null ? null : Number(row.size_bytes),
    durationSeconds: row.duration_seconds === null ? null : Number(row.duration_seconds),
    recordedStartedAt: iso(row.recorded_started_at),
    recordedEndedAt: iso(row.recorded_ended_at),
    createdAt: iso(row.created_at),
    retentionExpiresAt: iso(row.retention_expires_at),
  };
}

function transcriptVersionView(row) {
  return {
    id: row.id,
    versionNumber: row.version_number,
    contentFormat: row.content_format,
    isDoctorEdited: Boolean(row.is_doctor_edited),
    content: row.content,
    reviewDecision: row.review_decision || null,
    reviewedByUserId: row.reviewed_by_user_id || null,
    reviewedAt: iso(row.reviewed_at),
    reviewNote: row.review_note || null,
    createdAt: iso(row.created_at),
  };
}

function reportVersionView(row) {
  const presentation = reportPresentation(row);
  return {
    id: row.id,
    versionNumber: row.version_number,
    contentSchemaVersion: row.content_schema_version,
    sourceTranscriptVersionId: row.source_transcript_version_id || null,
    ...presentation,
    content: row.report_type === REPORT_1 ? { sections: presentation.sections } : row.content,
    reviewDecision: row.review_decision || null,
    reviewedAt: iso(row.reviewed_at),
    reviewNote: row.review_note || null,
    createdAt: iso(row.created_at),
  };
}

function reportView(row) {
  return {
    id: row.id,
    reportType: row.report_type,
    status: row.status,
    publicationState: row.publication_state,
    publishedVersionId: row.published_version_id || null,
    publishedAt: iso(row.published_at),
    createdAt: iso(row.created_at),
    versions: [],
  };
}

/**
 * The transcript the workspace should show. A consultation normally has one,
 * but a manual transcript can be created after a failed transcription, so an
 * approved transcript wins over a newer empty one.
 */
async function loadTranscript(client, consultationId) {
  const { rows } = await client.query(
    `SELECT t.*
       FROM transcripts t
      WHERE t.consultation_id = $1
      ORDER BY EXISTS (
                 SELECT 1 FROM transcript_versions tv
                  WHERE tv.transcript_id = t.id AND tv.review_decision = 'approved'
               ) DESC,
               t.created_at DESC
      LIMIT 1`,
    [consultationId]
  );
  if (rows.length === 0) return null;

  const transcript = rows[0];
  const versions = await client.query(
    `SELECT id, version_number, content_format, is_doctor_edited, content,
            review_decision, reviewed_by_user_id, reviewed_at, review_note, created_at,
            FIRST_VALUE(id) OVER (
              ORDER BY (review_decision = 'approved') DESC NULLS LAST, reviewed_at DESC NULLS LAST, id DESC
            ) AS current_approved_id
       FROM transcript_versions
      WHERE transcript_id = $1
      ORDER BY version_number`,
    [transcript.id]
  );

  const serialized = versions.rows.map(transcriptVersionView);
  const approved = serialized.find((version) =>
    version.id === versions.rows[0]?.current_approved_id && version.reviewDecision === "approved");

  return {
    id: transcript.id,
    consultationId: transcript.consultation_id,
    recordingId: transcript.recording_id || null,
    source: transcript.source,
    language: transcript.language,
    status: transcript.status,
    createdAt: iso(transcript.created_at),
    latestVersionId: serialized.length > 0 ? serialized[serialized.length - 1].id : null,
    approvedVersionId: approved ? approved.id : null,
    versions: serialized,
  };
}

async function loadReports(client, consultation) {
  const { rows } = await client.query(
    `SELECT * FROM medical_reports
      WHERE consultation_id = $1 AND patient_user_id = $2 AND doctor_user_id = $3
      ORDER BY report_type`,
    [consultation.id, consultation.patient_user_id, consultation.doctor_user_id]
  );
  if (rows.length === 0) return [];

  const versions = await client.query(
    `SELECT rv.*, mr.report_type
       FROM report_versions rv JOIN medical_reports mr ON mr.id = rv.report_id
      WHERE rv.report_id = ANY($1::uuid[])
      ORDER BY rv.version_number`,
    [rows.map((row) => row.id)]
  );

  const byReport = new Map();
  for (const row of versions.rows) {
    const list = byReport.get(row.report_id) || [];
    list.push(reportVersionView(row));
    byReport.set(row.report_id, list);
  }

  return rows
    .map((row) => ({ ...reportView(row), versions: byReport.get(row.id) || [] }))
    .sort((a, b) => REPORT_TYPES.indexOf(a.reportType) - REPORT_TYPES.indexOf(b.reportType));
}

async function loadProposals(client, consultation) {
  const { rows } = await client.query(
    `SELECT p.*
       FROM record_update_proposals p
       JOIN report_versions rv ON rv.id = p.source_report_version_id
       JOIN medical_reports mr ON mr.id = rv.report_id
      WHERE mr.consultation_id = $1
        AND mr.patient_user_id = $2 AND p.patient_user_id = $2 AND mr.doctor_user_id = $3
      ORDER BY (p.status IN ('proposed','approved')) DESC, rv.version_number DESC,
               p.created_at, p.id`,
    [consultation.id, consultation.patient_user_id, consultation.doctor_user_id]
  );
  return rows.map(serializeProposal);
}

async function loadFollowUps(client, consultation) {
  const { rows } = await client.query(
    `SELECT * FROM follow_ups WHERE consultation_id = $1 AND patient_user_id = $2 ORDER BY created_at`,
    [consultation.id, consultation.patient_user_id]
  );
  if (rows.length === 0) return [];

  const proposals = await client.query(
    `SELECT * FROM appointment_proposals
      WHERE follow_up_id = ANY($1::uuid[]) AND patient_user_id = $2
      ORDER BY proposed_start_at`,
    [rows.map((row) => row.id), consultation.patient_user_id]
  );
  const byFollowUp = new Map();
  for (const row of proposals.rows) {
    const list = byFollowUp.get(row.follow_up_id) || [];
    list.push(serializeAppointmentProposal(row));
    byFollowUp.set(row.follow_up_id, list);
  }

  return rows.map((row) => ({
    ...serializeFollowUp(row),
    dueOn: dateOnly(row.due_on),
    appointmentProposals: byFollowUp.get(row.id) || [],
  }));
}

function deriveGates({ consents, recordings, transcript, reports, proposals, followUps, owner, visitStatus, canGenerateReports }) {
  const granted = type => consents.some(consent => consent.consentType === type && consent.status === "granted" &&
    consent.grantedAt && Date.parse(consent.grantedAt) <= Date.now() && !consent.revokedAt);
  const audioConsent = granted("audio_recording") && visitStatus !== "cancelled";
  const canTransfer = audio.enabled() && owner && audioConsent && ["in_progress", "completed"].includes(visitStatus);
  const latestVersion = transcript?.versions?.[transcript.versions.length - 1] || null;
  const report1 = reports.find((report) => report.reportType === REPORT_1);
  const approvedSummary = report1?.versions.findLast(version => version.reviewDecision === "approved");

  return {
    canRecordAudio: audioConsent,
    canCaptureLiveAudio: false,
    syntheticTransferEnabled: canTransfer,
    canTranscribe: canTransfer && granted("transcription") && !transcript && recordings.some(r =>
      r.transferStatus === "uploaded" && (r.transcription.status === "idle" || r.transcription.retryable)),
    // Manual authoring is independent of consent to capture or process audio.
    canAuthorTranscript: true,
    canReviewTranscript: Boolean(latestVersion && !latestVersion.reviewDecision),
    canGenerateReports,
    canReviewReports: reports.some((report) =>
      report.versions.some((version) => !version.reviewDecision)
    ),
    canPublishReport1: Boolean(
      report1 &&
        report1.publicationState !== "published" &&
        approvedSummary?.contentState === "available"
    ),
    canReviewProposals: proposals.some((proposal) => proposal.status === "proposed"),
    canApplyProposals: proposals.some((proposal) => proposal.status === "approved"),
    canAcceptFollowUp: followUps.some((followUp) => followUp.status === "recommended"),
    canDeclineFollowUp: followUps.some((followUp) => followUp.status === "recommended"),
  };
}

async function getWorkflow(ctx) {
  const consultationId = assertUuid(ctx.params.id, "Consultation");
  const consultation = await accessService.assertConsultationAccess(pool, ctx, consultationId);
  // An assigned historical encounter can outlive access to the broader chart.
  const chartAccess = await accessService.hasCareAccess(pool, ctx.actorId, consultation.patient_user_id);

  const [profile, allergies, consents, recordings, transcript, reports, proposals, followUps, reportGeneration] =
    await Promise.all([
      chartAccess ? pool.query(
        `SELECT date_of_birth, phone, gender FROM patient_profiles WHERE user_id = $1`,
        [consultation.patient_user_id]
      ) : { rows: [] },
      chartAccess ? pool.query(
        `SELECT id, allergen, severity, status
           FROM patient_allergies
          WHERE patient_user_id = $1 AND status = 'active' AND superseded_by_id IS NULL
          ORDER BY recorded_at DESC`,
        [consultation.patient_user_id]
      ) : { rows: [] },
      pool.query(
        `SELECT * FROM consultation_consents WHERE consultation_id = $1 ORDER BY created_at`,
        [consultationId]
      ),
      pool.query(
        `SELECT r.*, job.status AS job_status, job.error_code AS job_error, job.attempt_number,
                job.started_at AS job_started_at
           FROM consultation_recordings r
           LEFT JOIN LATERAL (
             SELECT status, error_code, attempt_number, started_at FROM agent_executions
              WHERE agent_code = 'speech_to_text' AND engine IN ('synthetic_fixture','colab_fixture')
                AND consultation_id = r.consultation_id AND idempotency_key = 'synthetic-stt-v1:' || r.id::text
              ORDER BY attempt_number DESC LIMIT 1
           ) job ON true WHERE r.consultation_id = $1 ORDER BY r.created_at`,
        [consultationId]
      ),
      loadTranscript(pool, consultationId),
      loadReports(pool, consultation),
      chartAccess ? loadProposals(pool, consultation) : [],
      chartAccess ? loadFollowUps(pool, consultation) : [],
      reportDispatch.snapshot(pool, consultation),
    ]);

  const consentViews = consents.rows.map(consentView);
  const recordingViews = recordings.rows.map(recordingView);
  const approvedSource = transcript?.versions.find(version => version.id === transcript.approvedVersionId);
  const aiConsent = consents.rows.some(row => row.consent_type === "ai_assisted_documentation" &&
    row.status === "granted" && row.granted_at && Date.parse(row.granted_at) <= Date.now() && !row.revoked_at);
  const activeGeneration = reportGeneration.sourceVersionId === approvedSource?.id &&
    ["queued", "running"].includes(reportGeneration.status);
  const eligibleReviewer = consultation.status !== "cancelled" && aiConsent &&
    approvedSource?.reviewedByUserId === ctx.actorId && ctx.user.permissions.includes("transcripts.approve");
  const demoEligible = eligibleReviewer && colab.configured()
    ? await reportDispatch.canSendDemoSource(pool, approvedSource.id) : null;
  const canGenerateReports = Boolean(!reportGeneration.disabled && eligibleReviewer && demoEligible !== false && !activeGeneration);

  // One snapshot of a chart is a clinical read and is audited once, not once
  // per section.
  await auditService.recordClinicalAccess(pool, {
    actorUserId: ctx.actorId,
    patientUserId: consultation.patient_user_id,
    entityType: "consultation_workflow",
    entityId: consultationId,
    metadata: {
      sections: ["consent", "recording", "transcript", "reports", "proposals", "follow_ups"],
    },
    context: ctx.context,
  });

  return {
    consultation: {
      ...consultationView(consultation),
      patientProfile: profile.rows[0]
        ? {
            dateOfBirth: dateOnly(profile.rows[0].date_of_birth),
            phone: profile.rows[0].phone || null,
            gender: profile.rows[0].gender || null,
          }
        : { dateOfBirth: null, phone: null, gender: null },
      activeAllergies: allergies.rows,
      consents: consentViews,
      recordings: recordingViews,
    },
    transcript,
    reports,
    proposals,
    followUps,
    reportGeneration: {
      ...reportGeneration,
      approvedSourceVersionId: approvedSource?.id ?? null,
      eligibilityErrorCode: demoEligible === false ? "demo_source_ineligible" : null,
    },
    demoInput: colab.configured() ? { manualTranscript: colab.MANUAL_DEMO_TEXT, speechCorrection: transcript?.recordingId && transcript.versions[0]?.content === audio.EXPECTED.content ? colab.DEMO_TEXTS[1] : null, format: "audio/wav", maxBytes: audio.MAX_BYTES, expiresMinutes: 15 } : null,
    gates: deriveGates({
      owner: consultation.doctor_user_id === ctx.actorId,
      visitStatus: consultation.status,
      consents: consentViews,
      recordings: recordingViews,
      transcript,
      reports,
      proposals,
      followUps,
      canGenerateReports,
    }),
  };
}

module.exports = { REPORT_TYPES, getWorkflow };
