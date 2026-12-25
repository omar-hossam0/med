"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Check,
  FileText,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";
import type { ConsultationState } from "@/lib/consultation/model";
import {
  ActionBar,
  Chip,
  ConsentCheckbox,
  InfoNote,
  Notice,
  OutlineButton,
  PrimaryButton,
  StepCard,
  StepHeading,
} from "./ui";

const SCOPES = [
  {
    key: "audio" as const,
    type: "audio_recording",
    label: "I consent to audio recording of this consultation.",
  },
  {
    key: "transcription" as const,
    type: "transcription",
    label: "I consent to conversion of the recording to a text transcript.",
  },
  {
    key: "ai" as const,
    type: "ai_assisted_documentation",
    label:
      "I consent to the use of AI to generate clinical reports and update my medical record (with doctor review and approval).",
  },
];

const STATUS_LABEL: Record<
  string,
  { label: string; tone: "green" | "amber" | "red" }
> = {
  granted: { label: "Granted", tone: "green" },
  declined: { label: "Declined", tone: "amber" },
  revoked: { label: "Revoked", tone: "red" },
};

/**
 * Screen 02 — Patient Consent.
 *
 * Each scope is recorded as its own row, so "audio granted, AI declined" is a
 * real state rather than a single boolean. Once recorded, the decision is
 * read-only until it is revoked; the backend refuses a duplicate consent per
 * scope, which is why the form disappears after the first save.
 */
