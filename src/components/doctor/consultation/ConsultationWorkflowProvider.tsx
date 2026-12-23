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
  uploadFixture: (consultationId: string, file?: File) => Promise<boolean>;
  transcribeFixture: (consultationId: string, recordingId: string) => Promise<boolean>;
  getAudioDraft: (consultationId: string) => File | null;
  setAudioDraft: (consultationId: string, file: File | null) => void;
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
  createReportVersion: (consultationId: string, reportId: string, body: Parameters<typeof doctorApi.createReportVersion>[1]) => Promise<boolean>;
  withdrawReport1: (consultationId: string, reportId: string, reason: string) => Promise<boolean>;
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
  const inFlight = useRef<Record<string, Promise<void> | undefined>>({});
  const initialLoadStarted = useRef(false);
  const transcriptDrafts = useRef<Record<string, string>>({});
  const audioDrafts = useRef<Record<string, { file: File; until: number }>>({});
  const actionErrorRef = useRef<string | null>(null);
  const actionBusy = useRef(false);
  const generationIntents = useRef<Record<string, string>>({});

  const load = useCallback(async (consultationId: string, afterMutation = false) => {
    if (!consultationId) return;
    const pending = inFlight.current[consultationId];
    if (pending) {
      await pending;
      if (!afterMutation) return;
    }
    const task = (async () => {
      setStatuses(current => ({ ...current, [consultationId]: "loading" }));
      try {
        const snapshot = await doctorApi.getConsultationWorkflow(consultationId);
        setWorkflows(current => ({ ...current, [consultationId]: snapshot }));
        setErrors(current => ({ ...current, [consultationId]: null }));
        setStatuses(current => ({ ...current, [consultationId]: "ready" }));
      } catch (err) {
        setErrors(current => ({ ...current, [consultationId]: messageFor(err, "The consultation could not be loaded.") }));
        setStatuses(current => ({ ...current, [consultationId]: "error" }));
      }
    })();
    inFlight.current[consultationId] = task;
    try { await task; }
    finally { if (inFlight.current[consultationId] === task) delete inFlight.current[consultationId]; }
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
      if (actionBusy.current) return false;
      actionBusy.current = true;
      setBusy(key);
      setActionError(null);
      actionErrorRef.current = null;
      try {
        await action();
        await load(consultationId, true);
        // Keep the queue status in step with the mutation without re-fetching
        // every workflow.
        void refreshList();
        return true;
      } catch (err) {
        await load(consultationId, true);
        const message = messageFor(err, fallback);
        actionErrorRef.current = message;
        setActionError(message);
        return false;
      } finally {
        actionBusy.current = false;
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
          const snapshot = await doctorApi.getConsultationWorkflow(consultationId);
          const existing = new Set(snapshot.consultation.consents.map(consent => consent.consentType));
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
    [run],
  );

  const revokeConsent = useCallback(
    (consultationId: string, consentId: string, reason?: string) =>
      run(
        "revoke-consent",
        consultationId,
        async () => { await doctorApi.revokeConsent(consultationId, consentId, { reason }); delete audioDrafts.current[consultationId]; },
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

  const getAudioDraft = useCallback((consultationId: string) => {
    const entry = audioDrafts.current[consultationId];
    if (!entry || entry.until <= Date.now()) { delete audioDrafts.current[consultationId]; return null; }
    return entry.file;
  }, []);
  const setAudioDraft = useCallback((consultationId: string, file: File | null) => {
    if (file) {
      const until = Date.now() + 15 * 60_000;
      audioDrafts.current[consultationId] = { file, until };
      window.setTimeout(() => { if (audioDrafts.current[consultationId]?.until === until) delete audioDrafts.current[consultationId]; }, 15 * 60_000);
    }
    else delete audioDrafts.current[consultationId];
  }, []);
  const uploadFixture = useCallback((consultationId: string, file?: File) => run("recording", consultationId, async () => {
    const { recording } = await doctorApi.registerSyntheticRecording(consultationId);
    if (file) await doctorApi.uploadRecordingAudio(consultationId, recording.id, file);
    else await doctorApi.uploadSyntheticFixture(consultationId, recording.id);
    delete audioDrafts.current[consultationId];
  }, "The approved audio fixture could not be uploaded."), [run]);
  const transcribeFixture = useCallback((consultationId: string, recordingId: string) =>
    run("transcription", consultationId, () => doctorApi.transcribeRecording(consultationId, recordingId), "Transcription could not be completed."), [run]);

  const saveTranscript = useCallback(
    (consultationId: string, text: string) =>
      run(
        "transcript",
        consultationId,
        async () => {
          const existing = (await doctorApi.getConsultationWorkflow(consultationId)).transcript;
          if (existing?.versions.at(-1)?.content === text.trim()) return;
          if (existing) {
            await doctorApi.createTranscriptVersion(existing.id, text);
          } else {
            await doctorApi.createTranscript({ consultationId, content: text });
          }
        },
        "The transcript could not be saved.",
      ),
    [run],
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
        async () => {
          const id = generationIntents.current[versionId] ??= crypto.randomUUID();
          await doctorApi.regenerateReports(versionId, id);
          delete generationIntents.current[versionId];
        },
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
  const createReportVersion = useCallback((consultationId: string, reportId: string, body: Parameters<typeof doctorApi.createReportVersion>[1]) =>
    run("edit-report", consultationId, async () => {
      const snapshot = await doctorApi.getConsultationWorkflow(consultationId);
      const latest = snapshot.reports.find(report => report.id === reportId)?.versions.at(-1);
      if (latest?.sourceTranscriptVersionId === body.source_transcript_version_id && latest.contentSchemaVersion === body.content_schema_version && JSON.stringify(latest.content) === JSON.stringify(body.content) && !latest.reviewDecision) return;
      await doctorApi.createReportVersion(reportId, body);
    }, "The corrected draft could not be saved."), [run]);
  const withdrawReport1 = useCallback((consultationId: string, reportId: string, reason: string) =>
    run("withdraw-report", consultationId, () => doctorApi.withdrawReport(reportId, reason), "The release could not be withdrawn."), [run]);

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
      uploadFixture,
      transcribeFixture,
      getAudioDraft,
      setAudioDraft,
      saveTranscript,
      approveTranscript,
      getTranscriptDraft,
      setTranscriptDraft,
      clearTranscriptDraft,
      regenerateReports,
      reviewReport,
      publishReport1,
      createReportVersion,
      withdrawReport1,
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
      uploadFixture,
      transcribeFixture,
      getAudioDraft,
      setAudioDraft,
      saveTranscript,
      approveTranscript,
      getTranscriptDraft,
      setTranscriptDraft,
      clearTranscriptDraft,
      regenerateReports,
      reviewReport,
      publishReport1,
      createReportVersion,
      withdrawReport1,
      reviewProposal,
      applyProposal,
      acceptFollowUp,
      declineFollowUp,
    ],
  );

  return <WorkflowContext.Provider value={value}>{children}</WorkflowContext.Provider>;
}
