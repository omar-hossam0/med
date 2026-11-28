/**
 * Shared, typed selectors over the existing in-browser consultation state.
 *
 * These are read-only views. They deliberately do not create a second clinical
 * state machine: every queue, count and patient-history view reads the same
 * ConsultationState objects held by ConsultationWorkflowProvider.
 */

import {
  STEPS,
  resumeStep,
  type ConsultationState,
  type ReportKey,
  type StepKey,
} from "./model";

export type ConsultationEntry = {
  appointmentId: string;
  patientId: string;
  state: ConsultationState;
};

export type ReviewTaskCode =
  | "transcript"
  | "reports"
  | "report1-publication"
  | "record-updates"
  | "follow-up"
  | "processing";

export type ReviewTask = {
  code: ReviewTaskCode;
  label: string;
  status: string;
  step: StepKey;
};

const TASK_PRIORITY: ReviewTaskCode[] = [
  "transcript",
  "processing",
  "reports",
  "report1-publication",
  "record-updates",
  "follow-up",
];

/** Outstanding clinical work for one consultation, in approval order. */
export function getReviewTasks(state: ConsultationState): ReviewTask[] {
  const tasks: ReviewTask[] = [];

  if (state.recording.status === "failed" || state.generation.status === "failed") {
    tasks.push({
      code: "processing",
      label: "Clinical processing needs attention",
      status: "Needs attention",
      step: state.generation.status === "failed" ? "reports" : "recording",
    });
  }

  if (
    state.recording.status === "stopped" &&
    state.transcript.status !== "approved"
  ) {
    tasks.push({
      code: "transcript",
      label: "Transcript awaiting review",
      status: state.transcript.status === "draft" ? "Awaiting Review" : "Draft",
      step: "transcript",
    });
  }

  const reportOrder: ReportKey[] = ["report1", "report2", "report3"];
  const reportLabels: Record<ReportKey, string> = {
    report1: "Report 1 awaiting review",
    report2: "Report 2 awaiting review",
    report3: "Report 3 awaiting review",
  };
  for (const key of reportOrder) {
    const report = state.reports[key];
    if (!report) continue;
    if (report.status === "draft" || report.status === "rejected") {
      tasks.push({
        code: "reports",
        label: reportLabels[key],
        status: report.status === "rejected" ? "Correction required" : "Pending",
        step: "reports",
      });
    }
  }

  if (state.reports.report1?.status === "approved") {
    tasks.push({
      code: "report1-publication",
      label: "Report 1 awaiting publication",
      status: "Awaiting Publication",
      step: "reports",
    });
  }

  if (
    state.reports.report2?.status === "approved" &&
    state.recordUpdates.status === "pending"
  ) {
    tasks.push({
      code: "record-updates",
      label: "Record updates awaiting review",
      status: "Awaiting Approval",
      step: "record-updates",
    });
  }

  if (
    state.recordUpdates.status === "applied" ||
    state.recordUpdates.status === "deferred"
  ) {
    if (state.followUp.status === "recommended" || state.followUp.status === "accepted") {
      tasks.push({
        code: "follow-up",
        label: "Follow-up recommendation awaiting review",
        status: "Awaiting Review",
        step: "follow-up",
      });
    }
  }

  return tasks.sort(
    (a, b) => TASK_PRIORITY.indexOf(a.code) - TASK_PRIORITY.indexOf(b.code),
  );
}

export type PendingConsultation = {
  entry: ConsultationEntry;
  task: ReviewTask;
  /** Stage the doctor should land on when continuing review. */
  resumeStep: StepKey;
};

/** All consultations with outstanding clinical work, earliest prerequisite first. */
export function getPendingConsultations(
  entries: ConsultationEntry[],
): PendingConsultation[] {
  const result: PendingConsultation[] = [];
  for (const entry of entries) {
    const task = getReviewTasks(entry.state)[0];
    if (!task) continue;
    result.push({ entry, task, resumeStep: task.step });
  }
  return result;
}

/** Started consultations that still have active work and are not completed. */
export function getActiveConsultations(entries: ConsultationEntry[]): ConsultationEntry[] {
  return entries.filter(
    (entry) => entry.state.startedAt && !entry.state.completed,
  );
}

