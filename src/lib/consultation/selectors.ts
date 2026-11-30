/**
 * Shared, typed selectors over the consultation snapshots the provider has
 * loaded.
 *
 * These are read-only views. They deliberately do not create a second clinical
 * state machine: every follow-up and report row reads the same server-derived
 * `ConsultationState` objects the consultation workspace renders.
 */

import type { ConsultationState, Report, ReportKey } from "./model";

export type ConsultationEntry = {
  appointmentId: string;
  patientId: string;
  state: ConsultationState;
};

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
    case "scheduled":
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
    const followUpId = entry.state.followUp.id;
    if (!status || !followUpId) continue;
    const followUp = entry.state.followUp;
    result.push({
      id: followUpId,
      appointmentId: entry.appointmentId,
      patientId: entry.patientId,
      reason: followUp.recommendation || "Follow-up recommendation",
      intervalWeeks: followUp.weeks,
      recommendedDate: followUp.dueOn,
      appointment: null,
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
  status: Report["status"];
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
        id: report.id,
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
export function reportReviewStep(_report: PatientConsultationReport): "reports" {
  return "reports";
}
