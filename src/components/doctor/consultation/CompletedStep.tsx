"use client";

import { useState } from "react";
import {
  CalendarCheck,
  Check,
  ClipboardList,
  FileText,
  HeartPulse,
  ShieldCheck,
} from "lucide-react";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import type { ConsultationState } from "@/lib/consultation/model";
import { Chip, Notice, OutlineButton, PrimaryButton, StepCard } from "./ui";
import { cn } from "@/lib/cn";

type Indicator = { label: string; value: string; done: boolean };

export function completionIndicators(state: ConsultationState): Indicator[] {
  const reports = Object.values(state.reports).filter(Boolean);
  const approvedReports = reports.filter((report) =>
    ["approved", "published"].includes(report!.status),
  ).length;

  return [
    {
      label: "Transcript",
      value: state.transcript.status === "approved" ? "Approved" : "Not approved",
      done: state.transcript.status === "approved",
    },
    {
      label: "Reports",
      value:
        reports.length === 0
          ? "Not available yet"
          : `${approvedReports}/${reports.length} approved`,
      done: reports.length > 0 && approvedReports === reports.length,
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
      done: state.recordUpdates.status === "applied" || state.recordUpdates.status === "deferred",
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
                : "Not available yet",
      done: state.followUp.status === "scheduled" || state.followUp.status === "declined",
    },
  ];
}

/** Screen 09 — Consultation Completed. */
export function CompletedStep({
  state,
  busy,
  actionError,
  onBackToWorkspace,
  onFinish,
}: {
  state: ConsultationState;
  busy: string | null;
  actionError: string | null;
  onBackToWorkspace: () => void;
  onFinish: () => Promise<boolean>;
}) {
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const indicators = completionIndicators(state);
  const complete = indicators.every((indicator) => indicator.done);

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
              ? "The visit is marked complete. Clinical records and audit history remain available."
              : complete
                ? "Every clinical gate has a decision. Completing the visit records the end time and closes the appointment."
                : "Some clinical work is still open. Nothing pending has been marked as done."}
          </p>

          <ul className="mt-5 grid w-full max-w-[720px] gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {indicators.map((indicator) => (
              <li
                key={indicator.label}
                className={cn(
                  "flex items-start gap-2 rounded-xl px-3 py-2.5 text-left",
                  indicator.done
                    ? "bg-[#EAFBF7] dark:bg-primary/10"
                    : "bg-[#FFF8EC] dark:bg-[#C77A0A]/10",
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
                  <span className="block text-[12.5px] font-bold text-foreground">{indicator.label}</span>
                  <span
                    className={cn(
                      "mt-0.5 block text-[12px] leading-snug",
                      indicator.done ? "text-primary" : "text-[#C77A0A] dark:text-[#FCD34D]",
                    )}
                  >
                    {indicator.value}
                  </span>
                </span>
              </li>
            ))}
          </ul>

          {error || actionError ? (
            <div className="mt-4 w-full max-w-[520px] text-left">
              <Notice tone="red" title="The consultation was not completed">
                {error ?? actionError}
              </Notice>
            </div>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <OutlineButton onClick={() => setSummaryOpen(true)} size="lg">
              <ClipboardList size={14} aria-hidden />
              View Consultation Summary
            </OutlineButton>
            <PrimaryButton
              size="lg"
              disabled={busy === "complete" || state.completed}
              onClick={async () => {
                setError(null);
                const ok = await onFinish();
                if (ok) onBackToWorkspace();
                else setError("The consultation could not be completed.");
              }}
            >
              {state.completed ? "Completed" : busy === "complete" ? "Completing…" : "Complete Consultation"}
            </PrimaryButton>
          </div>

          <p className="mt-3 text-[11.5px] text-foreground-muted">
            {state.patientName} · Consultation {state.consultationId.slice(0, 8)} · {state.reason}
          </p>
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
  const pending = indicators.filter((indicator) => !indicator.done);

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
              No reports exist. Agent 1 is not configured in this deployment.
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
    <div className="rounded-xl border border-[#EDF3F3] dark:border-border p-3">
      <p className="flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[#8A9AAA] dark:text-foreground-muted">
        <Icon size={11} aria-hidden className="text-[#0A9189] dark:text-[#F4F8F5]" />
        {title}
      </p>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}
