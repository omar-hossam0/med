"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  doctorApi,
  messageFor,
  type ApiConsultationSummary,
  type ApiConsultationWorkflow,
  type ApiConsentType,
} from "@/lib/api/doctor";
import { toConsultationState } from "@/lib/consultation/server";
import type { ConsultationState } from "@/lib/consultation/model";
import type { ConsultationEntry } from "@/lib/consultation/selectors";

/**
 * Consultation workflow state, sourced from the server snapshot.
 *
 * Nothing clinical lives in React memory: the provider loads
 * `GET /api/doctor/consultations/:id/workflow`, every action calls its own
 * endpoint and then reloads the snapshot, so the stepper, the reports and the
 * record updates cannot drift apart or survive a reload as a browser-only
 * fiction.
 *
 * Failures are explicit. A failed action keeps the previous snapshot and sets
 * `actionError`; a failed load keeps `status = "error"` instead of falling back
 * to fixtures.
 */

type LoadStatus = "idle" | "loading" | "ready" | "error";

type ConsentDecision = { audio: boolean; transcription: boolean; ai: boolean };

type RecordingMetadata = {
  storageProvider: string;
  storageKey: string;
  mimeType: string;
  sizeBytes?: number;
  durationSeconds?: number;
  recordedStartedAt?: string;
  recordedEndedAt?: string;
};

type Context = {
  /** All consultations for this doctor, newest first. */
  consultations: ApiConsultationSummary[];
  consultationsStatus: LoadStatus;
  consultationsError: string | null;
  refreshConsultations: () => Promise<void>;

  statusFor: (consultationId: string) => LoadStatus;
  errorFor: (consultationId: string) => string | null;
  workflowFor: (consultationId: string) => ApiConsultationWorkflow | null;
  stateFor: (consultationId: string) => ConsultationState | null;
  /** Snapshots loaded in this session, for cross-page selectors. */
  entries: () => ConsultationEntry[];

  ensure: (consultationId: string) => void;
  reload: (consultationId: string) => Promise<void>;

  busy: string | null;
  actionError: string | null;
  clearActionError: () => void;
  /**
   * Synchronous read of the last action failure. React state is still stale
   * inside the async handler that just awaited the action, so dialogs use this
   * to show the real reason instead of a generic fallback.
   */
  lastActionError: () => string | null;

  recordConsents: (
    consultationId: string,
    decision: ConsentDecision,
    mode: "granted" | "declined",
  ) => Promise<boolean>;
  revokeConsent: (consultationId: string, consentId: string, reason?: string) => Promise<boolean>;
  registerRecording: (consultationId: string, metadata: RecordingMetadata) => Promise<boolean>;
  saveTranscript: (consultationId: string, text: string) => Promise<boolean>;
  approveTranscript: (consultationId: string, versionId: string) => Promise<boolean>;
  /**
   * Unsaved transcript text, kept in memory per consultation so moving between
   * steps (or opening a patient record and returning) never discards edits.
   * Nothing is persisted to browser storage; a reload clears it.
   */
  getTranscriptDraft: (consultationId: string) => string | null;
  setTranscriptDraft: (consultationId: string, text: string) => void;
  clearTranscriptDraft: (consultationId: string) => void;
  /** Queue Agent 1 for an approved transcript version. */
  regenerateReports: (consultationId: string, versionId: string) => Promise<boolean>;
  reviewReport: (
    consultationId: string,
    versionId: string,
    decision: "approved" | "rejected",
  ) => Promise<boolean>;
  publishReport1: (consultationId: string, reportId: string, versionId: string) => Promise<boolean>;
  reviewProposal: (
    consultationId: string,
    proposalId: string,
    decision: "approved" | "rejected",
  ) => Promise<boolean>;
  applyProposal: (consultationId: string, proposalId: string) => Promise<boolean>;
  acceptFollowUp: (consultationId: string, followUpId: string) => Promise<boolean>;
  declineFollowUp: (consultationId: string, followUpId: string) => Promise<boolean>;
};

