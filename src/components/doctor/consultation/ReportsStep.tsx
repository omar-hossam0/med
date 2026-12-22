"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCheck,
  Database,
  FileCheck2,
  FileText,
  RefreshCw,
  UploadCloud,
} from "lucide-react";
import type { ConsultationState, ReportKey } from "@/lib/consultation/model";
import {
  ActionBar,
  Chip,
  InfoNote,
  Notice,
  OutlineButton,
  PrimaryButton,
  StepCard,
  StepHeading,
  type Tone,
} from "./ui";
import { ReportReviewPanel } from "./ReportReviewPanel";
import { cn } from "@/lib/cn";

const META: Record<
  ReportKey,
  {
    title: string;
    subtitle: string;
    description: string;
    tone: Tone;
    icon: typeof FileText;
    accent: string;
  }
> = {
  report1: {
    title: "Patient Visit Summary",
    subtitle: "Patient-facing summary",
    description:
      "Plain-language explanation for the patient. Only this report can be published to them.",
    tone: "teal",
    icon: FileCheck2,
    accent: "#0A9189",
  },
  report2: {
    title: "Structured Clinical Profile",
    subtitle: "Source for record updates",
    description:
      "Structured clinical data used by Agent 2 to propose medical-record updates.",
    tone: "blue",
    icon: Database,
    accent: "#3B6EF6",
  },
  report3: {
    title: "Medical Report",
    subtitle: "Doctor-facing clinical report",
    description:
      "Doctor-facing clinical report. Its purpose and destination are not specified yet.",
    tone: "purple",
    icon: FileText,
    accent: "#8B5CF6",
  },
};

const ORDER: ReportKey[] = ["report1", "report2", "report3"];

const STATUS_LABEL: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "amber" },
  approved: { label: "Approved", tone: "green" },
  rejected: { label: "Rejected", tone: "red" },
  published: { label: "Published to patient", tone: "teal" },
};

/**
 * Phase 3 — Reports and medical record updates.
 *
 * Generation is requested from the report service (202 = queued, not done).
 * Nothing here simulates progress: a draft appears only when the worker has
 * actually created one, and the doctor can re-check the server snapshot.
 * Report 3 stays unavailable by product decision.
 */
