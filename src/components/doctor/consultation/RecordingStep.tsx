"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  Check,
  FileText,
  Heart,
  Loader2,
  Mic,
  Pause,
  Play,
  Square,
} from "lucide-react";
import { useAudioRecorder } from "@/lib/audio/useAudioRecorder";
import { useUnsavedWork } from "@/components/doctor/UnsavedWorkGuard";
import type { ConsultationState } from "@/lib/consultation/model";
import { AudioWaveform } from "./AudioWaveform";
import {
  ActionBar,
  Chip,
  InfoNote,
  Notice,
  OutlineButton,
  PrimaryButton,
  SecondaryButton,
  DangerButton,
  StepCard,
  StepHeading,
} from "./ui";

export function formatDuration(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h, m, s].map((value) => String(value).padStart(2, "0")).join(":");
}

function ageFrom(dateOfBirth: string | null): number | null {
  if (!dateOfBirth) return null;
  const [year, month, day] = dateOfBirth.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - year;
  if (
    now.getUTCMonth() + 1 < month ||
    (now.getUTCMonth() + 1 === month && now.getUTCDate() < day)
  ) {
    age -= 1;
  }
  return age >= 0 && age <= 130 ? age : null;
}

/**
 * Phase 1 — Consultation Recording.
 *
 * The microphone is real: `useAudioRecorder` opens it, the waveform is driven
 * by measured RMS, and stopping produces an in-memory blob. This client flow
 * registers recording METADATA against the consultation (provider, MIME type,
 * size, duration); the captured audio stays in this browser tab. Whether the
 * deployment can accept a recording for transcription is read from the server
 * snapshot (`gates.canTranscribe` / `recording.transferStatus`) and stated
 * exactly — never simulated.
 */
