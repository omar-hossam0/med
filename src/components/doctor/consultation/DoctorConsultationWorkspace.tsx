"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CalendarClock,
  ChevronRight,
  Loader2,
  Stethoscope,
} from "lucide-react";
import { useDoctorWorkspace } from "@/components/doctor/DoctorWorkspace";
import {
  DoctorCard,
  DoctorStatusBadge,
} from "@/components/doctor/overview/OverviewSections";
import {
  CONSULTATION_TABS,
  consultationReviewUrl,
  consultationUrl,
  resolveTab,
  type ConsultationTab,
} from "@/lib/doctor/navigation";
import { canStartVisit, formatClock } from "@/lib/doctor/appointments";
import {
  consultationReason,
  consultationStartedAt,
  doctorApi,
  messageFor,
  type ApiConsultationWorkflow,
} from "@/lib/api/doctor";
import type {
  DoctorAppointmentStatus,
  PortalAppointment,
} from "@/lib/mock/doctorPortal";
import { useConsultationWorkflow } from "./ConsultationWorkflowProvider";
import { Notice, OutlineButton } from "./ui";

const TAB_LABELS: Record<ConsultationTab, string> = {
  today: "Today's Appointments",
  "in-progress": "In Progress",
  "pending-review": "Pending Review",
  completed: "Completed",
};

const EMPTY_COPY: Record<ConsultationTab, { title: string; detail: string }> = {
  today: {
    title: "No consultations scheduled today",
    detail:
      "Today's clinic appointments appear here once the schedule is published.",
  },
  "in-progress": {
    title: "No active consultations",
    detail: "Start a visit from Today's Appointments to see it here.",
  },
  "pending-review": {
    title: "Nothing is awaiting clinical review",
    detail:
      "Transcripts, reports, record updates and follow-ups needing a decision appear here.",
  },
  completed: {
    title: "No completed consultations",
    detail: "Consultations you have completed appear here.",
  },
};

type PendingTask = { label: string; step: string };

const STEP_LABEL: Record<string, string> = {
  consent: "Patient consent",
  recording: "Consultation recording",
  transcript: "Transcript review",
  reports: "Report review",
  "record-updates": "Medical record updates",
  "follow-up": "Follow-up decision",
};

/** The first outstanding clinical decision for one consultation. */
function pendingTask(workflow: ApiConsultationWorkflow): PendingTask | null {
  if (workflow.transcript && !workflow.transcript.approvedVersionId) {
    return { label: "Transcript awaiting approval", step: "transcript" };
  }
  if (
    workflow.reports.some((report) =>
      report.versions.some((version) => !version.reviewDecision),
    )
  ) {
    return { label: "Report awaiting review", step: "reports" };
  }
  const report1 = workflow.reports.find(
    (report) => report.reportType === "report_1_patient_summary",
  );
  if (
    report1 &&
    report1.publicationState !== "published" &&
    report1.versions.some((v) => v.reviewDecision === "approved")
  ) {
    return { label: "Report 1 awaiting publication", step: "reports" };
  }
  if (workflow.proposals.some((proposal) => proposal.status === "proposed")) {
    return { label: "Record updates awaiting review", step: "record-updates" };
  }
  if (workflow.proposals.some((proposal) => proposal.status === "approved")) {
    return { label: "Approved updates awaiting apply", step: "record-updates" };
  }
  if (
    workflow.followUps.some((followUp) => followUp.status === "recommended")
  ) {
    return { label: "Follow-up awaiting decision", step: "follow-up" };
  }
  return null;
}

