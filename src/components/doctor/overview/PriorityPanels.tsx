"use client";

import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  ChevronRight,
  Clock3,
  FileCheck2,
  Loader2,
  Play,
  Stethoscope,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { Avatar } from "@/components/patient/ui";
import { DoctorCard, DoctorStatusBadge } from "./OverviewSections";
import type { ConsultationState } from "@/lib/consultation/model";
import type { PortalAppointment } from "@/lib/mock/doctorPortal";
import { cn } from "@/lib/cn";

/* ------------------------------------------------------------------ */
/* Shared                                                              */
/* ------------------------------------------------------------------ */

export function PanelHeading({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">{title}</h2>
        {hint ? (
          <p className="mt-0.5 text-[11.5px] text-[#8A9AAA] dark:text-foreground-muted">{hint}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Active consultation                                                 */
/* ------------------------------------------------------------------ */

export type ActiveConsultationItem = {
  consultationId: string;
  appointmentId: string | null;
  patientName: string;
  reason: string;
  startedAt: string | null;
  state: ConsultationState | null;
};

/**
 * The persisted stage of an encounter, phrased as the next thing to do.
 * Derived from the same server snapshot the consultation runner uses, so the
 * dashboard can never claim a stage the server does not have.
 */
export function describeStage(state: ConsultationState): {
  label: string;
  next: string;
  tone: "amber" | "blue" | "teal";
} {
  if (!state.consent.recordedAt) {
    return { label: "Consent not recorded", next: "Record the patient's consent", tone: "amber" };
  }
  if (!state.transcript.approvedVersionId) {
    if (state.transcript.id) {
      return {
        label: `Transcript draft v${state.transcript.version} saved`,
        next: "Review and approve the transcript",
        tone: "amber",
      };
    }
    return {
      label: "Consent recorded",
      next: state.consent.audio ? "Record the consultation or write the transcript" : "Write the transcript",
      tone: "blue",
    };
  }
  const reports = Object.values(state.reports).filter(Boolean);
  if (reports.length === 0) {
    return { label: "Transcript approved", next: "Generate or review the reports", tone: "blue" };
  }
  if (reports.some((report) => !report!.latestReviewDecision)) {
    return { label: "Reports awaiting review", next: "Review the generated reports", tone: "amber" };
  }
  if (reports.some((report) => report!.key === "report1" && report!.status === "approved")) {
    return { label: "Patient summary approved", next: "Publish the patient summary", tone: "blue" };
  }
  if (state.recordUpdates.status === "pending") {
    return { label: "Record updates awaiting review", next: "Review the proposed record updates", tone: "amber" };
  }
  if (state.followUp.status === "recommended") {
    return { label: "Follow-up awaiting decision", next: "Accept or decline the follow-up", tone: "amber" };
  }
  if (state.completed) {
    return { label: "Visit completed", next: "View the consultation summary", tone: "teal" };
  }
  return { label: "Ready to complete", next: "Finish the consultation", tone: "teal" };
}

const STAGE_TONE: Record<"amber" | "blue" | "teal", string> = {
  amber: "bg-[#FFF6E5] text-[#8A5A06] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]",
  blue: "bg-[#EFF4FF] text-[#1D4ED8] dark:bg-[#3B6EF6]/20 dark:text-[#BFDBFE]",
  teal: "bg-[#E7FBF8] text-[#087F78] dark:bg-primary/20 dark:text-[#F4F8F5]",
};

export function ActiveConsultationPanel({
  items,
  loading,
}: {
  items: ActiveConsultationItem[];
  loading: boolean;
}) {
  if (loading) {
    return (
      <DoctorCard className="p-3.5">
        <div className="h-[76px] animate-pulse rounded-xl bg-[#F1F7F6] dark:bg-surface-muted" />
      </DoctorCard>
    );
  }

  if (items.length === 0) {
    return (
      <DoctorCard className="min-w-0 p-3.5">
        <PanelHeading title="Active consultation" hint="No consultation is in progress." />
        <p className="mt-2 text-[12px] leading-relaxed text-[#8A9AAA] dark:text-foreground-muted">
          Start a visit from the waiting queue or today&apos;s schedule. Only one consultation is
          resumed at a time — nothing is created by opening this page.
        </p>
      </DoctorCard>
    );
  }

  return (
    <DoctorCard className="border-[#BFE8E2] p-3.5 dark:border-primary/40">
      <PanelHeading
        title={items.length === 1 ? "Active consultation" : `${items.length} consultations in progress`}
        hint="Pick up exactly where the consultation was left."
      />

      <ul className="mt-2.5 space-y-2">
        {items.map((item) => {
          const stage = item.state ? describeStage(item.state) : null;
          const href = item.appointmentId
            ? `/doctor/consultation/${item.appointmentId}`
            : "/doctor/consultation";

          return (
            <li
              key={item.consultationId}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E6EFEE] bg-[#FBFEFD] p-2.5 dark:border-border dark:bg-surface-muted/40"
            >
              <Avatar name={item.patientName} size={36} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    {item.patientName}
                  </p>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#EFF4FF] px-2 py-[2px] text-[10.5px] font-semibold text-[#1D4ED8] dark:bg-[#3B6EF6]/20 dark:text-[#BFDBFE]">
                    <span className="h-[5px] w-[5px] rounded-full bg-current" aria-hidden />
                    In progress
                  </span>
                  {stage ? (
                    <span
                      className={cn(
                        "rounded-full px-2 py-[2px] text-[10.5px] font-semibold",
                        STAGE_TONE[stage.tone],
                      )}
                    >
                      {stage.label}
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 truncate text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                  {item.reason}
                  {item.startedAt
                    ? ` · started ${new Date(item.startedAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}`
                    : ""}
                </p>
                {stage ? (
                  <p className="mt-0.5 text-[11.5px] font-medium text-[#087F78] dark:text-primary-dark">
                    Next: {stage.next}
                  </p>
                ) : null}
              </div>
              <Link
                href={href}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#0A9189] px-3.5 text-[12px] font-semibold text-white transition hover:bg-[#087F78] dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
              >
                <Play size={11} aria-hidden fill="currentColor" />
                Resume Consultation
              </Link>
            </li>
          );
        })}
      </ul>
    </DoctorCard>
  );
}

/* ------------------------------------------------------------------ */
/* Next patient                                                        */
/* ------------------------------------------------------------------ */

export function NextPatientPanel({
  appointment,
  patientName,
  patientReference,
  age,
  starting,
  onStart,
}: {
  appointment: PortalAppointment | null;
  patientName: string;
  patientReference: string;
  age: number | null;
  starting: boolean;
  onStart: (appointment: PortalAppointment) => void;
}) {
  if (!appointment) {
    return (
      <DoctorCard className="min-w-0 p-3.5">
        <PanelHeading title="Next patient" hint="Nobody is waiting to be seen." />
        <p className="mt-2 text-[12px] leading-relaxed text-[#8A9AAA] dark:text-foreground-muted">
          Checked-in patients and upcoming appointments appear here automatically.
        </p>
        <Link
          href="/doctor/appointments"
          className="mt-2 inline-flex items-center gap-1 text-[12px] font-semibold text-[#0A9189] dark:text-primary-dark"
        >
          Open today&apos;s appointments <ArrowRight size={11} aria-hidden />
        </Link>
      </DoctorCard>
    );
  }

  const waiting = appointment.status === "Waiting" || appointment.status === "Arrived";
  const inProgress = appointment.status === "In Progress";
  const href = inProgress
    ? `/doctor/consultation/${appointment.id}`
    : `/doctor/patients/${appointment.patientId}`;

  return (
    <DoctorCard className="p-3.5">
      <PanelHeading
        title="Next patient"
        hint={waiting ? "Checked in and waiting to be seen." : "Next scheduled appointment."}
      />

      <div className="mt-2.5 flex items-center gap-3">
        <Avatar name={patientName} size={40} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">
            {patientName}
          </p>
          <p className="mt-0.5 truncate text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
            {patientReference}
            {age !== null ? ` · ${age} y` : ""} · {appointment.reason}
          </p>
        </div>
        <DoctorStatusBadge status={appointment.status} />
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
        <span className="inline-flex items-center gap-1">
          <Clock3 size={11} aria-hidden /> {appointment.time} · {appointment.durationMinutes} min
        </span>
        {appointment.location ? (
          <span className="inline-flex items-center gap-1">
            <CalendarClock size={11} aria-hidden /> {appointment.location}
          </span>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {waiting ? (
          <button
            type="button"
            onClick={() => onStart(appointment)}
            disabled={starting}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0A9189] px-3.5 text-[12px] font-semibold text-white transition hover:bg-[#087F78] disabled:opacity-60 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
          >
            {starting ? (
              <Loader2 size={12} className="animate-spin" aria-hidden />
            ) : (
              <Stethoscope size={12} aria-hidden />
            )}
            {starting ? "Starting…" : "Start Consultation"}
          </button>
        ) : null}
        {inProgress ? (
          <Link
            href={href}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0A9189] px-3.5 text-[12px] font-semibold text-white transition hover:bg-[#087F78] dark:bg-primary dark:text-primary-foreground"
          >
            <Play size={11} aria-hidden fill="currentColor" /> Resume Consultation
          </Link>
        ) : null}
        <Link
          href={`/doctor/patients/${appointment.patientId}`}
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E6EFEE] px-3.5 text-[12px] font-semibold text-[#0F2D4A] transition hover:border-[#BFE8E2] dark:border-border dark:text-foreground"
        >
          <UserRound size={12} aria-hidden /> View Patient
        </Link>
      </div>

      {!waiting && !inProgress ? (
        <p className="mt-2 text-[11.5px] leading-relaxed text-[#8A9AAA] dark:text-foreground-muted">
          Consultation actions unlock after reception checks the patient in.
        </p>
      ) : null}
    </DoctorCard>
  );
}

/* ------------------------------------------------------------------ */
/* Requires attention                                                  */
/* ------------------------------------------------------------------ */

export type AttentionItem = {
  key: string;
  label: string;
  count: number;
  href: string;
  tone: "amber" | "blue" | "mint";
  icon?: LucideIcon;
};

const ATTENTION_TONE: Record<AttentionItem["tone"], string> = {
  amber: "bg-[#FFF6E5] text-[#C77A0A] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]",
  blue: "bg-[#EFF4FF] text-[#3B6EF6] dark:bg-[#3B6EF6]/20 dark:text-[#BFDBFE]",
  mint: "bg-[#E7FBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]",
};

export function RequiresAttentionCard({ items }: { items: AttentionItem[] }) {
  const visible = items.filter((item) => item.count > 0);

  return (
    <DoctorCard className="min-w-0 p-3.5">
      <PanelHeading title="Requires attention" hint="Outstanding clinical decisions and work." />

      {visible.length === 0 ? (
        <div className="mt-2.5 flex items-start gap-2 rounded-xl bg-[#F7FCFB] px-3 py-2.5 dark:bg-surface-muted">
          <FileCheck2 size={13} aria-hidden className="mt-[1px] shrink-0 text-[#0A9189] dark:text-primary-dark" />
          <p className="text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
            Nothing is waiting for your review.
          </p>
        </div>
      ) : (
        <ul className="mt-1.5 space-y-0.5">
          {visible.map((item) => {
            const Icon = item.icon ?? AlertCircle;
            return (
              <li key={item.key}>
                <Link
                  href={item.href}
                  className="group flex w-full items-center gap-3 rounded-xl px-1.5 py-[7px] text-left transition-colors duration-150 hover:bg-[#F8FCFB] dark:hover:bg-surface-hover"
                >
                  <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-lg", ATTENTION_TONE[item.tone])}>
                    <Icon size={14} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1 text-[12.5px] leading-[1.3] text-[#33475B] dark:text-foreground">
                    {item.label}
                  </span>
                  <span className="grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-[#F1F6F6] px-1 text-[11.5px] font-bold text-[#0F2D4A] dark:bg-surface-muted dark:text-foreground">
                    {item.count}
                  </span>
                  <ChevronRight
                    size={12}
                    aria-hidden
                    className="shrink-0 text-[#C3CFDA] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#0A9189] dark:text-foreground-muted dark:group-hover:text-primary-dark"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </DoctorCard>
  );
}
