"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { CalendarClock, ChevronRight, ClipboardCheck, Stethoscope } from "lucide-react";
import { useDoctorWorkspace } from "@/components/doctor/DoctorWorkspace";
import { DoctorCard, DoctorStatusBadge } from "@/components/doctor/overview/OverviewSections";
import {
  CONSULTATION_TABS,
  consultationReviewUrl,
  consultationUrl,
  resolveTab,
  type ConsultationTab,
} from "@/lib/doctor/navigation";
import { resumeStep, unlockedSteps, type ConsultationState } from "@/lib/consultation/model";
import {
  getActiveConsultations,
  getCompletedConsultations,
  getPendingConsultations,
  type ConsultationEntry,
  type PendingConsultation,
} from "@/lib/consultation/selectors";
import {
  formatClock,
  getPortalPatient,
  isConsultationEligible,
  type PortalAppointment,
} from "@/lib/mock/doctorPortal";
import { useConsultationWorkflow } from "./ConsultationWorkflowProvider";

const TAB_LABELS: Record<ConsultationTab, string> = {
  today: "Today's Appointments",
  "in-progress": "In Progress",
  "pending-review": "Pending Review",
  completed: "Completed",
};

const EMPTY_COPY: Record<ConsultationTab, { title: string; detail: string }> = {
  today: {
    title: "No consultations scheduled today",
    detail: "Eligible appointments from today's clinic schedule appear here.",
  },
  "in-progress": {
    title: "No active consultations",
    detail: "Start a consultation to see it here while clinical work is in progress.",
  },
  "pending-review": {
    title: "Nothing is awaiting clinical review",
    detail: "Transcripts, reports and record updates needing attention appear here.",
  },
  completed: {
    title: "No completed consultations in this session",
    detail: "Consultations marked complete in this browser session appear here.",
  },
};