export function RecordingStep({
  state,
  busy,
  actionError,
  onRegister,
  onContinue,
  onBack,
  onViewProfile,
}: {
  state: ConsultationState;
  busy: string | null;
  actionError: string | null;
  onRegister: (metadata: {
    storageProvider: string;
    storageKey: string;
    mimeType: string;
    sizeBytes?: number;
    durationSeconds?: number;
    recordedStartedAt?: string;
    recordedEndedAt?: string;
  }) => Promise<boolean>;
  onContinue: () => void;
  onBack: () => void;
  onViewProfile: () => void;
}) {
  const recorder = useAudioRecorder();
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const registered = state.recording.status === "registered";
  const active = recorder.status === "recording";
  const paused = recorder.status === "paused";
  const stopped = recorder.status === "stopped";
  const requesting = recorder.status === "requesting";
  const blocked = ["denied", "unavailable", "unsupported", "error"].includes(
    recorder.status,
  );
  const age = ageFrom(state.patient.dateOfBirth);

  useEffect(() => {
    if (active && !startedAt) setStartedAt(new Date().toISOString());
  }, [active, startedAt]);

  // Unsaved audio is real clinical work: warn before leaving the page, closing
  // the tab, or navigating anywhere inside the doctor portal.
  const hasUnsavedAudio = (active || paused || stopped) && !saved && !registered;
  useUnsavedWork(
    hasUnsavedAudio,
    "You have a recording that has not been saved. Leaving this page will discard the audio captured in this tab.",
  );

  const save = async () => {
    const ok = await onRegister({
      storageProvider: "browser_memory",
      storageKey: `local:${state.consultationId}:${Date.now()}`,
      mimeType: recorder.mimeType ?? "audio/webm",
      sizeBytes: recorder.blob?.size,
      durationSeconds: Math.max(1, recorder.seconds),
      recordedStartedAt: startedAt ?? undefined,
      recordedEndedAt: new Date().toISOString(),
    });
    if (ok) setSaved(true);
  };

  if (!state.consent.audio) {
    return (
      <StepCard className="p-6 sm:p-8">
        <div className="mx-auto flex max-w-[520px] flex-col items-center text-center">
          <span className="grid h-[64px] w-[64px] place-items-center rounded-full bg-[#F1F6F6] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary">
            <Mic size={26} aria-hidden />
          </span>
          <h2 className="mt-3 text-[16px] font-bold text-foreground">
            Audio recording was not consented
          </h2>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-foreground-secondary">
            No recording can be captured for this consultation. You can still author the transcript
            manually — the transcript is reviewed and approved by you before reports are generated.
          </p>
          <div className="mt-3 w-full rounded-xl border border-border bg-surface-muted/40 px-3 py-2.5 text-left text-[12px] leading-relaxed text-foreground-secondary">
            <p className="font-semibold text-foreground">Transcription status</p>
            <p className="mt-0.5">
              {state.gates.canTranscribe
                ? "Speech-to-text is enabled for this deployment, but no recording was consented for this visit."
                : "Speech-to-text is not enabled in this deployment. The transcript is written or pasted by you."}
            </p>
          </div>
        </div>
        <ActionBar className="mt-4">
          <OutlineButton onClick={onBack} className="mr-auto">
            <ArrowLeft size={13} aria-hidden />
            Back to consent
          </OutlineButton>
          <PrimaryButton onClick={onContinue} arrow>
            Write the transcript
          </PrimaryButton>
        </ActionBar>
      </StepCard>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_290px]">
      <StepCard className="flex flex-col">
        <div className="px-4 pt-4 sm:px-5">
          <StepHeading
            title="Consultation Recording"
            description="Audio is captured in this browser tab. Saving stores the recording metadata on the consultation; the captured audio stays in this tab."
            badge={
              active ? (
                <Chip tone="red" dot>
                  Live
                </Chip>
              ) : registered || saved ? (
                <Chip tone="green">
                  <Check size={9} strokeWidth={3} aria-hidden />
                  Metadata saved
                </Chip>
              ) : paused ? (
                <Chip tone="amber">Paused</Chip>
              ) : stopped ? (
                <Chip tone="amber">Not saved</Chip>
              ) : (
                <Chip tone="gray">Ready</Chip>
              )
            }
          />
        </div>

        <div className="px-4 pb-4 pt-3.5 sm:px-5">
          {registered ? (
            <Notice tone="teal" title="Recording metadata is stored">
              {state.recording.seconds > 0
                ? `${formatDuration(state.recording.seconds)} · `
                : ""}
              {state.recording.mimeType ?? "audio"} · registered{" "}
              {state.recording.createdAt
                ? new Date(state.recording.createdAt).toLocaleString()
                : "just now"}
              . The audio file itself is not stored by this system.
            </Notice>
          ) : (
            <>
              <div className="rounded-2xl bg-[#F2FBF9] px-4 py-4 dark:bg-primary/10">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={
                      active
                        ? "inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#E5484D] dark:text-[#FFC9D1]"
                        : paused
                          ? "inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#C77A0A] dark:text-[#FCD34D]"
                          : "inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-primary"
                    }
                  >
                    <span
                      aria-hidden
                      className={
                        active
                          ? "h-2 w-2 animate-pulse rounded-full bg-[#E5484D]"
                          : paused
                            ? "h-2 w-2 rounded-full bg-[#C77A0A]"
                            : "h-2 w-2 rounded-full bg-primary"
                      }
                    />
                    {active
                      ? "Recording…"
                      : paused
                        ? "Paused"
                        : stopped
                          ? "Stopped — not saved"
                          : "Ready to record"}
                  </span>
                  <span className="text-[12px] text-foreground-muted">
                    {recorder.deviceLabel ??
                      (requesting
                        ? "Requesting microphone…"
                        : "Microphone not opened")}
                  </span>
                </div>

                <AudioWaveform levelsRef={recorder.levelsRef} active={active} />

                <p className="mt-3 text-center text-[19px] font-bold tabular-nums tracking-[0.04em] text-foreground">
                  {formatDuration(recorder.seconds)}
                </p>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                {recorder.status === "idle" || stopped ? (
                  <PrimaryButton
                    onClick={() => {
                      if (
                        hasUnsavedAudio &&
                        !window.confirm(
                          "Discard the unsaved recording and start a new one?",
                        )
                      ) {
                        return;
                      }
                      void recorder.start();
                    }}
                    size="lg"
                    disabled={requesting}
                  >
                    {requesting ? (
                      <Loader2 size={14} className="animate-spin" aria-hidden />
                    ) : (
                      <Mic size={14} aria-hidden />
                    )}
                    {stopped ? "Record again" : "Start Recording"}
                  </PrimaryButton>
                ) : null}
                {active ? (
                  <SecondaryButton onClick={recorder.pause} size="lg">
                    <Pause size={14} aria-hidden />
                    Pause
                  </SecondaryButton>
                ) : null}
                {paused ? (
                  <SecondaryButton onClick={recorder.resume} size="lg">
                    <Play size={14} aria-hidden />
                    Resume
                  </SecondaryButton>
                ) : null}
                {active || paused ? (
                  <DangerButton onClick={recorder.stop} size="lg">
                    <Square size={13} aria-hidden />
                    Stop
                  </DangerButton>
                ) : null}
                {stopped ? (
                  <PrimaryButton
                    onClick={() => void save()}
                    disabled={busy === "recording"}
                    size="lg"
                  >
                    {busy === "recording"
                      ? "Saving…"
                      : "Save recording metadata"}
                  </PrimaryButton>
                ) : null}
              </div>

              {recorder.error ? (
                <div className="mt-3">
                  <Notice tone="red" title={recorder.error.title}>
                    {recorder.error.detail}
                  </Notice>
                </div>
              ) : null}

              {blocked ? (
                <p className="mt-2 text-center text-[12px] text-foreground-muted">
                  You can still author the transcript manually.
                </p>
              ) : null}

              {actionError ? (
                <div className="mt-3">
                  <Notice tone="red" title="Metadata was not saved">
                    {actionError} The captured audio is still in this tab, so
                    you can retry saving it.
                  </Notice>
                </div>
              ) : null}

              <div className="mt-3 space-y-2">
                <InfoNote>
                  Audio never leaves this tab. Saving registers provider, MIME
                  type, size and duration so the consultation records that a
                  recording exists; an unsaved recording is discarded on reload.
                </InfoNote>
                <InfoNote>
                  {state.gates.canTranscribe
                    ? "Speech-to-text is enabled for this deployment: the server accepts a recording transfer after consent and uploads it for transcription."
                    : "Speech-to-text is not enabled in this deployment, so the transcript is written or pasted by you in the next phase."}
                </InfoNote>
              </div>
            </>
          )}
        </div>

        <ActionBar className="mt-auto">
          <OutlineButton onClick={onBack} className="mr-auto">
            <ArrowLeft size={13} aria-hidden />
            Back to consent
          </OutlineButton>
          <PrimaryButton onClick={onContinue} disabled={active || paused} arrow>
            Continue to Transcript
          </PrimaryButton>
        </ActionBar>
      </StepCard>

      <StepCard className="h-fit p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[13.5px] font-bold text-foreground">
            Patient Snapshot
          </h3>
          <button
            type="button"
            onClick={onViewProfile}
            className="text-[12px] font-semibold text-primary transition hover:text-primary-dark"
          >
            View profile
          </button>
        </div>

        <ul className="mt-3 space-y-3">
          <SnapshotRow
            icon={Heart}
            label="Patient"
            value={`${state.patientName}${age !== null ? ` · ${age}y` : ""}${
              state.patient.gender ? ` · ${state.patient.gender}` : ""
            }`}
          />
          <SnapshotRow
            icon={AlertTriangle}
            label="Active allergies"
            value={state.patient.allergies.join(", ") || "None recorded"}
          />
          <SnapshotRow
            icon={CalendarDays}
            label="Visit reason"
            value={state.reason}
          />
          <SnapshotRow
            icon={FileText}
            label="Transcript"
            value={
              state.transcript.id
                ? `v${state.transcript.version} · ${state.transcript.status}`
                : "Not created"
            }
          />
        </ul>

        <div className="mt-3 rounded-xl bg-[#F7FCFB] px-3 py-2 dark:bg-surface-elevated/30">
          <p className="text-[11.5px] leading-relaxed text-foreground-muted">
            Read-only snapshot from the consultation record. Opening the full
            profile does not change this consultation.
          </p>
        </div>
      </StepCard>
    </div>
  );
}

function SnapshotRow({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Heart;
  label: string;
  value: string;
}) {
  return (
    <li className="flex items-start gap-2.5">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#EAFBF7] dark:bg-primary/20 dark:bg-primary dark:bg-primary/10 text-[#0A9189] dark:text-primary-dark">
        <Icon size={13} aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-[12px] font-semibold text-foreground">
          {label}
        </span>
        <span className="mt-0.5 block text-[12px] leading-snug text-foreground-secondary">
          {value}
        </span>
      </span>
    </li>
  );
}