export function DoctorConsultationWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tab = resolveTab<ConsultationTab>(
    searchParams.get("tab"),
    CONSULTATION_TABS,
    "today",
  );

  const { appointments, status: workspaceStatus } = useDoctorWorkspace();
  const {
    consultations,
    consultationsStatus,
    consultationsError,
    refreshConsultations,
    workflowFor,
  } = useConsultationWorkflow();
  const [error, setError] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);

  const loading =
    consultationsStatus === "loading" || consultationsStatus === "idle";

  const inProgress = useMemo(
    () => consultations.filter((item) => item.status === "in_progress"),
    [consultations],
  );
  const completed = useMemo(
    () => consultations.filter((item) => item.status === "completed"),
    [consultations],
  );
  // Outstanding clinical decisions can exist on any consultation the doctor
  // owns, including a completed visit with an unpublished summary.
  const pending = useMemo(
    () =>
      consultations
        .map((consultation) => {
          const workflow = workflowFor(consultation.id);
          const task = workflow ? pendingTask(workflow) : null;
          return task ? { consultation, task } : null;
        })
        .filter(
          (
            item,
          ): item is {
            consultation: (typeof consultations)[number];
            task: PendingTask;
          } => item !== null,
        ),
    [consultations, workflowFor],
  );

  const today = appointments.filter(
    (appointment) => appointment.status !== "Cancelled",
  );

  const counts: Record<ConsultationTab, number> = {
    today: today.length,
    "in-progress": inProgress.length,
    "pending-review": pending.length,
    completed: completed.length,
  };

  const startVisit = async (appointment: PortalAppointment) => {
    setStartingId(appointment.id);
    setError(null);
    try {
      await doctorApi.startAppointment(appointment.id);
      const payload = await doctorApi.listConsultations({
        appointmentId: appointment.id,
      });
      const consultation = payload.consultations[0];
      if (consultation) {
        await doctorApi
          .startConsultation(consultation.id)
          .catch(() => undefined);
      }
      await refreshConsultations();
      router.push(`/doctor/consultation/${appointment.id}`);
    } catch (err) {
      setError(messageFor(err, "The visit could not be started."));
    } finally {
      setStartingId(null);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground sm:text-[25px]">
          Consultation Workspace
        </h1>
        <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
          Start a visit, resume active work, or finish outstanding clinical
          review.
        </p>
      </div>

      <DoctorCard className="p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF3F3] pb-3 dark:border-border">
          <div>
            <h2 className="text-[13px] font-bold text-[#0F2D4A] dark:text-foreground">
              Consultation Queues
            </h2>
            <p className="mt-0.5 text-[12px] text-[#8A9AAA] dark:text-foreground-muted">
              Queues are derived from consultations stored on the server.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F3ECFF] px-2.5 py-1 text-[12px] font-semibold text-[#8B5CF6] dark:bg-[#8B5CF6]/20 dark:text-[#DDD6FE]">
            <Stethoscope size={11} aria-hidden />
            Doctor workspace
          </span>
        </div>

        <div
          role="tablist"
          aria-label="Consultation status"
          className="flex flex-wrap gap-1.5 border-b border-[#EDF3F3] py-2.5 dark:border-border"
        >
          {CONSULTATION_TABS.map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => router.replace(consultationUrl(key))}
              className={
                tab === key
                  ? "rounded-full bg-[#E7FBF8] dark:bg-primary/20 dark:bg-primary/15 px-3 py-1.5 text-[12.5px] font-semibold text-[#0A9189] dark:text-primary-dark"
                  : "rounded-full px-3 py-1.5 text-[12.5px] font-medium text-[#5B6B7C] dark:text-foreground-secondary transition hover:bg-[#F5FAFA] dark:hover:bg-surface-hover"
              }
            >
              {TAB_LABELS[key]} ({counts[key]})
            </button>
          ))}
        </div>

        {error || consultationsError ? (
          <div className="pt-3">
            <Notice tone="red" title="The queues could not be loaded">
              {error ?? consultationsError}
            </Notice>
            <div className="mt-2">
              <OutlineButton onClick={() => void refreshConsultations()}>
                Retry
              </OutlineButton>
            </div>
          </div>
        ) : loading || workspaceStatus === "loading" ? (
          <div className="grid place-items-center py-10 text-center">
            <Loader2
              size={18}
              className="animate-spin text-primary"
              aria-hidden
            />
            <p className="mt-2 text-[12.5px] text-foreground-secondary">
              Loading consultations…
            </p>
          </div>
        ) : (
          <div role="tabpanel" className="min-h-[200px]">
            {tab === "today" ? (
              <ul className="divide-y divide-[#F2F7F7] dark:divide-border">
                {today.length === 0 ? (
                  <EmptyQueue {...EMPTY_COPY.today} />
                ) : (
                  today.map((appointment) => {
                    const active = appointment.status === "In Progress";
                    const finished = appointment.status === "Completed";
                    const startable = canStartVisit(appointment);
                    const action = finished
                      ? "View Summary"
                      : active
                        ? "Resume"
                        : startable
                          ? startingId === appointment.id
                            ? "Starting…"
                            : "Start Consultation"
                          : "Awaiting check-in";

                    return (
                      <ConsultationRow
                        key={appointment.id}
                        patientName={appointment.patientName ?? "Patient"}
                        reference={appointment.patientReference}
                        status={appointment.status}
                        detail={appointment.reason}
                        caption={`${formatClock(appointment.time)} · ${appointment.durationMinutes} min · ${
                          appointment.location || "Location not set"
                        }`}
                        actionLabel={action}
                        disabled={!active && !finished && !startable}
                        onAction={() => {
                          if (startable) void startVisit(appointment);
                          else
                            router.push(
                              consultationReviewUrl(
                                appointment.id,
                                finished ? "completed" : "consent",
                              ),
                            );
                        }}
                      />
                    );
                  })
                )}
              </ul>
            ) : null}

            {tab === "in-progress" ? (
              <ul className="divide-y divide-[#F2F7F7] dark:divide-border">
                {inProgress.length === 0 ? (
                  <EmptyQueue {...EMPTY_COPY["in-progress"]} />
                ) : (
                  inProgress.map((consultation) => (
                    <ConsultationRow
                      key={consultation.id}
                      patientName={consultation.patientName ?? "Patient"}
                      status="In Progress"
                      detail={consultationReason(consultation)}
                      caption={
                        consultationStartedAt(consultation)
                          ? new Date(consultationStartedAt(consultation)!).toLocaleString()
                          : "Start time not recorded"
                      }
                      actionLabel="Resume"
                      onAction={() =>
                        consultation.appointmentId &&
                        // No step parameter: the runner resumes at the first
                        // step the server says is open.
                        router.push(`/doctor/consultation/${consultation.appointmentId}`)
                      }
                    />
                  ))
                )}
              </ul>
            ) : null}

            {tab === "pending-review" ? (
              <ul className="divide-y divide-[#F2F7F7] dark:divide-border">
                {pending.length === 0 ? (
                  <EmptyQueue {...EMPTY_COPY["pending-review"]} />
                ) : (
                  pending.map(({ consultation, task }) => (
                    <ConsultationRow
                      key={consultation.id}
                      patientName={consultation.patientName ?? "Patient"}
                      status="In Progress"
                      detail={task.label}
                      caption={`Next: ${STEP_LABEL[task.step] ?? task.step.replace("-", " ")}`}
                      actionLabel="Continue Review"
                      onAction={() =>
                        consultation.appointmentId &&
                        router.push(
                          consultationReviewUrl(
                            consultation.appointmentId,
                            task.step,
                          ),
                        )
                      }
                    />
                  ))
                )}
              </ul>
            ) : null}

            {tab === "completed" ? (
              <ul className="divide-y divide-[#F2F7F7] dark:divide-border">
                {completed.length === 0 ? (
                  <EmptyQueue {...EMPTY_COPY.completed} />
                ) : (
                  completed.map((consultation) => (
                    <ConsultationRow
                      key={consultation.id}
                      patientName={consultation.patientName ?? "Patient"}
                      status="Completed"
                      detail={consultationReason(consultation)}
                      caption={
                        consultationStartedAt(consultation)
                          ? new Date(consultationStartedAt(consultation)!).toLocaleDateString()
                          : "Completion date not recorded"
                      }
                      actionLabel="View Summary"
                      onAction={() =>
                        consultation.appointmentId &&
                        router.push(
                          consultationReviewUrl(
                            consultation.appointmentId,
                            "completed",
                          ),
                        )
                      }
                    />
                  ))
                )}
              </ul>
            ) : null}
          </div>
        )}

        <p className="mt-2 border-t border-[#EDF3F3] pt-3 text-[12px] leading-relaxed text-[#9AA9B8] dark:border-border dark:text-foreground-muted">
          Consent, transcripts, reports and follow-ups are stored on the server
          and audited. Report generation and follow-up creation remain
          unavailable until their agent services are configured.
        </p>
      </DoctorCard>
    </div>
  );
}