export function DoctorConsultationWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tab = resolveTab<ConsultationTab>(
    searchParams.get("tab"),
    CONSULTATION_TABS,
    "today",
  );

  const { appointments, startConsultation } = useDoctorWorkspace();
  const { hasStarted, entries } = useConsultationWorkflow();
  const allEntries = entries();

  const todayAppointments = appointments.filter(
    (appointment) => isConsultationEligible(appointment) || hasStarted(appointment.id),
  );
  const active = getActiveConsultations(allEntries);
  const pending = getPendingConsultations(allEntries);
  const completed = getCompletedConsultations(allEntries);

  const counts: Record<ConsultationTab, number> = {
    today: todayAppointments.length,
    "in-progress": active.length,
    "pending-review": pending.length,
    completed: completed.length,
  };

  const openConsultation = (appointmentId: string) => {
    const appointment = appointments.find((item) => item.id === appointmentId);
    if (appointment?.status === "Completed" && hasStarted(appointmentId)) {
      router.push(consultationReviewUrl(appointmentId, "completed"));
      return;
    }
    if (appointment && isConsultationEligible(appointment)) {
      startConsultation(appointment.id);
    }
    router.push(`/doctor/consultation/${appointmentId}`);
  };

  /** Continue Review lands on the earliest outstanding, unlocked stage. */
  const continueReview = (item: PendingConsultation) => {
    const unlocked = unlockedSteps(item.entry.state);
    const step = unlocked.includes(item.resumeStep)
      ? item.resumeStep
      : resumeStep(item.entry.state);
    router.push(consultationReviewUrl(item.entry.appointmentId, step));
  };

  const resumeConsultation = (entry: ConsultationEntry) => {
    router.push(consultationReviewUrl(entry.appointmentId, resumeStep(entry.state)));
  };

  const appointmentFor = (appointmentId: string): PortalAppointment | undefined =>
    appointments.find((item) => item.id === appointmentId);

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground sm:text-[25px]">
          Consultation Workspace
        </h1>
        <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
          Start a consultation, resume active work, or complete outstanding clinical review.
        </p>
      </div>

      <DoctorCard className="p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF3F3] dark:border-border pb-3">
          <div>
            <h2 className="text-[13px] font-bold text-[#0F2D4A] dark:text-foreground">
              Consultation Queues
            </h2>
            <p className="mt-0.5 text-[12px] text-[#8A9AAA] dark:text-foreground-muted">
              Statuses are derived from the same in-browser consultation state.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F3ECFF] dark:bg-[#8B5CF6]/20 px-2.5 py-1 text-[12px] font-semibold text-[#8B5CF6] dark:text-[#DDD6FE]">
            <Stethoscope size={11} aria-hidden />
            Doctor workspace
          </span>
        </div>

        <div
          role="tablist"
          aria-label="Consultation status"
          className="flex flex-wrap gap-1.5 border-b border-[#EDF3F3] dark:border-border py-2.5"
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
                  ? "rounded-full bg-[#E7FBF8] dark:bg-primary/15 px-3 py-1.5 text-[12.5px] font-semibold text-[#0A9189] dark:text-primary-dark"
                  : "rounded-full px-3 py-1.5 text-[12.5px] font-medium text-[#5B6B7C] dark:text-foreground-secondary transition hover:bg-[#F5FAFA] dark:hover:bg-surface-hover"
              }
            >
              {TAB_LABELS[key]} ({counts[key]})
            </button>
          ))}
        </div>

        <div role="tabpanel" className="min-h-[200px]">
          {tab === "today" ? (
            <ConsultationRows
              rows={todayAppointments.map((appointment) => ({ appointment }))}
              empty={EMPTY_COPY.today}
              actionLabel={(appointment) =>
                appointment.status === "Completed" && hasStarted(appointment.id)
                  ? "View Summary"
                  : hasStarted(appointment.id)
                    ? "Resume Consultation"
                    : "Start Consultation"
              }
              onAction={(appointmentId) => openConsultation(appointmentId)}
              canAct={(appointment) =>
                isConsultationEligible(appointment) || hasStarted(appointment.id)
              }
            />
          ) : null}

          {tab === "in-progress" ? (
            <ConsultationRows
              rows={active.map((entry) => ({
                appointment: appointmentFor(entry.appointmentId),
                entry,
              }))}
              empty={EMPTY_COPY["in-progress"]}
              actionLabel={() => "Resume"}
              onAction={(appointmentId) => {
                const entry = active.find((item) => item.appointmentId === appointmentId);
                if (entry) resumeConsultation(entry);
              }}
            />
          ) : null}

          {tab === "pending-review" ? (
            <PendingReviewRows
              items={pending}
              appointmentFor={appointmentFor}
              onContinue={continueReview}
            />
          ) : null}

          {tab === "completed" ? (
            <ConsultationRows
              rows={completed.map((entry) => ({
                appointment: appointmentFor(entry.appointmentId),
                entry,
              }))}
              empty={EMPTY_COPY.completed}
              actionLabel={(appointment) =>
                appointment?.status === "Completed" ? "View Summary" : "View Consultation"
              }
              onAction={(appointmentId) =>
                router.push(consultationReviewUrl(appointmentId, "completed"))
              }
            />
          ) : null}
        </div>

        <p className="mt-2 border-t border-[#EDF3F3] dark:border-border pt-3 text-[12px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
          Demo workspace: consent, transcript, and report data are held in browser memory and are
          not saved to the database.
        </p>
      </DoctorCard>
    </div>
  );
}

type Row = { appointment?: PortalAppointment; entry?: ConsultationEntry };

