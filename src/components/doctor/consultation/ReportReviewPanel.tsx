"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Database,
  FileCheck2,
  FileText,
  ShieldCheck,
  UploadCloud,
  X,
} from "lucide-react";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import { useConsultationWorkflow } from "./ConsultationWorkflowProvider";
import type { ConsultationState, ReportKey } from "@/lib/consultation/model";
import { Chip, DemoNote, InfoNote, Notice, OutlineButton, PrimaryButton } from "./ui";

const TITLES: Record<
  ReportKey,
  {
    title: string;
    subtitle: string;
    icon: typeof FileText;
    tone: "teal" | "blue" | "purple";
  }
> = {
  report1: {
    title: "Patient Visit Summary",
    subtitle: "Intended for the patient once approved and published.",
    icon: FileCheck2,
    tone: "teal",
  },
  report2: {
    title: "Structured Clinical Profile",
    subtitle: "Source for Agent 2 record updates. Not patient-facing.",
    icon: Database,
    tone: "blue",
  },
  report3: {
    title: "Medical Report",
    subtitle: "Doctor-facing clinical report. Not patient-facing.",
    icon: FileText,
    tone: "purple",
  },
};

/**
 * Individual report review.
 *
 * Shows the report beside the approved transcript it was generated from, so the
 * doctor can verify claims against the source. Editing is intentionally absent:
 * the API accepts structured JSON content plus a source transcript version, and
 * a plain-text edit cannot be mapped onto that contract honestly.
 */
