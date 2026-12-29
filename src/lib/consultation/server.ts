/**
 * Server snapshot → Consultation Workspace view model.
 *
 * One place converts `GET /api/doctor/consultations/:id/workflow` into the
 * shape the existing step components render, and one place derives the step
 * gates. Keeping both here means the stepper cannot disagree with the API: the
 * snapshot is the only source of clinical state.
 */

import type {
  ApiConsultationWorkflow,
  ApiProposal,
  ApiReport,
  ApiReportType,
} from "@/lib/api/doctor";
import { summarySections } from "../reportContent";
import {
  STEPS,
  type AppointmentSlot,
  type ConsultationState,
  type ProposalCategory,
  type RecordProposal,
  type Report,
  type ReportKey,
  type StepKey,
} from "./model";

const REPORT_KEYS: Record<ApiReportType, ReportKey> = {
  report_1_patient_summary: "report1",
  report_2_structured_profile: "report2",
  report_3_medical_report: "report3",
};

/**
 * User-facing report names. The backend identifiers
 * (`report_1_patient_summary`, …) are unchanged — only the presentation label.
 */
export const REPORT_TITLES: Record<ReportKey, { title: string; subtitle: string }> = {
  report1: { title: "Patient Visit Summary", subtitle: "Patient-facing summary" },
  report2: { title: "Structured Clinical Profile", subtitle: "Source for record updates" },
  report3: { title: "Medical Report", subtitle: "Doctor-facing clinical report" },
};

const PROPOSAL_TITLES: Record<string, string> = {
  medical_condition: "Update Current Conditions",
  patient_medication: "Update Medications",
  patient_allergy: "Update Allergies",
  medical_history_entry: "Update Medical History",
  test_order: "Add Test Orders",
  test_result: "Update Test Results",
};

const PROPOSAL_CATEGORIES: Record<string, ProposalCategory> = {
  medical_condition: "condition",
  patient_medication: "medication",
  patient_allergy: "allergy",
  medical_history_entry: "history",
  test_order: "test",
  test_result: "test",
};

function humanize(key: string): string {
  return key.replace(/_/g, " ").replace(/^./, (char) => char.toUpperCase());
}

function describeChanges(changes: Record<string, unknown>): string {
  return Object.entries(changes)
    .filter(([, value]) => value !== null && value !== undefined && value !== "")
    .map(([key, value]) => `${humanize(key)}: ${String(value)}`)
    .join(" · ");
}

function reportBody(report: ApiReport): string {
  const latest = report.versions[report.versions.length - 1];
  if (!latest) return "";
  if (report.reportType === "report_1_patient_summary") {
    return summarySections(latest).map(({ heading, body }) => `${heading}\n${body}`).join("\n\n");
  }
  if (latest.renderedText) return latest.renderedText;

  const content = latest.content as { sections?: { title?: string; content?: string }[]; note?: string } | null;
  if (content && Array.isArray(content.sections) && content.sections.length > 0) {
    return content.sections
      .map((section) => [section.title, section.content].filter(Boolean).join("\n"))
      .join("\n\n");
  }
  return content?.note ?? "";
}

function toReport(report: ApiReport): Report {
  const key = REPORT_KEYS[report.reportType];
  const latest = report.versions[report.versions.length - 1];
  const approved = [...report.versions].reverse().find((version) => version.reviewDecision === "approved");

  const status: Report["status"] =
    report.publicationState === "published" && latest?.id === report.publishedVersionId
      ? "published"
      : latest?.reviewDecision === "approved"
        ? "approved"
        : latest?.reviewDecision === "rejected"
          ? "rejected"
          : "draft";

  return {
    id: report.id,
    key,
    title: REPORT_TITLES[key].title,
    subtitle: REPORT_TITLES[key].subtitle,
    body: reportBody(report),
    status,
    version: latest?.versionNumber ?? 0,
    edited: false,
    publicationState: report.publicationState,
    latestVersionId: latest?.id ?? null,
    latestReviewDecision: latest?.reviewDecision ?? null,
    approvedVersionId: approved?.id ?? null,
    versions: report.versions,
    publishedVersionId: report.publishedVersionId ?? null,
  };
}

