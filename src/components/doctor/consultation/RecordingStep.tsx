"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, FileAudio, Mic } from "lucide-react";
import { useUnsavedWork } from "@/components/doctor/UnsavedWorkGuard";
import type { ConsultationState } from "@/lib/consultation/model";
import { useConsultationWorkflow } from "./ConsultationWorkflowProvider";
import { ActionBar, Chip, Notice, OutlineButton, PrimaryButton, StepCard, StepHeading } from "./ui";

const FIXTURE_DIGEST = "637ea3c79ebd1f611c6782d9985db175c068d110798b040bb89759bc3e2b56bf";

export function RecordingStep({ state, busy, actionError, onContinue, onBack }: {
  state: ConsultationState; busy: string | null; actionError: string | null;
  onContinue: () => void; onBack: () => void;
}) {
  const workflow = useConsultationWorkflow();
  const id = state.consultationId;
  const [file, setFile] = useState<File | null>(() => workflow.getAudioDraft(id));
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const recording = state.recording;
  const succeeded = recording.transcriptionStatus === "succeeded";
  const allowed = state.gates.syntheticTransferEnabled && state.consent.audio && state.consent.transcription && !state.transcript.id;
  const uploaded = recording.transferStatus === "uploaded";
  useUnsavedWork(Boolean(file), "An approved audio fixture is selected and has not been uploaded. It is held in memory for up to 15 minutes.");
  useEffect(() => {
    if (!file) return;
    const timer = window.setInterval(() => { if (!workflow.getAudioDraft(id)) setFile(null); }, 1000);
    return () => window.clearInterval(timer);
  }, [file, id, workflow.getAudioDraft]);
  const discard = () => { workflow.setAudioDraft(id, null); setFile(null); };
  const select = async (candidate?: File) => {
    setError(null);
    discard();
    if (!candidate) return;
    setChecking(true);
    try {
      if (candidate.size !== 99244) throw Error("Choose the approved synthetic WAV fixture.");
      const digest = await crypto.subtle.digest("SHA-256", await candidate.arrayBuffer());
      if (Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("") !== FIXTURE_DIGEST) throw Error("This file does not match the approved synthetic fixture.");
      workflow.setAudioDraft(id, candidate);
      setFile(candidate);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The file could not be verified."); }
    finally { setChecking(false); }
  };
  const upload = async (selected?: File) => {
    setError(null);
    if (await workflow.uploadFixture(id, selected)) discard();
  };
  return <StepCard className="flex flex-col">
    <div className="px-4 pt-4 sm:px-5">
      <StepHeading title="Consultation Recording" description="Speech-to-text uses the approved fictional WAV fixture. Manual transcript editing is also available." badge={<Chip tone={succeeded ? "green" : uploaded ? "teal" : "gray"} dot>{succeeded ? "Draft transcript ready" : uploaded ? "Audio uploaded" : "Audio input"}</Chip>} />
    </div>
    <div className="space-y-3 px-4 py-4 sm:px-5">
      {!state.consent.audio || !state.consent.transcription ? <Notice tone="amber" title="Audio or transcription consent is declined or unavailable">Use the manual transcript. Both separate consents are required for the audio fixture.</Notice> : !state.gates.syntheticTransferEnabled ? <Notice tone="amber" title="Audio transfer disabled">The current deployment does not accept audio. Use the manual transcript path.</Notice> : null}
      {succeeded ? <Notice tone="teal" title="Transcription completed">The audio bytes have been discarded. Review and approve the saved draft transcript before requesting reports.</Notice> : null}
      {recording.id && !succeeded && <div className="rounded-xl border border-border bg-surface p-3 text-sm text-foreground-secondary">
        <p>Transfer: {recording.transferStatus ?? "pending"} · Transcription: {recording.transcriptionStatus ?? "idle"}</p>
        {recording.retentionExpiresAt && <p className="mt-1">Expires {new Date(recording.retentionExpiresAt).toLocaleString()}</p>}
        {(recording.transferErrorCode || recording.transcriptionErrorCode) && <p role="alert" className="mt-1">{recording.transcriptionErrorCode ?? recording.transferErrorCode}</p>}
      </div>}
      {allowed && !succeeded && <div className="rounded-2xl border border-border bg-surface-subtle p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-foreground"><FileAudio size={18} /> Approved synthetic audio</div>
        <p className="mt-2 text-sm text-foreground-secondary">Use the supplied fictional WAV or select the same fixture from your computer. Arbitrary recordings are unavailable in this demonstration. Uploaded bytes are held privately for up to 15 minutes.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <PrimaryButton disabled={Boolean(busy) || checking} onClick={() => void upload()}>Use approved fixture</PrimaryButton>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-foreground-secondary">Choose approved WAV<input className="medora-field max-w-full rounded-lg p-2 text-foreground" type="file" accept="audio/wav,.wav" disabled={Boolean(busy) || checking} onChange={event => void select(event.target.files?.[0])} /></label>
        </div>
        {file && <div className="mt-2 flex flex-wrap items-center gap-2"><p className="break-all text-xs text-foreground">{file.name}</p><PrimaryButton disabled={Boolean(busy)} onClick={() => void upload(file)}>Upload selected fixture</PrimaryButton><OutlineButton onClick={discard}>Discard</OutlineButton></div>}
        {state.gates.canTranscribe && recording.id && <div className="mt-3"><PrimaryButton disabled={Boolean(busy)} onClick={() => void workflow.transcribeFixture(id, recording.id!)}>{busy === "transcription" ? "Transcribing…" : "Transcribe uploaded audio"}</PrimaryButton></div>}
      </div>}
      {error || actionError ? <Notice tone="red" title="Audio action could not be completed">{error ?? actionError}</Notice> : null}
    </div>
    <ActionBar className="mt-auto"><OutlineButton onClick={onBack} className="mr-auto"><ArrowLeft size={13} /> Back to consent</OutlineButton><PrimaryButton onClick={onContinue} disabled={Boolean(busy)} arrow><Mic size={13} /> {succeeded ? "Review transcript" : "Write manual transcript"}</PrimaryButton></ActionBar>
  </StepCard>;
}
