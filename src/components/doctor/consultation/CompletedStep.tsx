"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck,
  Check,
  ClipboardList,
  FileText,
  HeartPulse,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import type { ConsultationState, StepKey } from "@/lib/consultation/model";
import { Chip, Notice, OutlineButton, PrimaryButton, StepCard } from "./ui";
import { cn } from "@/lib/cn";

type Indicator = {
  label: string;
  value: string;
  done: boolean;
  /** Optional items are shown for context but never gate completion. */
  required: boolean;
  step?: StepKey;
};

export function completionIndicators(state: ConsultationState): Indicator[] {
  const reports = Object.values(state.reports).filter(Boolean);
  const approvedReports = reports.filter((report) =>
    ["approved", "published"].includes(report!.status),
  ).length;
  const report1 = state.reports.report1;

  return [
    {
      label: "Transcript",
      value: state.transcript.status === "approved" ? "Approved" : "Not approved",
      done: state.transcript.status === "approved",
      required: true,
      step: "transcript",
    },
    {
      label: "Reports",
      value:
        reports.length === 0
          ? "Not generated yet"
          : `${approvedReports}/${reports.length} approved`,
      done: reports.length > 0 && approvedReports === reports.length,
      required: true,
      step: "reports",
    },
    {
      label: "Medical Record",
      value:
        state.recordUpdates.status === "applied"
          ? "Updated"
          : state.recordUpdates.status === "deferred"
            ? "No updates applied"
            : state.recordUpdates.status === "empty"
              ? "No proposals"
              : "Review pending",
      // "empty" means no proposal was produced: there is nothing to review, so
      // the gate is satisfied rather than shown as outstanding work.
      done:
        state.recordUpdates.status === "applied" ||
        state.recordUpdates.status === "deferred" ||
        state.recordUpdates.status === "empty",
      required: true,
      step: "record-updates",
    },
    {
      label: "Follow-up",
      value:
        state.followUp.status === "scheduled"
          ? "Appointment scheduled"
          : state.followUp.status === "declined"
            ? "No follow-up required"
            : state.followUp.status === "accepted"
              ? "Recommendation accepted"
              : state.followUp.status === "recommended"
                ? "Awaiting your decision"
                : "No recommendation",
      // No recommendation exists for this visit — there is no decision to make.
      done:
        state.followUp.status === "scheduled" ||
        state.followUp.status === "declined" ||
        state.followUp.status === "none",
      required: true,
      step: "follow-up",
    },
    {
      label: "Patient summary",
      value:
        report1?.publicationState === "published"
          ? "Published to patient"
          : report1?.status === "approved"
            ? "Approved — not published yet"
            : report1
              ? "Not approved yet"
              : "Not generated yet",
      done: report1?.publicationState === "published",
      required: false,
      step: "reports",
    },
  ];
}

const NEXT_DESTINATIONS = [
  { href: "/doctor/waiting-queue", label: "Waiting Queue" },
  { href: "/doctor/appointments", label: "Today's Appointments" },
  { href: "/doctor/dashboard", label: "Dashboard" },
];

