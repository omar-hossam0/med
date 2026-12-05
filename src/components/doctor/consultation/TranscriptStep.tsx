"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  FileText,
  Pencil,
  ShieldCheck,
} from "lucide-react";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import type { ConsultationState } from "@/lib/consultation/model";
import { cn } from "@/lib/cn";
import {
  ActionBar,
  Chip,
  InfoNote,
  Notice,
  OutlineButton,
  PrimaryButton,
  SecondaryButton,
  StepCard,
  StepHeading,
} from "./ui";

/**
 * Screen 04 — Transcript authoring and approval.
 *
 * Speech-to-text is not connected, so the doctor writes or pastes the
 * transcript. It is stored as a version; approval freezes that version and is
 * the only way the Reports step becomes reachable. Editing an approved
 * transcript creates a new version instead of rewriting the approved one.
 */
export function TranscriptStep({
  state,
  busy,
  actionError,
  onSave,
  onApprove,
  onBack,
  onContinue,
}: {
  state: ConsultationState;
  busy: string | null;
  actionError: string | null;
  onSave: (text: string) => Promise<boolean>;
  onApprove: (versionId: string) => Promise<boolean>;
  onBack: () => void;
  onContinue: () => void;
}) {
  const [draft, setDraft] = useState(state.transcript.text);
  const [editing, setEditing] = useState(!state.transcript.approvedVersionId);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    setDraft(state.transcript.text);
    setEditing(!state.transcript.approvedVersionId);
  }, [state.transcript.text, state.transcript.approvedVersionId]);

  const approved = state.transcript.status === "approved";
  const dirty = draft.trim() !== state.transcript.text.trim();
  const empty = draft.trim().length === 0;
  const canApprove =
    Boolean(state.transcript.latestVersionId) && !dirty && !empty && !approved;

  return (
    <>
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_270px]">
        <StepCard className="flex flex-col">
          <div className="px-4 pt-4 sm:px-5">
            <StepHeading
              title="Consultation Transcript"
              description="Write the transcript, save it as a version, then approve that version. Approval is what unlocks the Reports step."
              badge={
                approved ? (
                  <Chip tone="green">
                    <Check size={9} strokeWidth={3} aria-hidden />
                    Approved · v{state.transcript.version}
                  </Chip>
                ) : (
                  <Chip tone="amber" dot>
                    {state.transcript.id
                      ? `Draft · v${state.transcript.version}`
                      : "Not created"}
                  </Chip>
                )
              }
              action={
                approved && !editing ? (
                  <OutlineButton size="sm" onClick={() => setEditing(true)}>
                    <Pencil size={11} aria-hidden />
                    New version
                  </OutlineButton>
                ) : null
              }
            />
          </div>

          <div className="px-4 pb-4 pt-3 sm:px-5">
            {approved && !editing ? (
              <div className="max-h-[420px] overflow-y-auto rounded-2xl bg-surface/50 p-3 dark:bg-surface-elevated/30">
                <p className="whitespace-pre-line text-[12.5px] leading-relaxed text-foreground">
                  {state.transcript.text}
                </p>
              </div>
            ) : (
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                rows={16}
                aria-label="Consultation transcript"
                placeholder="Doctor: …&#10;Patient: …"
                className="w-full resize-y rounded-2xl border border-border bg-input-background px-3 py-2.5 text-[12.5px] leading-relaxed text-foreground outline-none transition placeholder:text-foreground-muted focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            )}

            {dirty ? (
              <p className="mt-2 flex items-center gap-1.5 text-[12px] font-semibold text-[#C77A0A] dark:text-[#FCD34D]">
                <span
                  aria-hidden
                  className="h-1.5 w-1.5 rounded-full bg-[#E0A106]"
                />
                Unsaved changes — save a version before approving.
              </p>
            ) : null}

            {actionError ? (
              <div className="mt-2">
                <Notice tone="red" title="The transcript was not saved">
                  {actionError}
                </Notice>
              </div>
            ) : null}

            <div className="mt-3">
              <InfoNote>
                Speech-to-text is not connected. This text is stored verbatim as
                a transcript version attributed to you; no model was used to
                produce it.
              </InfoNote>
            </div>
          </div>

          <ActionBar className="mt-auto">
            <OutlineButton onClick={onBack} className="mr-auto">
              <ArrowLeft size={13} aria-hidden />
              Back
            </OutlineButton>
            <SecondaryButton
              onClick={() => void onSave(draft)}
              disabled={empty || !dirty || busy === "transcript"}
            >
              {busy === "transcript" ? "Saving…" : "Save Version"}
            </SecondaryButton>
            {approved ? (
              <PrimaryButton onClick={onContinue} arrow>
                Continue to Reports
              </PrimaryButton>
            ) : (
              <PrimaryButton
                onClick={() => setConfirmOpen(true)}
                disabled={!canApprove}
                arrow
              >
                Approve Transcript
              </PrimaryButton>
            )}
          </ActionBar>
        </StepCard>

        <div className="space-y-3">
          <StepCard className="p-4">
            <h3 className="text-[13.5px] font-bold text-foreground">
              Transcript Status
            </h3>
            <div className="mt-2">
              {approved ? (
                <Chip tone="green">
                  <Check size={9} strokeWidth={3} aria-hidden />
                  Approved
                </Chip>
              ) : (
                <Chip tone="amber" dot>
                  Draft
                </Chip>
              )}
            </div>

            <ul className="mt-3.5 space-y-2.5">
              <ChecklistItem done={Boolean(state.transcript.id)}>
                Transcript saved as a version.
              </ChecklistItem>
              <ChecklistItem
                done={!dirty && !empty && Boolean(state.transcript.id)}
              >
                No unsaved changes.
              </ChecklistItem>
              <ChecklistItem done={approved}>Approved by you.</ChecklistItem>
            </ul>

            <div className="mt-3.5 rounded-xl bg-[#F7FCFB] px-3 py-2 dark:bg-surface-elevated/30">
              <p className="flex items-center gap-1.5 text-[12px] font-semibold text-foreground">
                <ShieldCheck size={11} aria-hidden className="text-primary" />
                Version history
              </p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-foreground-muted">
                {state.transcript.id
                  ? `v${state.transcript.version} · ${approved ? "approved" : "draft"}`
                  : "No version yet"}
                {state.recording.seconds > 0
                  ? ` · ${Math.max(1, Math.round(state.recording.seconds / 60))} min of audio metadata`
                  : ""}
              </p>
            </div>
          </StepCard>

          {approved ? (
            <StepCard className="p-4">
              <p className="text-[12px] font-semibold text-foreground">
                Need to change something?
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-foreground-muted">
                Saving an edit creates a new version. The approved version is
                never rewritten, and any report already generated stays linked
                to the version it came from.
              </p>
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="mt-2 inline-flex items-center gap-1 text-[12px] font-semibold text-primary transition hover:text-primary-dark"
              >
                <Pencil size={10} aria-hidden />
                Create a new version
              </button>
            </StepCard>
          ) : null}
        </div>
      </div>

      <DoctorOverlay
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        variant="dialog"
        title="Approve this transcript?"
        description="The approved version becomes the only transcript Agent 1 may use when report generation is enabled."
        footer={
          <div className="flex flex-col gap-2 sm:flex-row">
            <OutlineButton
              onClick={() => setConfirmOpen(false)}
              className="h-10 flex-1"
            >
              Cancel
            </OutlineButton>
            <PrimaryButton
              className="h-10 flex-1"
              disabled={!canApprove || busy === "approve-transcript"}
              onClick={async () => {
                const versionId = state.transcript.latestVersionId;
                if (!versionId) return;
                const ok = await onApprove(versionId);
                if (ok) setConfirmOpen(false);
              }}
            >
              <CheckCircle2 size={13} aria-hidden />
              {busy === "approve-transcript"
                ? "Approving…"
                : "Approve Transcript"}
            </PrimaryButton>
          </div>
        }
      >
        <div className="space-y-2.5">
          <p className="text-[12px] leading-relaxed text-foreground-secondary">
            You are approving{" "}
            <span className="font-semibold text-foreground">
              v{state.transcript.version}
            </span>
            . Clinical accuracy is your responsibility.
          </p>
          <p className="rounded-xl bg-[#F7FCFB] px-3 py-2 text-[12px] leading-relaxed text-foreground-muted dark:bg-surface-muted">
            Approving publishes nothing to the patient. Reports are reviewed and
            published separately.
          </p>
        </div>
      </DoctorOverlay>
    </>
  );
}

function ChecklistItem({
  done,
  children,
}: {
  done: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-start gap-2">
      <span
        className={cn(
          "mt-[1px] grid h-4 w-4 shrink-0 place-items-center rounded-full",
          done
            ? "bg-[#EAFBF7] dark:bg-primary/20 text-[#0A9189] dark:text-primary-dark"
            : "border border-[#DDE9E8] text-transparent",
        )}
      >
        <Check size={10} strokeWidth={3} aria-hidden />
      </span>
      <span
        className={
          done
            ? "text-[12px] leading-relaxed text-foreground-secondary"
            : "text-[12px] leading-relaxed text-foreground-muted"
        }
      >
        {children}
      </span>
    </li>
  );
}