export function ReportReviewPanel({
  state,
  reportKey,
  busy,
  onClose,
}: {
  state: ConsultationState;
  reportKey: ReportKey | null;
  busy: string | null;
  onClose: () => void;
}) {
  const workflow = useConsultationWorkflow();
  const [error, setError] = useState<string | null>(null);
  const report = reportKey ? state.reports[reportKey] : undefined;
  const meta = reportKey ? TITLES[reportKey] : null;

  // A failure belongs to the report it happened on, not the next one opened.
  useEffect(() => {
    setError(null);
  }, [reportKey]);

  if (!reportKey || !report || !meta) {
    return (
      <DoctorOverlay open={false} onClose={onClose} variant="dialog" title="">
        {null}
      </DoctorOverlay>
    );
  }

  const Icon = meta.icon;
  const reviewed = report.latestReviewDecision !== null;
  const approved = report.latestReviewDecision === "approved";
  const published = report.publicationState === "published";

  const act = async (fn: () => Promise<boolean>) => {
    setError(null);
    const ok = await fn();
    if (ok) onClose();
    else setError(workflow.lastActionError() ?? "The action failed.");
  };

  return (
    <DoctorOverlay
      open
      onClose={onClose}
      variant="dialog"
      size="xl"
      title={meta.title}
      description={meta.subtitle}
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <OutlineButton onClick={onClose} className="mr-auto">
            Close
          </OutlineButton>

          {!reviewed ? (
            <>
              <button
                type="button"
                disabled={busy === "review-report"}
                onClick={() =>
                  report.latestVersionId &&
                  act(() =>
                    workflow.reviewReport(
                      state.consultationId,
                      report.latestVersionId!,
                      "rejected",
                    ),
                  )
                }
                className="h-9 rounded-full px-3 text-[12.5px] font-semibold text-[#C0353B] transition hover:underline disabled:opacity-50 dark:text-[#FFC9D1]"
              >
                Reject
              </button>
              <PrimaryButton
                disabled={!report.latestVersionId || busy === "review-report"}
                onClick={() =>
                  report.latestVersionId &&
                  act(() =>
                    workflow.reviewReport(
                      state.consultationId,
                      report.latestVersionId!,
                      "approved",
                    ),
                  )
                }
              >
                <Check size={13} strokeWidth={3} aria-hidden />
                {busy === "review-report" ? "Saving…" : "Approve Report"}
              </PrimaryButton>
            </>
          ) : (
            <>
              <Chip tone={approved ? "green" : "red"} dot>
                {approved ? "Approved" : "Rejected"}
              </Chip>
              {reportKey === "report1" && approved && !published ? (
                <PrimaryButton
                  disabled={!report.latestVersionId || busy === "publish-report"}
                  onClick={() => {
                    const versionId = report.latestVersionId;
                    if (versionId) void act(() => workflow.publishReport1(state.consultationId, report.id, versionId));
                  }}
                >
                  <UploadCloud size={13} aria-hidden />
                  {busy === "publish-report"
                    ? "Publishing…"
                    : "Publish to Patient"}
                </PrimaryButton>
              ) : null}
            </>
          )}
        </div>
      }
    >
      {error ? (
        <div className="mb-3">
          <Notice tone="red" title="The report action was not saved">
            {error}
          </Notice>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#EAFBF7] dark:bg-primary/20 text-[#0A9189] dark:text-primary-dark">
              <Icon size={15} aria-hidden />
            </span>
            <Chip tone={approved ? "green" : reviewed ? "red" : "amber"} dot>
              {published
                ? "Published"
                : approved
                  ? "Approved"
                  : reviewed
                    ? "Rejected"
                    : "Awaiting review"}
            </Chip>
            <Chip tone="gray">v{report.version || "—"}</Chip>
            <Chip tone="blue">Transcript v{state.transcript.version}</Chip>
          </div>

          <div className="mt-2.5 max-h-[46vh] overflow-y-auto rounded-xl border border-border bg-[#FCFEFD] p-3 dark:bg-surface-muted">
            {report.body ? (
              <div className="space-y-2.5">
                {report.body
                  .split("\n")
                  .filter(Boolean)
                  .map((line, index) => {
                    const isHeading =
                      /^[A-Z][A-Z\s]{3,}$/.test(line.trim()) ||
                      /^(Summary|What we discussed|Your next steps|History|Assessment|Plan|OBSERVATIONS|PLAN|CONDITIONS|ALLERGIES|CURRENT MEDICATIONS|PATIENT|VISIT REASON)$/i.test(
                        line.trim(),
                      );
                    return isHeading ? (
                      <p
                        key={index}
                        className="text-[12px] font-bold uppercase tracking-[0.06em] text-[#0A9189] dark:text-primary-dark"
                      >
                        {line}
                      </p>
                    ) : (
                      <p
                        key={index}
                        className="text-[12px] leading-relaxed text-foreground"
                      >
                        {line}
                      </p>
                    );
                  })}
              </div>
            ) : (
              <Notice tone="gray" title="No content attached">
                This version has no rendered text. The agent created the report
                row without content.
              </Notice>
            )}
          </div>

          <div className="mt-2 flex items-start gap-1.5 rounded-xl bg-[#F7FCFB] dark:bg-surface-muted px-3 py-2">
            <ShieldCheck
              size={11}
              aria-hidden
              className="mt-[1px] shrink-0 text-[#0A9189] dark:text-primary-dark"
            />
            <p className="text-[11.5px] leading-relaxed text-[#8A9AAA] dark:text-foreground-muted">
              {reportKey === "report1"
                ? "Approving keeps this private. Use Publish to Patient to release it."
                : "This report is never shown to the patient."}
            </p>
          </div>
        </div>

        <div className="min-w-0">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-foreground-muted">
            Source transcript · v{state.transcript.version}
          </p>
          <div className="mt-2 max-h-[46vh] space-y-1.5 overflow-y-auto rounded-xl bg-[#F7FCFB] p-2.5 dark:bg-surface-muted">
            {state.transcript.text ? (
              state.transcript.text.split(/\r?\n/).filter(Boolean).map((line, index) => (
                <p
                  key={`${index}-${line}`}
                  className="rounded-lg bg-white/70 px-2.5 py-1.5 text-[12px] leading-relaxed text-[#4A5C6E] dark:bg-surface dark:text-foreground-secondary"
                >
                  {line}
                </p>
              ))
            ) : (
              <p className="text-[12px] text-foreground-muted">
                No transcript text is available for this version.
              </p>
            )}
          </div>
          <DemoNote>
            Compare the draft against this source before approving. AI drafts
            can be incomplete or wrong.
          </DemoNote>
        </div>
      </div>

      {reviewed && !approved ? (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#FBD9DD] bg-[#FFF5F6] px-3 py-2 dark:border-[#FB7185]/35 dark:bg-[#E5484D]/20">
          <X
            size={12}
            aria-hidden
            className="mt-[1px] shrink-0 text-[#C0353B] dark:text-[#FFC9D1]"
          />
          <p className="text-[12px] leading-relaxed text-[#8A3A3F] dark:text-[#FFC9D1]">
            This version was rejected. A new version must be created by the
            agent service; this panel cannot rewrite it.
          </p>
        </div>
      ) : null}
    </DoctorOverlay>
  );
}
