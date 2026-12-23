/**
 * Consultation Workspace — view model.
 *
 * These types describe what the six-step UI renders. They are filled from the
 * server snapshot (`GET /api/doctor/consultations/:id/workflow`) by
 * `toConsultationState` in `server.ts`; no value here is generated in the
 * browser. The previous demo builders (transcripts, reports, proposals, slots)
 * were removed so a missing agent output stays missing instead of being
 * simulated.
 */

export type StepKey =
  | "consent"
  | "recording"
  | "transcript"
  | "reports"
  | "record-updates"
  | "follow-up";

export const STEPS: { key: StepKey; label: string; short: string }[] = [
  { key: "consent", label: "Patient Consent", short: "Consent" },
  { key: "recording", label: "Recording", short: "Recording" },
  { key: "transcript", label: "Transcript", short: "Transcript" },
  { key: "reports", label: "Reports", short: "Reports" },
  { key: "record-updates", label: "Record Updates", short: "Updates" },
  { key: "follow-up", label: "Follow-up", short: "Follow-up" },
];

/**
 * Four user-facing phases. They group the existing six server-gated steps for
 * presentation only — no phase introduces a new backend rule or a dependency
 * between optional operations.
 */
export type PhaseKey = "consultation" | "transcript" | "reports" | "finish";

export const PHASES: {
  key: PhaseKey;
  label: string;
  short: string;
  steps: StepKey[];
  /** Steps shown as sub-navigation for this phase (includes the completion screen). */
  includes?: (StepKey | "completed")[];
}[] = [
  {
    key: "consultation",
    label: "Consultation & Recording",
    short: "Recording",
    steps: ["consent", "recording"],
  },
  {
    key: "transcript",
    label: "Transcript Review",
    short: "Transcript",
    steps: ["transcript"],
  },
  {
    key: "reports",
    label: "Reports & Medical Records",
    short: "Reports",
    steps: ["reports", "record-updates"],
  },
  {
    key: "finish",
    label: "Finish Consultation",
    short: "Finish",
    steps: ["follow-up"],
    includes: ["follow-up", "completed"],
  },
];

export function phaseForStep(step: StepKey | "completed"): PhaseKey {
  if (step === "completed") return "finish";
  const phase = PHASES.find((item) => item.steps.includes(step));
  return phase?.key ?? "consultation";
}

export type RecordingStatus = "idle" | "registered";
export type TranscriptStatus = "draft" | "approved";
export type ReportStatus = "draft" | "approved" | "rejected" | "published";
export type ReportKey = "report1" | "report2" | "report3";
export type FollowUpStatus =
  | "none"
  | "recommended"
  | "accepted"
  | "scheduled"
  | "declined";

export type Report = {
  id: string;
  key: ReportKey;
  title: string;
  subtitle: string;
  body: string;
  status: ReportStatus;
  version: number;
  edited: boolean;
  publicationState: string;
  latestVersionId: string | null;
  latestReviewDecision: "approved" | "rejected" | null;
  approvedVersionId: string | null;
  versions?: import("@/lib/api/doctor").ApiReportVersion[];
  publishedVersionId?: string | null;
};

export type ProposalCategory = "condition" | "medication" | "allergy" | "history" | "test";

export type RecordProposal = {
  id: string;
  category: ProposalCategory;
  action: "new" | "update";
  title: string;
  detail: string;
  proposed?: string;
  source: string;
  conflict?: string;
  status: "proposed" | "approved" | "rejected" | "applied" | "superseded";
  selected: boolean;
  applied: boolean;
};

export type AppointmentSlot = {
  id: string;
  startsAt: string | null;
  endsAt: string | null;
  status: string;
};

export type ConsentState = {
  audio: boolean;
  transcription: boolean;
  ai: boolean;
  /** The patient explicitly declined audio recording. */
  declined: boolean;
  recordedAt: string | null;
  /** Consent rows, used to revoke a granted scope. */
  rows: { id: string; consentType: string; status: string; grantedAt: string | null }[];
};

export type ConsultationState = {
  consultationId: string;
  appointmentId: string;
  patientId: string;
  patientName: string;
  patient: {
    dateOfBirth: string | null;
    gender: string | null;
    allergies: string[];
  };
  reason: string;
  startedAt: string | null;
  status: string;
  consent: ConsentState;
  recording: {
    status: RecordingStatus;
    seconds: number;
    id: string | null;
    mimeType: string | null;
    createdAt: string | null;
    /** Server transfer state of a managed recording, when one exists. */
    transferStatus: string | null;
    transcriptionStatus: string | null;
    transferErrorCode?: string | null;
    transcriptionErrorCode?: string | null;
    retentionExpiresAt?: string | null;
    storageProvider?: string | null;
  };
  transcript: {
    id: string | null;
    status: TranscriptStatus;
    version: number;
    text: string;
    latestVersionId: string | null;
    approvedVersionId: string | null;
    /** Every stored version, newest last — history is never rewritten. */
    versions: {
      id: string;
      versionNumber: number;
      decision: "approved" | "rejected" | null;
      isDoctorEdited: boolean;
      createdAt: string | null;
      text?: string;
    }[];
  };
  /** Server-derived capabilities (from the workflow snapshot gates). */
  gates: {
    canTranscribe: boolean;
    syntheticTransferEnabled: boolean;
    canCaptureLiveAudio: boolean;
    canGenerateReports: boolean;
  };
  reports: Partial<Record<ReportKey, Report>>;
  reportGeneration?: import("@/lib/api/doctor").ApiConsultationWorkflow["reportGeneration"];
  demoInput?: import("@/lib/api/doctor").ApiConsultationWorkflow["demoInput"];
  recordUpdates: {
    proposals: RecordProposal[];
    status: "pending" | "applied" | "deferred" | "empty";
  };
  followUp: {
    id: string | null;
    status: FollowUpStatus;
    recommendation: string;
    weeks: number;
    dueOn: string | null;
    slots: AppointmentSlot[];
  };
  completed: boolean;
};