export function ReportsStep({
  state,
  busy,
  actionError,
  reviewKey,
  onOpenReview,
  onCloseReview,
  onGenerate,
  onRefresh,
  onContinue,
  onBack,
}: {
  state: ConsultationState;
  busy: string | null;
  actionError: string | null;
  reviewKey: ReportKey | null;
  onOpenReview: (key: ReportKey) => void;
  onCloseReview: () => void;
  /** Queue Agent 1 for the approved transcript. */
  onGenerate: () => void;
  /** Re-read the consultation snapshot after a generation request. */
  onRefresh?: () => void;
  onContinue: () => void;
  onBack: () => void;
}) {
  const reports = ORDER.map((key) => state.reports[key]).filter(Boolean);
  const [requested, setRequested] = useState(false);

  useEffect(() => {
    if (reports.length > 0) setRequested(false);
  }, [reports.length]);

  // A failed request must not leave the button stuck on "Requested" — the
  // doctor needs to be able to retry.
  useEffect(() => {
    if (actionError) setRequested(false);
  }, [actionError]);
  const approvedCount = reports.filter((report) =>
    ["approved", "published"].includes(report!.status),
  ).length;
  const canContinue = Boolean(state.reports.report2?.approvedVersionId);

  if (reports.length === 0) {
    return (
      <StepCard className="flex flex-col">
        <div className="px-4 pt-4 sm:px-5">
          <StepHeading
            title="Reports"
            description="Agent 1 drafts three reports from the approved transcript. Generation only starts when the dispatch worker and its provider are configured."
            badge={
              <Chip tone="amber" dot>
                Not available yet
              </Chip>
            }
          />
        </div>

        <div className="space-y-3 px-4 py-4 sm:px-5">
          <Notice tone="amber" title="No drafts have been generated yet">
            Report 1, Report 2 and Report 3 are created only by Agent 1 from the
            approved transcript. Nothing is simulated here: if the provider is
            not configured, starting generation returns an honest error and no
            draft appears.
          </Notice>

          {actionError ? (
            <Notice tone="red" title="Report generation could not be started">
              {actionError}
            </Notice>
          ) : null}

          {requested && !actionError ? (
            <Notice tone="teal" title="Generation requested">
              The report service has accepted the request. A request is not a finished report —
              drafts appear here only when the worker has produced them. You can keep this page
              open or re-check the consultation.
            </Notice>
          ) : null}

          <div className="rounded-xl border border-border bg-surface-muted/40 px-3 py-2.5 dark:bg-surface-elevated/30">
            <p className="text-[12px] font-semibold text-foreground">
              What is ready
            </p>
            <ul className="mt-1 space-y-1 text-[12px] leading-relaxed text-foreground-secondary">
              <li>
                • Approved transcript v{state.transcript.version} is stored and
                immutable.
              </li>
              <li>
                • The review, publish and record-update endpoints are wired and
                wait for a draft.
              </li>
              <li>
                • When a worker creates the drafts, they appear here for review.
              </li>
            </ul>
          </div>

          <InfoNote>
            This screen will not simulate generation. A report exists only when
            the agent service has actually produced one.
          </InfoNote>
        </div>

        <ActionBar className="mt-auto">
          <OutlineButton onClick={onBack} className="mr-auto">
            <ArrowLeft size={13} aria-hidden />
            Back to transcript
          </OutlineButton>
          {onRefresh ? (
            <OutlineButton onClick={onRefresh}>
              <RefreshCw size={12} aria-hidden />
              Check for drafts
            </OutlineButton>
          ) : null}
          <PrimaryButton
            onClick={() => {
              setRequested(true);
              onGenerate();
            }}
            disabled={busy === "reports" || requested}
          >
            {busy === "reports" ? "Starting…" : requested ? "Requested" : "Generate reports"}
          </PrimaryButton>
          <PrimaryButton onClick={onContinue} disabled={!canContinue} arrow>
            Record Updates
          </PrimaryButton>
        </ActionBar>
      </StepCard>
    );
  }

  return (
    <>
      <StepCard className="flex flex-col">
        <div className="px-4 pt-4 sm:px-5">
          <StepHeading
            title="Reports"
            description="Review each report against the approved transcript. Report 1 can be published to the patient after approval."
            badge={
              <Chip
                tone={approvedCount === reports.length ? "green" : "amber"}
                dot
              >
                {approvedCount}/{reports.length} approved
              </Chip>
            }
          />
        </div>

        <div className="grid grid-cols-1 gap-2.5 px-4 pb-4 pt-3.5 sm:px-5 lg:grid-cols-3">
          {ORDER.map((key) => {
            const report = state.reports[key];
            const meta = META[key];
            const Icon = meta.icon;
            const disabled = key === "report3";

            if (!report) {
              return (
                <article
                  key={key}
                  className="flex flex-col rounded-2xl border border-dashed border-border/60 bg-surface-muted/30 p-3.5 dark:border-border/30"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className="grid h-10 w-10 place-items-center rounded-xl opacity-60"
                      style={{
                        backgroundColor: `${meta.accent}14`,
                        color: meta.accent,
                      }}
                    >
                      <Icon size={19} aria-hidden />
                    </span>
                    <Chip tone="gray" dot>
                      Missing
                    </Chip>
                  </div>
                  <h3 className="mt-2.5 text-[13px] font-bold text-foreground">
                    {meta.title}
                  </h3>
                  <p className="text-[12.5px] font-semibold text-foreground-secondary">
                    {meta.subtitle}
                  </p>
                  <p className="mt-1.5 flex-1 text-[12px] leading-relaxed text-foreground-muted">
                    Agent 1 did not create this report.
                  </p>
                  <button
                    type="button"
                    disabled
                    className="mt-2.5 h-8 cursor-not-allowed rounded-full bg-surface-muted text-[12.5px] font-semibold text-foreground-muted"
                  >
                    Not available yet
                  </button>
                </article>
              );
            }

            const status = STATUS_LABEL[report.status];

            return (
              <article
                key={key}
                className={cn(
                  "flex flex-col rounded-2xl border border-border bg-surface p-3.5",
                  disabled && "opacity-80",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span
                    className="grid h-10 w-10 place-items-center rounded-xl"
                    style={{
                      backgroundColor: `${meta.accent}14`,
                      color: meta.accent,
                    }}
                  >
                    <Icon size={19} aria-hidden />
                  </span>
                  <Chip tone={status.tone} dot>
                    {status.label}
                  </Chip>
                </div>

                <h3 className="mt-2.5 text-[13px] font-bold text-foreground">
                  {meta.title}
                </h3>
                <p className="text-[12.5px] font-semibold text-foreground-secondary">
                  {meta.subtitle}
                </p>
                <p className="mt-1.5 flex-1 text-[12px] leading-relaxed text-foreground-muted">
                  {meta.description}
                </p>

                <div className="mt-2 flex items-center gap-1.5 text-[11.5px] text-foreground-muted">
                  <span>v{report.version || "—"}</span>
                  {report.status === "draft" ? (
                    <span>· awaiting review</span>
                  ) : null}
                  {report.publicationState === "withdrawn" ? (
                    <span>· withdrawn</span>
                  ) : null}
                </div>

                {disabled ? (
                  <button
                    type="button"
                    disabled
                    className="mt-2.5 h-8 cursor-not-allowed rounded-full bg-surface-muted text-[12.5px] font-semibold text-foreground-muted"
                  >
                    Not available yet
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenReview(key)}
                    className="mt-2.5 h-8 rounded-full bg-primary text-[12.5px] font-semibold text-primary-foreground transition hover:bg-primary-hover"
                  >
                    {report.status === "draft" ? "Review" : "View"}
                  </button>
                )}

                {key === "report1" && report.status === "approved" ? (
                  <button
                    type="button"
                    onClick={() => onOpenReview("report1")}
                    className="mt-1.5 inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 text-[12px] font-semibold text-primary transition hover:bg-primary/20"
                  >
                    <UploadCloud size={12} aria-hidden />
                    Publish to Patient
                  </button>
                ) : null}
              </article>
            );
          })}
        </div>

        {actionError ? (
          <div className="mx-4 mb-3 sm:mx-5">
            <Notice tone="red" title="The report action failed">
              {actionError}
            </Notice>
          </div>
        ) : null}

        {!canContinue ? (
          <p className="mx-4 mb-3 rounded-xl bg-[#FFF8EC] px-3 py-2 text-[12px] leading-relaxed text-[#8A6A1E] dark:bg-[#C77A0A]/10 dark:text-[#FCD34D]/80 sm:mx-5">
            Report 2 must be approved before record updates can be reviewed.
            Report 3 stays unavailable until its purpose is specified.
          </p>
        ) : null}

        <ActionBar className="mt-auto">
          <OutlineButton onClick={onBack} className="mr-auto">
            <ArrowLeft size={13} aria-hidden />
            Back
          </OutlineButton>
          <InfoNote>Nothing is published automatically.</InfoNote>
          <PrimaryButton onClick={onContinue} disabled={!canContinue} arrow>
            <CheckCheck size={12} aria-hidden />
            Record Updates
            <ArrowRight size={11} aria-hidden />
          </PrimaryButton>
        </ActionBar>
      </StepCard>

      <ReportReviewPanel
        state={state}
        reportKey={reviewKey}
        busy={busy}
        onClose={onCloseReview}
      />
    </>
  );
}