function ConsultationRows({
  rows,
  empty,
  actionLabel,
  onAction,
  canAct,
}: {
  rows: Row[];
  empty: { title: string; detail: string };
  actionLabel: (appointment: PortalAppointment) => string;
  onAction: (appointmentId: string) => void;
  canAct?: (appointment: PortalAppointment) => boolean;
}) {
  if (rows.length === 0) return <EmptyQueue {...empty} />;

  return (
    <ul className="divide-y divide-[#F2F7F7] dark:divide-border">
      {rows.map(({ appointment, entry }) => {
        if (!appointment) return null;
        const patient = getPortalPatient(appointment.patientId);
        return (
          <ConsultationRow
            key={appointment.id}
            appointment={appointment}
            patientName={patient?.name ?? "Patient unavailable"}
            mrn={patient?.mrn}
            caption={`${formatClock(appointment.time)} · ${appointment.durationMinutes} min · ${appointment.location}`}
            detail={appointment.reason}
            actionLabel={actionLabel(appointment)}
            onAction={() => onAction(appointment.id)}
            disabled={canAct ? !canAct(appointment) : false}
            stage={entry ? stageLabel(entry.state) : undefined}
          />
        );
      })}
    </ul>
  );
}

function PendingReviewRows({
  items,
  appointmentFor,
  onContinue,
}: {
  items: PendingConsultation[];
  appointmentFor: (id: string) => PortalAppointment | undefined;
  onContinue: (item: PendingConsultation) => void;
}) {
  if (items.length === 0) return <EmptyQueue {...EMPTY_COPY["pending-review"]} />;

  return (
    <ul className="divide-y divide-[#F2F7F7] dark:divide-border">
      {items.map((item) => {
        const appointment = appointmentFor(item.entry.appointmentId);
        const patient = getPortalPatient(item.entry.patientId ?? appointment?.patientId ?? "");
        return (
          <ConsultationRow
            key={item.entry.appointmentId}
            appointment={appointment}
            patientName={patient?.name ?? "Patient unavailable"}
            mrn={patient?.mrn}
            caption={`${item.task.label} · ${item.task.status}`}
            detail={`Review stage: ${stageLabel(item.entry.state)}`}
            actionLabel="Continue Review"
            onAction={() => onContinue(item)}
          />
        );
      })}
    </ul>
  );
}

function ConsultationRow({
  appointment,
  patientName,
  mrn,
  caption,
  detail,
  actionLabel,
  onAction,
  disabled,
  stage,
}: {
  appointment?: PortalAppointment;
  patientName: string;
  mrn?: string;
  caption: string;
  detail: string;
  actionLabel: string;
  onAction: () => void;
  disabled?: boolean;
  stage?: string;
}) {
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#F3ECFF] dark:bg-[#8B5CF6]/20 text-[#8B5CF6] dark:text-[#DDD6FE]">
        <Stethoscope size={17} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
            {patientName}
          </p>
          {mrn ? (
            <span className="text-[12px] text-[#8A9AAA] dark:text-foreground-muted">MRN {mrn}</span>
          ) : null}
          {appointment ? <DoctorStatusBadge status={appointment.status} /> : null}
          {stage ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 px-2 py-[2px] text-[12px] font-semibold text-[#3B6EF6] dark:text-[#BFDBFE]">
              <ClipboardCheck size={10} aria-hidden />
              {stage}
            </span>
          ) : null}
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
        className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#0A9189] dark:bg-primary px-3 text-[12.5px] font-semibold text-white dark:text-primary-foreground transition hover:bg-[#087F78] dark:hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-[#E7F1EF] disabled:text-[#8FA7A3] dark:disabled:bg-surface-muted dark:disabled:text-foreground-muted"
      >
        {actionLabel}
        <ChevronRight size={13} aria-hidden />
      </button>
    </li>
  );
}

function stageLabel(state: ConsultationState): string {
  if (state.completed) return "Completed";
  const step = resumeStep(state);
  return step
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function EmptyQueue({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="py-10 text-center">
      <p className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">{title}</p>
      <p className="mt-1 text-[12.5px] text-[#8A9AAA] dark:text-foreground-muted">{detail}</p>
    </div>
  );
}