/** Phase 4 — Finish Consultation and the completion confirmation. */
export function CompletedStep({
  state,
  busy,
  actionError,
  onNavigate,
  onOpenPatient,
  onBackToWorkspace,
  onFinish,
}: {
  state: ConsultationState;
  busy: string | null;
  actionError: string | null;
  onNavigate: (step: StepKey | "completed") => void;
  onOpenPatient: () => void;
  onBackToWorkspace: () => void;
  onFinish: () => Promise<boolean>;
}) {
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const indicators = completionIndicators(state);
  const required = indicators.filter((indicator) => indicator.required);
  const optional = indicators.filter((indicator) => !indicator.required);
  const complete = required.every((indicator) => indicator.done);
  const remaining = required.filter((indicator) => !indicator.done);

  const finish = async () => {
    if (finishing || state.completed) return;
    setError(null);
    setFinishing(true);
    try {
      const ok = await onFinish();
      if (!ok) setError("The consultation could not be completed.");
    } finally {
      setFinishing(false);
    }
  };

  return (
    <>
      <StepCard className="relative overflow-hidden">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,#0A9189_0%,rgba(10,145,137,0)_62%)]"
        />
        <div className="relative flex flex-col items-center px-4 py-8 text-center sm:px-6">
          <span
            className={cn(
              "grid h-[74px] w-[74px] place-items-center rounded-full text-white shadow-[0_18px_36px_-18px_rgba(10,145,137,0.9)]",
              complete ? "bg-[#0A9189] dark:bg-primary" : "bg-[#C77A0A]",
            )}
          >
            <Check size={36} strokeWidth={3} aria-hidden />
          </span>

          <h1 className="mt-4 text-[19px] font-bold tracking-[-0.01em] text-foreground sm:text-[22px]">
            {state.completed
              ? "Consultation Completed"
              : complete
                ? "Ready to complete the consultation"
                : "Consultation ended — review pending"}
          </h1>
          <p className="mt-1.5 max-w-[460px] text-[12.5px] leading-relaxed text-foreground-secondary">
            {state.completed
              ? "The visit is marked complete. Clinical records, published reports and audit history remain available."
              : complete
                ? "Every required clinical gate has a decision. Completing the visit records the end time and closes the appointment."
                : "Some required clinical work is still open. Nothing pending has been marked as done."}
          </p>

          <ul className="mt-5 grid w-full max-w-[760px] grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {indicators.map((indicator) => (
              <li
                key={indicator.label}
                className={cn(
                  "flex items-start gap-2 rounded-xl px-3 py-2.5 text-left",
                  indicator.done
                    ? "bg-[#EAFBF7] dark:bg-primary/10"
                    : indicator.required
                      ? "bg-[#FFF8EC] dark:bg-[#C77A0A]/10"
                      : "bg-surface-muted/50 dark:bg-surface-elevated/30",
                )}
              >
                <span
                  className={cn(
                    "mt-[1px] grid h-4 w-4 shrink-0 place-items-center rounded-full",
                    indicator.done
                      ? "bg-primary text-white"
                      : "border border-[#E0A106]/50 text-transparent dark:border-[#C77A0A]/30",
                  )}
                >
                  <Check size={10} strokeWidth={3.5} aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[12.5px] font-bold text-foreground">
                    {indicator.label}
                    {!indicator.required ? (
                      <span className="rounded-full bg-surface-muted px-1.5 py-[1px] text-[9.5px] font-semibold uppercase tracking-[0.04em] text-foreground-muted">
                        Optional
                      </span>
                    ) : null}
                  </span>
                  <span
                    className={cn(
                      "mt-0.5 block text-[12px] leading-snug",
                      indicator.done
                        ? "text-primary"
                        : indicator.required
                          ? "text-[#C77A0A] dark:text-[#FCD34D]"
                          : "text-foreground-muted",
                    )}
                  >
                    {indicator.value}
                  </span>
                </span>
              </li>
            ))}
          </ul>

          {!state.completed && remaining.length > 0 ? (
            <div className="mt-4 w-full max-w-[560px] rounded-xl border border-[#F7E4BF] bg-[#FFF8EC] px-3 py-2.5 text-left dark:border-[#FBBF24]/35 dark:bg-[#D98A0B]/20">
              <p className="text-[12px] font-semibold text-[#8A6A1E] dark:text-[#FCD34D]">
                Still open before the visit is fully documented
              </p>
              <ul className="mt-1.5 space-y-1">
                {remaining.map((indicator) => (
                  <li key={indicator.label} className="flex items-center justify-between gap-2">
                    <span className="text-[12px] text-[#8A6A1E] dark:text-[#FCD34D]">
                      {indicator.label}: {indicator.value}
                    </span>
                    {indicator.step ? (
                      <button
                        type="button"
                        onClick={() => onNavigate(indicator.step!)}
                        className="shrink-0 text-[11.5px] font-semibold text-[#0A9189] underline-offset-2 hover:underline dark:text-primary-dark"
                      >
                        Open stage
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#8A6A1E]/90 dark:text-[#FCD34D]/90">
                You can still complete the visit; open work stays visible in the consultation
                workspace for follow-up.
              </p>
            </div>
          ) : null}

          {error || actionError ? (
            <div className="mt-4 w-full max-w-[520px] text-left">
              <Notice tone="red" title="The consultation was not completed">
                {error ?? actionError}
              </Notice>
            </div>
          ) : null}

          {state.completed ? (
            <div className="mt-5 w-full max-w-[620px] rounded-2xl border border-[#C9EEE7] bg-[#F2FBF9] px-4 py-3.5 text-left dark:border-primary/30 dark:bg-primary/10">
              <p className="text-[12.5px] font-semibold text-[#0F5F5A] dark:text-primary-dark">
                Visit completed — choose where to go next
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {NEXT_DESTINATIONS.map((destination) => (
                  <Link
                    key={destination.href}
                    href={destination.href}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0A9189] px-3.5 text-[12px] font-semibold text-white transition hover:bg-[#087F78] dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
                  >
                    {destination.label}
                    <ArrowRight size={11} aria-hidden />
                  </Link>
                ))}
                <button
                  type="button"
                  onClick={onOpenPatient}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#0A9189]/30 px-3.5 text-[12px] font-semibold text-[#0A9189] transition hover:bg-white/60 dark:border-primary/40 dark:text-primary-dark"
                >
                  <UserRound size={12} aria-hidden />
                  Patient record
                </button>
              </div>
            </div>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <OutlineButton onClick={() => setSummaryOpen(true)} size="lg">
              <ClipboardList size={14} aria-hidden />
              View Consultation Summary
            </OutlineButton>
            {state.completed ? (
              <OutlineButton size="lg" onClick={onBackToWorkspace}>
                Back to Consultations
              </OutlineButton>
            ) : (
              <PrimaryButton
                size="lg"
                disabled={finishing || busy === "complete"}
                onClick={() => void finish()}
              >
                {finishing ? "Completing…" : "Complete Consultation"}
              </PrimaryButton>
            )}
          </div>

          <p className="mt-3 text-[11.5px] text-foreground-muted">
            {state.patientName} · Consultation {state.consultationId.slice(0, 8)} · {state.reason}
          </p>
          {optional.length > 0 && !state.completed ? (
            <p className="mt-1 max-w-[520px] text-[11.5px] leading-relaxed text-foreground-muted">
              Publishing the patient summary is optional and can be done before or after
              completing the visit — it never happens automatically.
            </p>
          ) : null}
        </div>
      </StepCard>

      <ConsultationSummaryDialog
        open={summaryOpen}
        state={state}
        onClose={() => setSummaryOpen(false)}
      />
    </>
  );
}

/** Consultation summary — the audit-friendly view of what actually happened. */
export function ConsultationSummaryDialog({
  open,
  state,
  onClose,
}: {
  open: boolean;
  state: ConsultationState;
  onClose: () => void;
}) {
  const indicators = completionIndicators(state);
  const applied = state.recordUpdates.proposals.filter((proposal) => proposal.applied);
  const pending = indicators.filter((indicator) => indicator.required && !indicator.done);

  return (
    <DoctorOverlay
      open={open}
      onClose={onClose}
      variant="dialog"
      size="xl"
      title="Consultation Summary"
      description={`${state.patientName} · ${state.reason}`}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <OutlineButton onClick={onClose}>Close</OutlineButton>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <SummaryBlock icon={HeartPulse} title="Patient">
            <p className="text-[12px] font-semibold text-foreground">{state.patientName}</p>
            <p className="mt-0.5 text-[12px] text-foreground-muted">
              {state.patient.dateOfBirth ? `Born ${state.patient.dateOfBirth}` : "Date of birth not recorded"}
              {state.patient.gender ? ` · ${state.patient.gender}` : ""}
            </p>
            <p className="mt-0.5 text-[12px] text-foreground-muted">
              Allergies: {state.patient.allergies.join(", ") || "none recorded"}
            </p>
          </SummaryBlock>

          <SummaryBlock icon={CalendarCheck} title="Consultation">
            <p className="text-[12px] font-semibold text-foreground">{state.reason}</p>
            <p className="mt-0.5 text-[12px] text-foreground-muted">
              {state.startedAt ? `Started ${new Date(state.startedAt).toLocaleString()}` : "Not started"} ·{" "}
              {state.status}
            </p>
          </SummaryBlock>

          <SummaryBlock icon={ShieldCheck} title="Consent">
            {state.consent.rows.length === 0 ? (
              <p className="text-[12px] text-foreground-muted">No consent recorded.</p>
            ) : (
              <ul className="space-y-1">
                {state.consent.rows.map((row) => (
                  <li key={row.id} className="flex items-center gap-1.5 text-[12px] text-foreground">
                    <span
                      className={cn(
                        "grid h-3.5 w-3.5 place-items-center rounded-full",
                        row.status === "granted"
                          ? "bg-[#0A9189] text-white dark:bg-primary dark:text-primary-foreground"
                          : "border border-[#DDE9E8] text-transparent",
                      )}
                    >
                      <Check size={8} strokeWidth={4} aria-hidden />
                    </span>
                    {row.consentType.replace(/_/g, " ")}
                    <span className="ml-auto text-[11.5px] text-foreground-muted">{row.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </SummaryBlock>

          <SummaryBlock icon={FileText} title="Transcript">
            <p className="text-[12px] font-semibold text-foreground">
              {state.transcript.id
                ? `${state.transcript.status === "approved" ? "Approved" : "Draft"} · v${state.transcript.version}`
                : "Not created"}
            </p>
            <p className="mt-0.5 text-[12px] text-foreground-muted">
              {state.recording.seconds > 0
                ? `${Math.round(state.recording.seconds / 60) || 1} min of audio metadata`
                : "No recording metadata"}
            </p>
          </SummaryBlock>
        </div>

        <div className="rounded-xl border border-border p-3">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-foreground-muted">Reports</p>
          {Object.keys(state.reports).length === 0 ? (
            <p className="mt-1.5 text-[12px] text-foreground-muted">
              No report exists for this consultation yet. Reports are created only by the report
              generation service from the approved transcript.
            </p>
          ) : (
            <ul className="mt-1.5 space-y-1.5">
              {Object.values(state.reports).map((report) =>
                report ? (
                  <li key={report.id} className="flex flex-wrap items-center gap-2">
                    <span className="text-[12.5px] font-medium text-foreground">
                      {report.title} · {report.subtitle}
                    </span>
                    <span className="ml-auto flex items-center gap-1.5">
                      <span className="text-[11.5px] text-foreground-muted">v{report.version}</span>
                      <Chip
                        tone={
                          report.status === "published"
                            ? "teal"
                            : report.status === "approved"
                              ? "green"
                              : report.status === "rejected"
                                ? "red"
                                : "amber"
                        }
                        dot
                      >
                        {report.status}
                      </Chip>
                    </span>
                  </li>
                ) : null,
              )}
            </ul>
          )}
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <SummaryBlock icon={ClipboardList} title="Record updates">
            {applied.length === 0 ? (
              <p className="text-[12px] text-foreground-muted">
                {state.recordUpdates.status === "deferred"
                  ? "No updates were applied."
                  : state.recordUpdates.status === "empty"
                    ? "No proposals were produced."
                    : "Review still pending."}
              </p>
            ) : (
              <ul className="space-y-1">
                {applied.map((proposal) => (
                  <li key={proposal.id} className="text-[12px] text-foreground">
                    • {proposal.title}
                  </li>
                ))}
              </ul>
            )}
          </SummaryBlock>

          <SummaryBlock icon={CalendarCheck} title="Follow-up">
            <p className="text-[12px] font-semibold text-foreground">{indicators[3].value}</p>
            {state.followUp.recommendation ? (
              <p className="mt-0.5 text-[12px] text-foreground-muted">{state.followUp.recommendation}</p>
            ) : null}
          </SummaryBlock>
        </div>

        {pending.length > 0 ? (
          <div className="rounded-xl border border-[#F7E4BF] bg-[#FFF8EC] px-3 py-2.5 dark:border-[#FBBF24]/35 dark:bg-[#D98A0B]/20">
            <p className="text-[12.5px] font-semibold text-[#A9740A] dark:text-[#FCD34D]">
              Remaining clinical tasks
            </p>
            <ul className="mt-1 space-y-0.5">
              {pending.map((indicator) => (
                <li key={indicator.label} className="text-[12px] text-[#8A6A1E] dark:text-[#FCD34D]">
                  • {indicator.label}: {indicator.value}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </DoctorOverlay>
  );
}

function SummaryBlock({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof HeartPulse;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-[#EDF3F3] p-3 dark:border-border">
      <p className="flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[#8A9AAA] dark:text-foreground-muted">
        <Icon size={11} aria-hidden className="text-[#0A9189] dark:text-[#F4F8F5]" />
        {title}
      </p>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}
