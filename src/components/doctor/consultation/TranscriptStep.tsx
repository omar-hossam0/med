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
import { useBeforeUnload } from "@/lib/hooks/useBeforeUnload";
import { useConsultationWorkflow } from "./ConsultationWorkflowProvider";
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
 * Phase 2 — Transcript review and approval.
 *
 * The doctor writes, pastes or edits the transcript; whether speech-to-text is
 * available is read from the server snapshot (`gates.canTranscribe`). Every
 * save creates a version; approval freezes that version and is the only way the
 * Reports phase becomes reachable. Editing an approved transcript creates a new
 * version instead of rewriting the approved one.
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
  const workflow = useConsultationWorkflow();
  const consultationId = state.consultationId;
  const savedText = state.transcript.text;
  const [draft, setDraft] = useState(
    () => workflow.getTranscriptDraft(consultationId) ?? savedText,
  );
  const [editing, setEditing] = useState(state.transcript.latestVersionId !== state.transcript.approvedVersionId || !state.transcript.approvedVersionId);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Moving to another consultation must never show the previous patient's draft.
  useEffect(() => {
    setDraft(workflow.getTranscriptDraft(consultationId) ?? state.transcript.text);
    setEditing(state.transcript.latestVersionId !== state.transcript.approvedVersionId || !state.transcript.approvedVersionId);
    setConfirmOpen(false);
    // Only re-read when the consultation changes; edits stay in local state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consultationId]);

  // Approval freezes the version, so the editor closes.
  useEffect(() => {
    if (state.transcript.approvedVersionId && state.transcript.latestVersionId === state.transcript.approvedVersionId) setEditing(false);
  }, [state.transcript.approvedVersionId, state.transcript.latestVersionId, consultationId]);

  const approved = Boolean(state.transcript.latestVersionId && state.transcript.latestVersionId === state.transcript.approvedVersionId);
  const dirty = draft.trim() !== savedText.trim();
  const empty = draft.trim().length === 0;
  const canApprove =
    Boolean(state.transcript.latestVersionId) && !dirty && !empty && !approved;

  // The draft survives in-app navigation (kept in memory by the workflow
  // provider); a refresh or tab close is the one action that discards it.
  useBeforeUnload(dirty);

  const updateDraft = (value: string) => {
    setDraft(value);
    workflow.setTranscriptDraft(consultationId, value);
  };

  const save = async () => {
    const ok = await onSave(draft);
    if (ok) workflow.clearTranscriptDraft(consultationId);
  };

  return (
    <>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_270px]">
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
                onChange={(event) => updateDraft(event.target.value)}
                rows={16}
                aria-label="Consultation transcript"
                placeholder="Doctor: …&#10;Patient: …"
                className="w-full resize-y rounded-2xl border border-border bg-input-background px-3 py-2.5 text-[12.5px] leading-relaxed text-foreground outline-none transition placeholder:text-foreground-secondary focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            )}

            {editing && state.demoInput?.manualTranscript ? (
              <div className="mt-2">
                <OutlineButton onClick={() => {
                  if (!dirty || window.confirm("Replace the unsaved text with the approved fictional transcript?")) {
                    updateDraft(state.demoInput!.speechCorrection ?? state.demoInput!.manualTranscript);
                  }
                }}>{state.demoInput.speechCorrection ? "Use approved fictional correction" : "Use approved fictional transcript"}</OutlineButton>
                <p className="mt-1 text-xs text-foreground-secondary">Colab accepts this approved fictional example for report generation. The short audio phrase alone may not contain enough information to create both drafts.</p>
              </div>
            ) : null}
            {empty ? (
              <p className="mt-2 text-[12px] text-foreground-secondary">
                Write or paste the transcript, then save a version before approving.
              </p>
            ) : null}

            {dirty ? (
              <p className="mt-2 flex items-center gap-1.5 text-[12px] font-semibold text-[#C77A0A] dark:text-[#FCD34D]">
                <span
                  aria-hidden
                  className="h-1.5 w-1.5 rounded-full bg-[#E0A106]"
                />
                Unsaved changes — kept while this session stays open; save a
                version to store them.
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
                {state.gates.canTranscribe
                  ? "Speech-to-text is enabled for this deployment: a consented recording can be transcribed on the server, and the draft still needs your review here."
                  : "You can manually enter or correct the draft here. Saved text is attributed to you; a recording-derived draft retains its source."}
              </InfoNote>
            </div>
          </div>

          <ActionBar className="mt-auto">
            <OutlineButton onClick={onBack} className="mr-auto">
              <ArrowLeft size={13} aria-hidden />
              Back
            </OutlineButton>
            <SecondaryButton
              onClick={() => void save()}
              disabled={empty || !dirty || busy === "transcript"}
            >
              {busy === "transcript" ? "Saving…" : "Save Version"}
            </SecondaryButton>
            {approved ? (
              <PrimaryButton onClick={onContinue} disabled={dirty} arrow>
                Continue to Reports
              </PrimaryButton>
            ) : (
              <PrimaryButton
                onClick={() => setConfirmOpen(true)}
                disabled={!canApprove || Boolean(busy)}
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
              {state.transcript.versions.length === 0 ? (
                <p className="mt-1 text-[11.5px] leading-relaxed text-foreground-secondary">
                  No version yet
                  {state.recording.seconds > 0
                    ? ` · ${Math.max(1, Math.round(state.recording.seconds / 60))} min of audio metadata`
                    : ""}
                </p>
              ) : (
                <ul className="mt-1.5 space-y-1">
                  {[...state.transcript.versions].reverse().map((version) => (
                    <li key={version.id} className="flex items-center gap-2 text-[11.5px]">
                      <span className="font-semibold text-foreground">v{version.versionNumber}</span>
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-[1px] text-[10px] font-semibold",
                          version.decision === "approved"
                            ? "bg-[#E7FBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]"
                            : version.decision === "rejected"
                              ? "bg-[#FDECEF] text-[#C0353B] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1]"
                              : "bg-[#FFF6E5] text-[#8A5A06] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]",
                        )}
                      >
                        {version.decision ?? "draft"}
                      </span>
                      {version.isDoctorEdited ? (
                        <span className="text-foreground-secondary">edited</span>
                      ) : null}
                      <span className="ml-auto text-foreground-secondary">
                        {version.createdAt ? new Date(version.createdAt).toLocaleDateString() : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </StepCard>

          {approved ? (
            <StepCard className="p-4">
              <p className="text-[12px] font-semibold text-foreground">
                Need to change something?
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-foreground-secondary">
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
                if (ok) {
                  workflow.clearTranscriptDraft(consultationId);
                  setConfirmOpen(false);
                }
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
          <p className="rounded-xl bg-[#F7FCFB] px-3 py-2 text-[12px] leading-relaxed text-foreground-secondary dark:bg-surface-muted">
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
            : "text-[12px] leading-relaxed text-foreground-secondary"
        }
      >
        {children}
      </span>
    </li>
  );
}