const WorkflowContext = createContext<Context | null>(null);

export function useConsultationWorkflow(): Context {
  const value = useContext(WorkflowContext);
  if (!value) {
    throw new Error("useConsultationWorkflow must be used inside <ConsultationWorkflowProvider>");
  }
  return value;
}

const CONSENT_TYPES: ApiConsentType[] = [
  "audio_recording",
  "transcription",
  "ai_assisted_documentation",
];

export function ConsultationWorkflowProvider({ children }: { children: React.ReactNode }) {
  const [workflows, setWorkflows] = useState<Record<string, ApiConsultationWorkflow>>({});
  const [statuses, setStatuses] = useState<Record<string, LoadStatus>>({});
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [consultations, setConsultations] = useState<ApiConsultationSummary[]>([]);
  const [consultationsStatus, setConsultationsStatus] = useState<LoadStatus>("idle");
  const [consultationsError, setConsultationsError] = useState<string | null>(null);
  const inFlight = useRef<Record<string, boolean>>({});
  const initialLoadStarted = useRef(false);
  const transcriptDrafts = useRef<Record<string, string>>({});
  const actionErrorRef = useRef<string | null>(null);

  const load = useCallback(async (consultationId: string) => {
    if (!consultationId || inFlight.current[consultationId]) return;
    inFlight.current[consultationId] = true;
    setStatuses((current) => ({ ...current, [consultationId]: "loading" }));
    try {
      const snapshot = await doctorApi.getConsultationWorkflow(consultationId);
      setWorkflows((current) => ({ ...current, [consultationId]: snapshot }));
      setErrors((current) => ({ ...current, [consultationId]: null }));
      setStatuses((current) => ({ ...current, [consultationId]: "ready" }));
    } catch (err) {
      setErrors((current) => ({
        ...current,
        [consultationId]: messageFor(err, "The consultation could not be loaded."),
      }));
      setStatuses((current) => ({ ...current, [consultationId]: "error" }));
    } finally {
      inFlight.current[consultationId] = false;
    }
  }, []);

  const ensure = useCallback(
    (consultationId: string) => {
      if (!consultationId) return;
      const status = statuses[consultationId];
      if (status === "loading" || status === "ready" || inFlight.current[consultationId]) return;
      void load(consultationId);
    },
    [load, statuses],
  );

  const refreshList = useCallback(async () => {
    try {
      const payload = await doctorApi.listConsultations();
      setConsultations(payload.consultations);
    } catch {
      // The visible error already covers the action that triggered this.
    }
  }, []);

  /**
   * Load the doctor's consultations and the snapshots of the active ones, so
   * the workspace queues, the schedule follow-ups tab and the patient profile
   * all read the same server state without each page fetching its own.
   */
  const refreshConsultations = useCallback(async () => {
    setConsultationsStatus("loading");
    setConsultationsError(null);
    try {
      const payload = await doctorApi.listConsultations();
      setConsultations(payload.consultations);
      setConsultationsStatus("ready");

      // Only encounters that can actually carry live work are expanded: the
      // ones in progress, plus the few most recent completed visits (which may
      // still own an unpublished summary or an unreviewed report). This keeps
      // one page load to a bounded number of clinical reads.
      const active = payload.consultations
        .filter((item) => item.status === "in_progress")
        .slice(0, 5);
      const recentCompleted = payload.consultations
        .filter((item) => item.status === "completed")
        .slice(0, 3);
      await Promise.all(
        [...active, ...recentCompleted].map(async (item) => {
          try {
            const snapshot = await doctorApi.getConsultationWorkflow(item.id);
            setWorkflows((current) => ({ ...current, [item.id]: snapshot }));
            setStatuses((current) => ({ ...current, [item.id]: "ready" }));
          } catch {
            // A single failure is reported when that consultation is opened.
          }
        }),
      );
    } catch (err) {
      setConsultationsError(messageFor(err, "The consultation queues could not be loaded."));
      setConsultationsStatus("error");
    }
  }, []);

  useEffect(() => {
    // React strict mode mounts effects twice in development; the snapshot is
    // the same either way, so only the first mount may fetch it.
    if (initialLoadStarted.current) return;
    initialLoadStarted.current = true;
    void refreshConsultations();
  }, [refreshConsultations]);

  const reload = useCallback(
    async (consultationId: string) => {
      if (!consultationId) return;
      await load(consultationId);
    },
    [load],
  );

  const run = useCallback(
    async (
      key: string,
      consultationId: string,
      action: () => Promise<unknown>,
      fallback: string,
    ) => {
      setBusy(key);
      setActionError(null);
      actionErrorRef.current = null;
      try {
        await action();
        await load(consultationId);
        // Keep the queue status in step with the mutation without re-fetching
        // every workflow.
        void refreshList();
        return true;
      } catch (err) {
        const message = messageFor(err, fallback);
        actionErrorRef.current = message;
        setActionError(message);
        return false;
      } finally {
        setBusy(null);
      }
    },
    [load, refreshList],
  );

  const recordConsents = useCallback(
    (consultationId: string, decision: ConsentDecision, mode: "granted" | "declined") =>
      run(
        "consent",
        consultationId,
        async () => {
          const values: Record<ApiConsentType, boolean> = {
            audio_recording: mode === "granted" && decision.audio,
            transcription: mode === "granted" && decision.transcription,
            ai_assisted_documentation: mode === "granted" && decision.ai,
          };
          // A consent row is immutable and unique per scope. Skipping the ones
          // already stored makes a retry after a partial network failure safe
          // instead of failing with `consent_exists`.
          const existing = new Set(
            (workflows[consultationId]?.consultation.consents ?? []).map((consent) => consent.consentType),
          );
          for (const consentType of CONSENT_TYPES) {
            if (existing.has(consentType)) continue;
            await doctorApi.createConsent(consultationId, {
              consentType,
              status: values[consentType] ? "granted" : "declined",
              method: "in_person_verbal",
            });
          }
        },
        "The consent decision could not be recorded.",
      ),
    [run, workflows],
  );

  const revokeConsent = useCallback(
    (consultationId: string, consentId: string, reason?: string) =>
      run(
        "revoke-consent",
        consultationId,
        () => doctorApi.revokeConsent(consultationId, consentId, { reason }),
        "The consent could not be revoked.",
      ),
    [run],
  );

  const registerRecording = useCallback(
    (consultationId: string, metadata: RecordingMetadata) =>
      run(
        "recording",
        consultationId,
        () => doctorApi.registerRecording(consultationId, metadata),
        "The recording metadata could not be saved.",
      ),
    [run],
  );

  const saveTranscript = useCallback(
    (consultationId: string, text: string) =>
      run(
        "transcript",
        consultationId,
        async () => {
          const existing = workflows[consultationId]?.transcript;
          if (existing) {
            await doctorApi.createTranscriptVersion(existing.id, text);
          } else {
            await doctorApi.createTranscript({ consultationId, content: text });
          }
        },
        "The transcript could not be saved.",
      ),
    [run, workflows],
  );

  const approveTranscript = useCallback(
    (consultationId: string, versionId: string) =>
      run(
        "approve-transcript",
        consultationId,
        () => doctorApi.reviewTranscriptVersion(versionId, { decision: "approved" }),
        "The transcript could not be approved.",
      ),
    [run],
  );

  const getTranscriptDraft = useCallback(
    (consultationId: string) => transcriptDrafts.current[consultationId] ?? null,
    [],
  );
  const setTranscriptDraft = useCallback((consultationId: string, text: string) => {
    transcriptDrafts.current[consultationId] = text;
  }, []);
  const clearTranscriptDraft = useCallback((consultationId: string) => {
    delete transcriptDrafts.current[consultationId];
  }, []);

  /**
   * Queue Agent 1. A 202 only means the execution was queued; a 503 means the
   * dispatch worker or provider is not configured. Either way the approved
   * transcript is untouched and the error is shown instead of a fake draft.
   */
  const regenerateReports = useCallback(
    (consultationId: string, versionId: string) =>
      run(
        "reports",
        consultationId,
        () => doctorApi.regenerateReports(versionId),
        "Report generation could not be started.",
      ),
    [run],
  );

  const reviewReport = useCallback(
    (consultationId: string, versionId: string, decision: "approved" | "rejected") =>
      run(
        "review-report",
        consultationId,
        () => doctorApi.reviewReportVersion(versionId, { decision }),
        "The report review could not be saved.",
      ),
    [run],
  );

  const publishReport1 = useCallback(
    (consultationId: string, reportId: string, versionId: string) =>
      run(
        "publish-report",
        consultationId,
        () => doctorApi.publishReport(reportId, versionId),
        "Report 1 could not be published.",
      ),
    [run],
  );

  const reviewProposal = useCallback(
    (consultationId: string, proposalId: string, decision: "approved" | "rejected") =>
      run(
        "review-proposal",
        consultationId,
        () => doctorApi.reviewProposal(proposalId, { decision }),
        "The proposal review could not be saved.",
      ),
    [run],
  );

  const applyProposal = useCallback(
    (consultationId: string, proposalId: string) =>
      run(
        "apply-proposal",
        consultationId,
        () => doctorApi.applyProposal(proposalId),
        "The proposal could not be applied to the record.",
      ),
    [run],
  );

  const acceptFollowUp = useCallback(
    (consultationId: string, followUpId: string) =>
      run(
        "accept-follow-up",
        consultationId,
        () => doctorApi.acceptFollowUp(followUpId),
        "The follow-up could not be accepted.",
      ),
    [run],
  );

  const declineFollowUp = useCallback(
    (consultationId: string, followUpId: string) =>
      run(
        "decline-follow-up",
        consultationId,
        () => doctorApi.declineFollowUp(followUpId),
        "The follow-up could not be declined.",
      ),
    [run],
  );

  const states = useMemo(() => {
    const next: Record<string, ConsultationState> = {};
    for (const [consultationId, workflow] of Object.entries(workflows)) {
      next[consultationId] = toConsultationState(workflow);
    }
    return next;
  }, [workflows]);

  const value = useMemo<Context>(
    () => ({
      consultations,
      consultationsStatus,
      consultationsError,
      refreshConsultations,
      statusFor: (consultationId) => statuses[consultationId] ?? "idle",
      errorFor: (consultationId) => errors[consultationId] ?? null,
      workflowFor: (consultationId) => workflows[consultationId] ?? null,
      stateFor: (consultationId) => states[consultationId] ?? null,
      entries: () =>
        Object.values(states)
          .filter((state) => Boolean(state.appointmentId))
          .map((state) => ({
            appointmentId: state.appointmentId,
            patientId: state.patientId,
            state,
          })),
      ensure,
      reload,
      busy,
      actionError,
      clearActionError: () => setActionError(null),
      lastActionError: () => actionErrorRef.current,
      recordConsents,
      revokeConsent,
      registerRecording,
      saveTranscript,
      approveTranscript,
      getTranscriptDraft,
      setTranscriptDraft,
      clearTranscriptDraft,
      regenerateReports,
      reviewReport,
      publishReport1,
      reviewProposal,
      applyProposal,
      acceptFollowUp,
      declineFollowUp,
    }),
    [
      consultations,
      consultationsStatus,
      consultationsError,
      refreshConsultations,
      statuses,
      errors,
      workflows,
      states,
      ensure,
      reload,
      busy,
      actionError,
      recordConsents,
      revokeConsent,
      registerRecording,
      saveTranscript,
      approveTranscript,
      getTranscriptDraft,
      setTranscriptDraft,
      clearTranscriptDraft,
      regenerateReports,
      reviewReport,
      publishReport1,
      reviewProposal,
      applyProposal,
      acceptFollowUp,
      declineFollowUp,
    ],
  );

  return <WorkflowContext.Provider value={value}>{children}</WorkflowContext.Provider>;
}