function toProposal(proposal: ApiProposal, sourceLabel: string): RecordProposal {
  const changes = proposal.proposedChanges ?? {};
  const history = proposal.targetEntityType === "medical_history_entry";
  const conflictText = proposal.conflictDetected
    ? describeChanges((proposal.conflictDetails ?? {}) as Record<string, unknown>) || "A conflict was detected."
    : undefined;

  return {
    id: proposal.id,
    category: PROPOSAL_CATEGORIES[proposal.targetEntityType] ?? "history",
    action: proposal.proposalType === "create" ? "new" : "update",
    title: history && typeof changes.title === "string"
      ? changes.title
      : PROPOSAL_TITLES[proposal.targetEntityType] ?? "Update Record",
    detail: history && typeof changes.description === "string"
      ? changes.description
      : proposal.rationale || describeChanges(changes),
    proposed: describeChanges(changes) || undefined,
    source: sourceLabel,
    conflict: conflictText,
    status: proposal.status,
    selected: false,
    applied: proposal.status === "applied",
  };
}

function parseReportSource(workflow: ApiConsultationWorkflow): Map<string, string> {
  const labels = new Map<string, string>();
  for (const report of workflow.reports) {
    for (const version of report.versions) {
      const key = REPORT_KEYS[report.reportType];
      labels.set(version.id, `${REPORT_TITLES[key].title} · v${version.versionNumber}`);
    }
  }
  return labels;
}

/** Server snapshot → the state the six step components render. */
export function toConsultationState(workflow: ApiConsultationWorkflow): ConsultationState {
  const { consultation } = workflow;
  const consentRows = consultation.consents.map((consent) => ({
    id: consent.id,
    consentType: consent.consentType,
    status: consent.status,
    grantedAt: consent.grantedAt,
  }));

  const granted = (type: string) =>
    consultation.consents.some((consent) => consent.consentType === type && consent.status === "granted");
  const audioConsent = consultation.consents.find((consent) => consent.consentType === "audio_recording");

  const latestRecording = consultation.recordings[consultation.recordings.length - 1] ?? null;
  const latestVersion = workflow.transcript?.versions[workflow.transcript.versions.length - 1] ?? null;

  const reports: Partial<Record<ReportKey, Report>> = {};
  for (const report of workflow.reports) {
    const view = toReport(report);
    if (view.key !== "report3") reports[view.key] = view;
  }

  const reportSources = parseReportSource(workflow);
  const proposals = workflow.proposals.map((proposal) =>
    toProposal(proposal, reportSources.get(proposal.sourceReportVersionId) ?? "Report"),
  );

  const proposalStatus: ConsultationState["recordUpdates"]["status"] =
    proposals.length === 0
      ? "empty"
      : proposals.some(({ status }) => status === "proposed" || status === "approved")
        ? "pending"
        : proposals.some((proposal) => proposal.applied)
          ? "applied"
          : "deferred";

  const followUp = workflow.followUps[0] ?? null;
  const followUpStatus: ConsultationState["followUp"]["status"] = !followUp
    ? "none"
    : followUp.status === "recommended"
      ? "recommended"
      : followUp.status === "accepted" || followUp.status === "scheduling"
        ? "accepted"
        : followUp.status === "scheduled"
          ? "scheduled"
          : "declined";

  const slots: AppointmentSlot[] = (followUp?.appointmentProposals ?? []).map((proposal) => ({
    id: proposal.id,
    startsAt: proposal.startsAt,
    endsAt: proposal.endsAt,
    status: proposal.status,
  }));

  return {
    consultationId: consultation.id,
    appointmentId: consultation.appointmentId ?? "",
    patientId: consultation.patientUserId,
    patientName: consultation.patientName ?? "Patient",
    patient: {
      dateOfBirth: consultation.patientProfile?.dateOfBirth ?? null,
      gender: consultation.patientProfile?.gender ?? null,
      allergies: (consultation.activeAllergies ?? []).map((allergy) => allergy.allergen),
    },
    reason: consultation.appointmentReason ?? "Consultation",
    startedAt: consultation.startedAt,
    status: consultation.status,
    consent: {
      audio: granted("audio_recording"),
      transcription: granted("transcription"),
      ai: granted("ai_assisted_documentation"),
      declined: audioConsent?.status === "declined",
      recordedAt: ["audio_recording", "transcription", "ai_assisted_documentation"].every(type => consentRows.some(row => row.consentType === type))
        ? consultation.consents[0]?.grantedAt ?? consultation.consents[0]?.createdAt ?? null : null,
      rows: consentRows,
    },
    recording: {
      status: latestRecording ? "registered" : "idle",
      seconds: latestRecording?.durationSeconds ?? 0,
      id: latestRecording?.id ?? null,
      mimeType: latestRecording?.mimeType ?? null,
      createdAt: latestRecording?.createdAt ?? null,
      transferStatus: latestRecording?.transferStatus ?? null,
      transcriptionStatus: latestRecording?.transcription?.status ?? null,
      transferErrorCode: latestRecording?.transferErrorCode ?? null,
      transcriptionErrorCode: latestRecording?.transcription?.errorCode ?? null,
      retentionExpiresAt: latestRecording?.retentionExpiresAt ?? null,
      storageProvider: latestRecording?.storageProvider ?? null,
    },
    transcript: {
      id: workflow.transcript?.id ?? null,
      status: workflow.transcript?.status === "approved" ? "approved" : "draft",
      version: latestVersion?.versionNumber ?? 0,
      text: latestVersion?.content ?? "",
      latestVersionId: workflow.transcript?.latestVersionId ?? null,
      approvedVersionId: workflow.transcript?.approvedVersionId ?? null,
      versions: (workflow.transcript?.versions ?? []).map((version) => ({
        id: version.id,
        versionNumber: version.versionNumber,
        decision: version.reviewDecision,
        isDoctorEdited: version.isDoctorEdited,
        createdAt: version.createdAt,
        text: version.content,
      })),
    },
    gates: {
      canTranscribe: Boolean(workflow.gates?.canTranscribe),
      syntheticTransferEnabled: Boolean(workflow.gates?.syntheticTransferEnabled),
      canCaptureLiveAudio: Boolean(workflow.gates?.canCaptureLiveAudio),
      canGenerateReports: Boolean(workflow.gates?.canGenerateReports),
    },
    reports,
    reportGeneration: workflow.reportGeneration,
    demoInput: workflow.demoInput,
    recordUpdates: { proposals, status: proposalStatus },
    followUp: {
      id: followUp?.id ?? null,
      status: followUpStatus,
      recommendation: followUp?.recommendation ?? "",
      weeks: followUp?.recommendedIntervalDays
        ? Math.max(1, Math.round(followUp.recommendedIntervalDays / 7))
        : 0,
      dueOn: followUp?.dueOn ?? null,
      slots,
    },
    completed: consultation.status === "completed",
  };
}

