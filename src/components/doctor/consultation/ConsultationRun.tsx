"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Info, Loader2, PlayCircle } from "lucide-react";
import {
  doctorApi,
  messageFor,
  type ApiConsultationSummary,
} from "@/lib/api/doctor";
import { resumeStep, unlockedSteps } from "@/lib/consultation/server";
import type { ReportKey, StepKey } from "@/lib/consultation/model";
import { ConsultationStepper, PatientContextHeader } from "./ConsultationShell";
import { useConsultationWorkflow } from "./ConsultationWorkflowProvider";
import { useUnsavedWorkGuard } from "@/components/doctor/UnsavedWorkGuard";
import { useVisibleInterval } from "@/lib/hooks/useVisibleInterval";
import { ConsentStep } from "./ConsentStep";
import { RecordingStep } from "./RecordingStep";
import { TranscriptStep } from "./TranscriptStep";
import { ReportsStep } from "./ReportsStep";
import { RecordUpdatesStep } from "./RecordUpdatesStep";
import { FollowUpStep } from "./FollowUpStep";
import { CompletedStep } from "./CompletedStep";
import { Notice, OutlineButton, PrimaryButton, StepCard } from "./ui";

/**
 * The consultation runner.
 *
 * The appointment id is the entry point; the consultation is resolved from the
 * server, and every step is gated by the server snapshot rather than a local
 * flag. A hand-typed `?step=reports` cannot skip consent or transcript
 * approval.
 */