/** Sessions explicitly marked complete. */
export function getCompletedConsultations(entries: ConsultationEntry[]): ConsultationEntry[] {
  return entries.filter((entry) => entry.state.completed);
}

export type ConsultationBuckets = {
  today: number;
  inProgress: number;
  pendingReview: number;
  completed: number;
};

export function getConsultationBuckets(
  entries: ConsultationEntry[],
  eligibleTodayCount: number,
): ConsultationBuckets {
  return {
    today: eligibleTodayCount,
    inProgress: getActiveConsultations(entries).length,
    pendingReview: getPendingConsultations(entries).length,
    completed: getCompletedConsultations(entries).length,
  };
}

/* ------------------------------------------------------------------ */
/* Follow-ups                                                          */
/* ------------------------------------------------------------------ */

export type DoctorFollowUpStatus =
  | "Awaiting Review"
  | "Awaiting Patient Selection"
  | "Awaiting Confirmation"
  | "Scheduled"
  | "Declined";

export type DoctorFollowUp = {
  id: string;
  appointmentId: string;
  patientId: string;
  reason: string;
  intervalWeeks: number;
  recommendedDate: string | null;
  appointment: string | null;
  status: DoctorFollowUpStatus;
  source: "Consultation Workspace";
};

function statusForFollowUp(state: ConsultationState): DoctorFollowUpStatus | null {
  switch (state.followUp.status) {
    case "recommended":
    case "accepted":
      return "Awaiting Review";
    case "proposed":
      return state.followUp.sentAt
        ? "Awaiting Confirmation"
        : "Awaiting Patient Selection";
    case "confirmed":
      return "Scheduled";
    case "declined":
      return "Declined";
    default:
      return null;
  }
}

/** Follow-up recommendations are the same records shown in the consultation. */
export function getDoctorFollowUps(entries: ConsultationEntry[]): DoctorFollowUp[] {
  const result: DoctorFollowUp[] = [];
  for (const entry of entries) {
    const status = statusForFollowUp(entry.state);
    if (!status) continue;
    const followUp = entry.state.followUp;
    const selected = followUp.slots.find((slot) => slot.id === followUp.selectedSlotId);
    result.push({
      id: `${entry.appointmentId}-follow-up`,
      appointmentId: entry.appointmentId,
      patientId: entry.patientId,
      reason: followUp.reason,
      intervalWeeks: followUp.weeks,
      recommendedDate: followUp.slots[0]?.date ?? null,
      appointment: selected ? `${selected.date} · ${selected.time}` : null,
      status,
      source: "Consultation Workspace",
    });
  }
  return result;
}

export function getPatientFollowUps(
  entries: ConsultationEntry[],
  patientId: string,
): DoctorFollowUp[] {
  return getDoctorFollowUps(entries).filter((item) => item.patientId === patientId);
}

/* ------------------------------------------------------------------ */
/* Patient-specific consultation reports                               */
/* ------------------------------------------------------------------ */

export type PatientConsultationReport = {
  id: string;
  key: ReportKey;
  appointmentId: string;
  patientId: string;
  title: string;
  subtitle: string;
  status: ConsultationState["reports"][ReportKey]["status"];
  version: number;
  edited: boolean;
  body: string;
};

export function getPatientReports(
  entries: ConsultationEntry[],
  patientId: string,
): PatientConsultationReport[] {
  const result: PatientConsultationReport[] = [];
  for (const entry of entries) {
    if (entry.patientId !== patientId) continue;
    for (const key of ["report1", "report2", "report3"] as ReportKey[]) {
      const report = entry.state.reports[key];
      if (!report) continue;
      result.push({
        id: `${entry.appointmentId}-${key}`,
        key,
        appointmentId: entry.appointmentId,
        patientId: entry.patientId,
        title: report.title,
        subtitle: report.subtitle,
        status: report.status,
        version: report.version,
        edited: report.edited,
        body: report.body,
      });
    }
  }
  return result;
}

/** Report review always happens in the existing Reports step. */
export function reportReviewStep(_report: PatientConsultationReport): StepKey {
  return "reports";
}

/** Re-exported for callers that need the canonical step order. */
export const CONSULTATION_STEPS = STEPS;
export { resumeStep };