export function ConsentStep({
  state,
  busy,
  actionError,
  onRecord,
  onDecline,
  onRevoke,
  onContinue,
  onBack,
}: {
  state: ConsultationState;
  busy: string | null;
  actionError: string | null;
  onRecord: (decision: {
    audio: boolean;
    transcription: boolean;
    ai: boolean;
  }) => Promise<boolean>;
  onDecline: () => Promise<boolean>;
  onRevoke: (consentId: string) => Promise<boolean>;
  onContinue: (audioGranted?: boolean) => void;
  onBack: () => void;
}) {
  const [decision, setDecision] = useState({
    audio: state.consent.audio,
    transcription: state.consent.transcription,
    ai: state.consent.ai,
  });

  useEffect(() => {
    setDecision(current => ({
      audio: state.consent.rows.some(row => row.consentType === "audio_recording") ? state.consent.audio : current.audio,
      transcription: state.consent.rows.some(row => row.consentType === "transcription") ? state.consent.transcription : current.transcription,
      ai: state.consent.rows.some(row => row.consentType === "ai_assisted_documentation") ? state.consent.ai : current.ai,
    }));
  }, [state.consent.rows, state.consent.audio, state.consent.transcription, state.consent.ai]);

  const recorded = Boolean(state.consent.recordedAt);
  const canContinue = recorded;
  const audioGranted = state.consent.audio;
  const noSelection = !decision.audio && !decision.transcription && !decision.ai;

  return (
    <StepCard>
      <div className="px-4 pt-4 sm:px-5 sm:pt-5">
        <StepHeading
          title="Patient Consent"
          description="Record the patient's decision for audio recording, transcription and AI-assisted documentation. Nothing is pre-selected and declining recording is a valid outcome."
          badge={
            recorded ? (
              <Chip tone="green">
                <Check size={9} strokeWidth={3} aria-hidden />
                Recorded
              </Chip>
            ) : (
              <Chip tone="amber" dot>
                Not recorded
              </Chip>
            )
          }
        />
      </div>

      <div className="grid gap-4 px-4 pb-4 pt-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_190px]">
        <div className="space-y-3.5">
          {recorded ? (
            <ul className="space-y-2">
              {SCOPES.map((scope) => {
                const row = state.consent.rows.find(
                  (item) => item.consentType === scope.type,
                );
                const status = row
                  ? (STATUS_LABEL[row.status] ?? STATUS_LABEL.declined)
                  : null;
                return (
                  <li
                    key={scope.type}
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2.5"
                  >
                    <span className="min-w-0 flex-1 text-[12.5px] font-medium text-foreground">
                      {scope.label}
                    </span>
                    {status ? (
                      <Chip tone={status.tone} dot>
                        {status.label}
                      </Chip>
                    ) : null}
                    {row && row.status === "granted" ? (
                      <button
                        type="button"
                        onClick={() => void onRevoke(row.id)}
                        disabled={busy === "revoke-consent"}
                        className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#C0353B] transition hover:underline disabled:opacity-50 dark:text-[#FFC9D1]"
                      >
                        <ShieldOff size={11} aria-hidden />
                        Revoke
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <>
              {SCOPES.map((scope) => (
                <ConsentCheckbox
                  key={scope.type}
                  checked={decision[scope.key]}
                  disabled={Boolean(busy) || state.consent.rows.some(row => row.consentType === scope.type)}
                  onChange={(next) =>
                    setDecision((current) => ({
                      ...current,
                      [scope.key]: next,
                    }))
                  }
                >
                  {scope.label}
                </ConsentCheckbox>
              ))}

              {state.consent.declined ? (
                <Notice tone="amber" title="Recording declined">
                  The patient declined audio recording. No recording metadata
                  can be registered; you can still author the transcript
                  manually.
                </Notice>
              ) : null}

              {!decision.audio ? (
                <p className="rounded-xl bg-[#F7FCFB] px-3 py-2 text-[12px] leading-relaxed text-foreground-secondary dark:bg-surface-muted/50">
                  Audio recording is unchecked, so the Recording step will be
                  skipped. AI documentation can be consented to separately.
                </p>
              ) : null}
            </>
          )}

          {actionError ? (
            <Notice tone="red" title="Consent was not saved">
              {actionError}
            </Notice>
          ) : null}

          <InfoNote>
            Consent is stored with the consultation, attributed to you and
            visible in the audit trail. Revoking a granted scope is recorded as
            a separate event; the earlier decision is kept.
          </InfoNote>
        </div>

        <div className="hidden place-items-center lg:grid">
          <div className="relative grid h-[132px] w-[132px] place-items-center rounded-full bg-[#EAFBF7] dark:bg-primary/20 dark:bg-primary dark:bg-primary/10">
            <div className="grid h-[86px] w-[86px] place-items-center rounded-full border border-[#CFEFE9]/50 dark:border-primary dark:border-primary/30 bg-surface/60 text-[#0A9189] dark:text-primary-dark">
              <FileText size={34} aria-hidden />
            </div>
            <span className="absolute bottom-2 right-2 grid h-8 w-8 place-items-center rounded-full bg-[#0A9189] text-white ring-4 ring-[var(--background)] dark:bg-primary dark:text-primary-foreground">
              <Check size={16} strokeWidth={3} aria-hidden />
            </span>
            <ShieldCheck
              size={15}
              aria-hidden
              className="absolute -left-1 top-3 text-[#0A9189] dark:text-[#F4F8F5]/40"
            />
          </div>
        </div>
      </div>

      <ActionBar>
        <OutlineButton onClick={onBack} className="mr-auto">
          <ArrowLeft size={13} aria-hidden />
          Back
        </OutlineButton>

        {!recorded ? (
          <>
            <button
              type="button"
              onClick={() => void onDecline()}
              disabled={busy === "consent"}
              className="h-9 rounded-full px-3 text-[12.5px] font-semibold text-[#8A9AAA] transition hover:text-[#C0353B] disabled:opacity-50 dark:text-foreground-secondary dark:hover:text-[#FFC9D1]"
            >
              Record declined consent
            </button>
            <PrimaryButton
              onClick={async () => {
                const saved = await onRecord(decision);
                if (saved) onContinue(decision.audio);
              }}
              disabled={busy === "consent" || noSelection}
              arrow
            >
              {busy === "consent" ? "Saving…" : "Record Consent"}
            </PrimaryButton>
          </>
        ) : (
          <>
            {actionError ? (
              <OutlineButton
                onClick={() => void onRecord(decision)}
                disabled={busy === "consent"}
              >
                {busy === "consent" ? "Saving…" : "Retry recording"}
              </OutlineButton>
            ) : null}
            <PrimaryButton onClick={() => onContinue(state.consent.audio)} disabled={!canContinue} arrow>
              {audioGranted
                ? "Continue to Recording"
                : "Continue to Transcript"}
            </PrimaryButton>
          </>
        )}
      </ActionBar>
    </StepCard>
  );
}