function ConsultationRow({
  patientName,
  reference,
  status,
  caption,
  detail,
  actionLabel,
  onAction,
  disabled,
}: {
  patientName: string;
  reference?: string | null;
  status: string;
  caption: string;
  detail: string;
  actionLabel: string;
  onAction: () => void;
  disabled?: boolean;
}) {
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#F3ECFF] text-[#8B5CF6] dark:bg-[#8B5CF6]/20 dark:text-[#DDD6FE]">
        <Stethoscope size={17} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
            {patientName}
          </p>
          {reference ? (
            <span className="text-[12px] text-[#8A9AAA] dark:text-foreground-muted">
              ID {reference}
            </span>
          ) : null}
          <DoctorStatusBadge status={status as DoctorAppointmentStatus} />
        </div>
        <p className="mt-0.5 truncate text-[12px] text-[#5B6B7C] dark:text-foreground-secondary">
          {detail}
        </p>
        <p className="mt-1 inline-flex items-center gap-1 text-[12px] text-[#8A9AAA] dark:text-foreground-muted">
          <CalendarClock size={11} aria-hidden />
          {caption}
        </p>
      </div>
      <button
        type="button"
        onClick={onAction}
        disabled={disabled}
        className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#0A9189] px-3 text-[12.5px] font-semibold text-white transition hover:bg-[#087F78] disabled:cursor-not-allowed disabled:bg-[#E7F1EF] disabled:text-[#8FA7A3] dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover dark:disabled:bg-surface-muted dark:disabled:text-foreground-muted"
      >
        {actionLabel}
        <ChevronRight size={13} aria-hidden />
      </button>
    </li>
  );
}

function EmptyQueue({ title, detail }: { title: string; detail: string }) {
  return (
    <li className="py-10 text-center">
      <p className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
        {title}
      </p>
      <p className="mt-1 text-[12.5px] text-[#8A9AAA] dark:text-foreground-muted">
        {detail}
      </p>
    </li>
  );
}