/* ------------------------------------------------------------------ */
/* Gates                                                               */
/* ------------------------------------------------------------------ */

export function hasApprovedReport(state: ConsultationState, key: ReportKey): boolean {
  const report = state.reports[key];
  return Boolean(report && report.approvedVersionId);
}

/** Steps the doctor may open, in order. Mirrors the server's prerequisites. */
export function unlockedSteps(state: ConsultationState): StepKey[] {
  const unlocked: StepKey[] = ["consent"];
  if (state.consent.recordedAt) {
    unlocked.push("recording", "transcript");
  }
  if (state.transcript.approvedVersionId) {
    unlocked.push("reports");
  }
  if (hasApprovedReport(state, "report2") || state.recordUpdates.proposals.length > 0) {
    unlocked.push("record-updates");
  }
  if (hasApprovedReport(state, "report2") || state.followUp.id) {
    unlocked.push("follow-up");
  }
  return unlocked;
}

function isStepDone(state: ConsultationState, step: StepKey): boolean {
  switch (step) {
    case "consent":
      return Boolean(state.consent.recordedAt);
    case "recording":
      return state.recording.status === "registered" || state.consent.declined;
    case "transcript":
      return state.transcript.status === "approved";
    case "reports": {
      return Boolean(state.reports.report1?.approvedVersionId && state.reports.report2?.approvedVersionId);
    }
    case "record-updates":
      return state.recordUpdates.status !== "pending";
    case "follow-up":
      return state.followUp.status !== "none" && state.followUp.status !== "recommended";
    default:
      return false;
  }
}

export function stepState(
  state: ConsultationState,
  step: StepKey,
): "done" | "current" | "available" | "locked" {
  const unlocked = unlockedSteps(state);
  if (!unlocked.includes(step)) return "locked";
  if (isStepDone(state, step)) return "done";

  const next = STEPS.find((item) => unlocked.includes(item.key) && !isStepDone(state, item.key));
  return next?.key === step ? "current" : "available";
}

export function resumeStep(state: ConsultationState): StepKey {
  const next = STEPS.find((item) => {
    const status = stepState(state, item.key);
    return status === "current" || status === "available";
  });
  return next?.key ?? "follow-up";
}

/** True when every clinical gate the doctor controls is satisfied. */
export function isFullyComplete(state: ConsultationState): boolean {
  return (
    Boolean(state.transcript.approvedVersionId) &&
    state.recordUpdates.status !== "pending" &&
    state.followUp.status !== "none" &&
    state.followUp.status !== "recommended"
  );
}