export function ConsultationRun({
  appointmentId,
  requestedStep,
}: {
  appointmentId: string;
  requestedStep: string | null;
}) {
  const router = useRouter();
  const workflow = useConsultationWorkflow();
  const { confirmLeave } = useUnsavedWorkGuard();
  const [consultation, setConsultation] =
    useState<ApiConsultationSummary | null>(null);
  const [lookup, setLookup] = useState<
    "loading" | "ready" | "missing" | "error"
  >("loading");
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [reviewKey, setReviewKey] = useState<ReportKey | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const resolveConsultation = useCallback(async () => {
    setLookup("loading");
    try {
      const payload = await doctorApi.listConsultations({ appointmentId });
      const found = payload.consultations[0] ?? null;
      setConsultation(found);
      setLookup(found ? "ready" : "missing");
      if (found) await workflow.reload(found.id);
    } catch (err) {
      setLookupError(messageFor(err, "The consultation could not be loaded."));
      setLookup("error");
    }
  }, [appointmentId, workflow]);

  useEffect(() => {
    void resolveConsultation();
    // Resolve once per appointment; `workflow.ensure` is idempotent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appointmentId]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const consultationId = consultation?.id ?? "";
  const state = consultationId ? workflow.stateFor(consultationId) : null;
  const status = consultationId ? workflow.statusFor(consultationId) : "idle";
  const loadError = consultationId ? workflow.errorFor(consultationId) : null;
  const generationPending = ["queued", "running"].includes(state?.reportGeneration?.status ?? "");
  useVisibleInterval(() => workflow.reload(consultationId), 10_000, Boolean(consultationId && generationPending && !workflow.busy));

  const go = useCallback(
    (step: StepKey | "completed") => {
      if (!confirmLeave()) return;
      router.push(`/doctor/consultation/${appointmentId}?step=${step}`);
    },
    [router, appointmentId, confirmLeave],
  );

  const unlocked = useMemo(() => (state ? unlockedSteps(state) : []), [state]);
  const requested = requestedStep as StepKey | "completed" | null;
  const blocked =
    Boolean(state) &&
    requested !== null &&
    requested !== "completed" &&
    !unlocked.includes(requested);
  const step: StepKey | "completed" = useMemo(() => {
    if (!state) return "consent";
    if (requested === "completed") return "completed";
    if (requested && unlocked.includes(requested)) return requested;
    return resumeStep(state);
  }, [requested, unlocked, state]);

  const startVisit = async () => {
    if (!consultationId) return;
    setStarting(true);
    try {
      await doctorApi.startAppointment(appointmentId);
    } catch (err) {
      setToast(
        messageFor(
          err,
          "The visit could not be started. Reception may need to check the patient in.",
        ),
      );
      setStarting(false);
      return;
    }
    try {
      await doctorApi.startConsultation(consultationId);
    } catch (err) {
      // Already started by the appointment transition; anything else is shown.
      const message = messageFor(err, "");
      if (message) setToast(message);
    }
    await workflow.reload(consultationId);
    setStarting(false);
  };

  const backLink = (
    <Link
      href="/doctor/consultation"
      className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#5B6B7C] transition hover:text-[#0A9189] dark:text-foreground-secondary dark:hover:text-primary-dark"
    >
      <ArrowLeft size={13} aria-hidden />
      Consultation Workspace
    </Link>
  );

  if (lookup === "loading") {
    return (
      <div className="space-y-3">
        {backLink}
        <StepCard className="grid place-items-center p-10 text-center">
          <Loader2
            size={20}
            className="animate-spin text-primary"
            aria-hidden
          />
          <p className="mt-2 text-[12.5px] text-foreground-secondary">
            Loading the consultation…
          </p>
        </StepCard>
      </div>
    );
  }

  if (lookup === "error") {
    return (
      <div className="space-y-3">
        {backLink}
        <StepCard className="p-5">
          <Notice tone="red" title="The consultation could not be loaded">
            {lookupError}
          </Notice>
          <div className="mt-3">
            <OutlineButton onClick={() => void resolveConsultation()}>
              Retry
            </OutlineButton>
          </div>
        </StepCard>
      </div>
    );
  }

  if (lookup === "missing") {
    return (
      <div className="space-y-3">
        <Link
          href="/doctor/consultation"
          className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary transition hover:text-[#0A9189] dark:hover:text-primary-light dark:text-primary-dark"
        >
          <ArrowLeft size={13} aria-hidden />
          Back to Consultation Workspace
        </Link>
        <section className="rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-8 text-center">
          <h1 className="text-[14px] font-semibold text-[#0F2D4A] dark:text-foreground">
            Consultation not found
          </h1>
          <p className="mt-1 text-[12.5px] text-[#7187A6] dark:text-foreground-muted">
            No appointment matches “{appointmentId}”. Start a consultation from
            the workspace list.
          </p>
        </section>
      </div>
    );
  }

  // A failed snapshot load must never look like an endless "preparing" state.
  if (!state && (status === "error" || loadError)) {
    return (
      <div className="space-y-3">
        {backLink}
        <StepCard className="p-5">
          <Notice tone="red" title="The consultation could not be loaded">
            {loadError ?? "The consultation snapshot could not be read from the server."}
          </Notice>
          <div className="mt-3">
            <OutlineButton onClick={() => void workflow.reload(consultationId)}>
              Retry
            </OutlineButton>
          </div>
        </StepCard>
      </div>
    );
  }

  // `stateFor` returns null until the workflow has the consultation loaded, so
  // every read below needs a real guard rather than a non-null assertion.
  if (!state) {
    return (
      <div className="space-y-3">
        {backLink}
        <section className="rounded-2xl border border-[#E6EFEE] bg-white p-8 text-center dark:border-border dark:bg-surface">
          <p className="text-[12.5px] text-[#7187A6] dark:text-foreground-muted">
            Preparing this consultation…
          </p>
        </section>
      </div>
    );
  }

  const age = (() => {
    const dob = state.patient.dateOfBirth;
    if (!dob) return null;
    const [year, month, day] = dob.slice(0, 10).split("-").map(Number);
    if (!year || !month || !day) return null;
    const now = new Date();
    let value = now.getUTCFullYear() - year;
    if (
      now.getUTCMonth() + 1 < month ||
      (now.getUTCMonth() + 1 === month && now.getUTCDate() < day)
    ) {
      value -= 1;
    }
    return value >= 0 && value <= 130 ? value : null;
  })();

  const scheduled = state.status === "scheduled";

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/doctor/consultation"
          className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary transition hover:text-[#0A9189] dark:hover:text-primary-light dark:text-primary-dark"
        >
          <ArrowLeft size={13} aria-hidden />
          Consultation Workspace
        </Link>
        <p className="text-[12px] text-[#9AA9B8] dark:text-foreground-muted">
          Every action here is saved to this consultation on the server.
        </p>
      </div>

      <PatientContextHeader
        name={state.patientName}
        meta={[
          age !== null ? `${age} years` : null,
          state.patient.gender,
          state.reason,
        ]
          .filter(Boolean)
          .join(" · ")}
        reason={state.reason}
        status={state.status}
        statusLabel={state.status.replace(/_/g, " ")}
        patientId={state.patientId}
        right={
          scheduled ? (
            <PrimaryButton
              onClick={() => void startVisit()}
              disabled={starting}
              size="sm"
            >
              <PlayCircle size={13} aria-hidden />
              {starting ? "Starting…" : "Start visit"}
            </PrimaryButton>
          ) : null
        }
      />

      <ConsultationStepper
        state={state}
        current={step}
        onNavigate={(next) => go(next)}
      />

      {blocked ? (
        <p className="flex items-start gap-1.5 rounded-xl border border-[#F7E4BF] bg-[#FFF8EC] px-3 py-2 text-[12px] leading-relaxed text-[#8A6A1E] dark:border-[#FBBF24]/35 dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]">
          <Info size={12} aria-hidden className="mt-[1px] shrink-0" />
          That step is not available yet — its prerequisite has not been
          completed on the server. You were moved to the next step you can work
          on.
        </p>
      ) : null}

      {scheduled ? (
        <Notice tone="amber" title="This visit has not started">
          Start the visit to record consent and clinical activity. Starting
          requires the patient to be checked in by reception.
        </Notice>
      ) : null}

      {step === "consent" ? (
        <ConsentStep
          state={state}
          busy={workflow.busy}
          actionError={workflow.actionError}
          onRecord={(decision) =>
            workflow.recordConsents(consultationId, decision, "granted")
          }
          onDecline={() =>
            workflow.recordConsents(
              consultationId,
              { audio: false, transcription: false, ai: false },
              "declined",
            )
          }
          onRevoke={(consentId) =>
            workflow.revokeConsent(
              consultationId,
              consentId,
              "Revoked during consultation",
            )
          }
          onContinue={(audioGranted) =>
            go((audioGranted ?? state.consent.audio) ? "recording" : "transcript")
          }
          onBack={() => router.push("/doctor/consultation")}
        />
      ) : null}

      {step === "recording" ? (
        <RecordingStep
          state={state}
          busy={workflow.busy}
          actionError={workflow.actionError}
          onContinue={() => go("transcript")}
          onBack={() => go("consent")}
        />
      ) : null}

      {step === "transcript" ? (
        <TranscriptStep
          state={state}
          busy={workflow.busy}
          actionError={workflow.actionError}
          onSave={(text) => workflow.saveTranscript(consultationId, text)}
          onApprove={(versionId) =>
            workflow.approveTranscript(consultationId, versionId)
          }
          onBack={() => go(state.consent.audio ? "recording" : "consent")}
          onContinue={() => go("reports")}
        />
      ) : null}

      {step === "reports" ? (
        <ReportsStep
          state={state}
          busy={workflow.busy}
          actionError={workflow.actionError}
          reviewKey={reviewKey}
          onOpenReview={setReviewKey}
          onCloseReview={() => setReviewKey(null)}
          onGenerate={() => {
            const versionId = state.transcript.approvedVersionId;
            if (versionId) void workflow.regenerateReports(state.consultationId, versionId);
          }}
          onRefresh={() => void workflow.reload(consultationId)}
          onContinue={() => go("record-updates")}
          onBack={() => go("transcript")}
        />
      ) : null}

      {step === "record-updates" ? (
        <RecordUpdatesStep
          state={state}
          busy={workflow.busy}
          actionError={workflow.actionError}
          onContinue={() => go("follow-up")}
          onBack={() => go("reports")}
        />
      ) : null}

      {step === "follow-up" ? (
        <FollowUpStep
          state={state}
          busy={workflow.busy}
          actionError={workflow.actionError}
          onContinue={() => go("completed")}
          onBack={() => go("record-updates")}
        />
      ) : null}

      {step === "completed" ? (
        <CompletedStep
          state={state}
          busy={workflow.busy}
          actionError={workflow.actionError}
          onNavigate={(target) => go(target)}
          onOpenPatient={() => {
            if (confirmLeave()) router.push(`/doctor/patients/${state.patientId}`);
          }}
          onBackToWorkspace={() => {
            if (confirmLeave()) router.push("/doctor/consultation");
          }}
          onFinish={async () => {
            try {
              await doctorApi.completeAppointment(appointmentId);
            } catch (appointmentError) {
              // Staff may have completed the appointment already; closing the
              // clinical encounter is still a valid, separate transition.
              try {
                await doctorApi.completeConsultation(consultationId);
              } catch {
                setToast(
                  messageFor(
                    appointmentError,
                    "The consultation could not be completed.",
                  ),
                );
                return false;
              }
            }
            await workflow.reload(consultationId);
            return true;
          }}
        />
      ) : null}

      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 left-1/2 z-[90] w-[calc(100%-32px)] max-w-[440px] -translate-x-1/2 rounded-xl bg-navy px-4 py-2.5 text-center text-[12.5px] font-medium text-white shadow-pop dark:border dark:border-border-strong dark:text-foreground"
        >
          {toast}
        </div>
      ) : null}
    </div>
  );
}
