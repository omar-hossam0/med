/**
 * Doctor API client.
 *
 * Reuses the session/CSRF `request` helper from the admin client so every
 * surface behaves identically: `credentials: "include"`, the readable
 * `medora_csrf` cookie echoed as `x-csrf-token`, and the backend error envelope
 * translated into `ApiError` with its stable `code`.
 *
 * Only this module knows endpoint paths. Components consume the provider, and
 * adapters in `src/lib/doctor/adapters.ts` map responses onto the UI types.
 */

import { ApiError, request } from "./admin";
import type { PatientDocument } from "./patient";

export { ApiError };

/** Display alongside the engine when presenting unreviewed OCR to a doctor. */
export const DOCUMENT_OCR_LABEL = "Machine-read text · Unreviewed";

export type DoctorDocumentDetail = PatientDocument & {
  ocrText: string | null;
  ocrLines: string[];
};

/* ------------------------------------------------------------------ */
/* Response shapes                                                     */
/* ------------------------------------------------------------------ */

export type ApiPagination = {
  total: number;
  limit: number;
  offset: number;
  returned: number;
  hasMore: boolean;
};

export type ApiDoctorIdentity = {
  id: string;
  fullName: string;
  specialty: string | null;
  department: string | null;
  location: string | null;
  timezone: string;
};

export type ApiClinicLocation = {
  id: string;
  name: string;
  city: string;
  timezone: string;
};

export type ApiAvailabilityWindow = {
  id: string;
  weekday: number;
  startTime: string;
  endTime: string;
  slotMinutes: number;
  consultationType: "in_person" | "online" | "both";
  clinicLocationId: string;
  locationName: string;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  isActive: boolean;
  createdAt: string | null;
};

export type ApiTimeOff = {
  id: string;
  startsAt: string | null;
  endsAt: string | null;
  reason: string | null;
  createdAt: string | null;
};

export type ApiAvailability = {
  availability: ApiAvailabilityWindow[];
  timeOff: ApiTimeOff[];
};

export type AvailabilityPayload = {
  weekday?: number;
  start_time?: string;
  end_time?: string;
  slot_minutes?: number;
  consultation_type?: "in_person" | "online" | "both";
  clinic_location_id?: string;
  effective_from?: string | null;
  effective_to?: string | null;
  is_active?: boolean;
};

export type TimeOffPayload = {
  starts_at: string;
  ends_at: string;
  reason?: string;
};

export type ApiDashboardCounts = {
  todaysAppointments: number;
  waitingPatients: number;
  pendingReports: number;
  followUps: number;
};

export type ApiTodayAppointment = {
  id: string;
  reference: string;
  patientId: string;
  patientName: string;
  patientReference: string;
  age: number | null;
  gender: string | null;
  time: string | null;
  startsAt: string | null;
  endsAt: string | null;
  durationMinutes: number;
  reason: string | null;
  location: string | null;
  status: string;
  rawStatus: string;
  consultationId: string | null;
  /** Real check-in timestamps (additive fields on the dashboard payload). */
  checkedInAt?: string | null;
  waitingAt?: string | null;
};

export type ApiDashboard = {
  doctor: ApiDoctorIdentity;
  today: string;
  generatedAt: string;
  counts: ApiDashboardCounts;
  todayAppointments: ApiTodayAppointment[];
  statusSplit: { status: string; count: number; percent: number }[];
  clinicalAttention?: { key: string; count: number; appointmentId: string | null }[];
  pendingTasks: { key: string; label: string; count: number; tone: string }[];
  nextAppointment: ApiTodayAppointment | null;
  recentPatients: { id: string; name: string; reference: string; lastVisit: string | null }[];
};

export type ApiPatientRow = {
  id: string;
  reference: string;
  name: string;
  email: string;
  phone: string | null;
  age: number | null;
  gender: string | null;
  primaryCondition: string | null;
  conditionGroup: string | null;
  /** Department of the most recent visit with this doctor. */
  lastDepartment?: string | null;
  firstVisit: string | null;
  lastVisit: string | null;
  nextFollowUp: string | null;
  visits: number;
};

export type ApiPatientList = {
  patients: ApiPatientRow[];
  stats: { total: number; seenThisWeek: number; followUps: number; newPatients: number };
  filters: { conditions: string[] };
  pagination: ApiPagination;
};

export type ApiAppointment = {
  id: string;
  reference: string;
  doctorId: string;
  doctorName: string | null;
  /** Present on clinician and staff lists (opt-in `includePatient`). */
  patientId?: string | null;
  patientName?: string | null;
  patientReference?: string | null;
  specialty: string | null;
  startsAt: string | null;
  endsAt: string | null;
  durationMinutes: number;
  consultationType: string;
  status: string;
  rawStatus: string;
  version: number;
  reason?: string;
  notes?: string;
  cancellationReason?: string;
  location: string | null;
  address: string | null;
  createdAt: string | null;
};

export type ApiConsultationSummary = {
  id: string;
  appointmentId: string | null;
  patientUserId: string;
  patientName?: string;
  status: string;
  /** Field names returned by GET /api/doctor/consultations. */
  startedAt?: string | null;
  endedAt?: string | null;
  appointmentReason?: string | null;
  scheduledStartAt?: string | null;
  /** Legacy aliases kept so older payloads still render. */
  reason?: string | null;
  startsAt?: string | null;
  createdAt?: string | null;
};

/** Visit reason for a consultation summary, whichever field the payload carries. */
export function consultationReason(item: ApiConsultationSummary): string {
  return item.appointmentReason ?? item.reason ?? "Consultation";
}

/** Start time for a consultation summary, with safe fallbacks. */
export function consultationStartedAt(item: ApiConsultationSummary): string | null {
  return item.startedAt ?? item.startsAt ?? item.scheduledStartAt ?? item.createdAt ?? null;
}

export type ApiPatientRecord = {
  record: {
    patientUserId: string;
    demographics: {
      fullName: string;
      email: string;
      dateOfBirth: string | null;
      phone: string | null;
      gender: string | null;
    } | null;
    conditions: Record<string, unknown>[];
    medications: Record<string, unknown>[];
    allergies: Record<string, unknown>[];
    history: Record<string, unknown>[];
    /** The chart endpoint returns testResults/testOrders; `tests` is legacy. */
    tests?: Record<string, unknown>[];
    testResults?: Record<string, unknown>[];
    testOrders?: Record<string, unknown>[];
    reports: Record<string, unknown>[];
  };
};

export type ApiRagCitation = {
  id: string;
  rank: number;
  relevanceScore: number | null;
  quotedText: string;
  source: "reference" | "patient_record";
  sourceLabel: string | null;
  chunkId?: string | null;
  documentTitle: string | null;
  versionLabel: string | null;
  heading: string | null;
};

export type ApiRagQuery = {
  id: string;
  question: string;
  answer: string;
  answerStatus: string;
  patientId: string | null;
  conversationId: string | null;
  latencyMs: number | null;
  createdAt: string | null;
  completedAt?: string | null;
};

export type ApiRagConversation = {
  id: string;
  patientId: string;
  title: string;
  messages: number;
  startedAt: string | null;
  lastAt: string | null;
};

/* ------------------------------------------------------------------ */
/* Medical AI (Python RAG gateway)                                     */
/* ------------------------------------------------------------------ */

export type ApiMedicalRagSourceResolution =
  | {
      resolvable: false;
      reason: "no_local_record" | "not_found" | "unrecognised_document" | "patient_mismatch"
        /** The document was re-uploaded and the exact cited version cannot be established. */
        | "version_ambiguous" | "revoked" | "ocr_correction_pending";
    }
  | {
      resolvable: true;
      kind: "clinical_report";
      reportId: string;
      consultationId: string;
      reportType: string;
      status: string;
      publicationState: string;
      openPath: string;
    }
  | {
      resolvable: true;
      kind: "patient_document";
      documentId: string;
      versionId: string;
      docType: string;
      title: string | null;
      /** The record moved on after this version was indexed. */
      superseded?: boolean;
      openPath: string;
    };

export type ApiMedicalRagSource = {
  documentId: string;
  docType: string;
  docDate: string | null;
  referenceSnippet: string;
  resolution: ApiMedicalRagSourceResolution;
};

export type ApiMedicalRagAnswer = {
  queryId: string;
  conversationId: string;
  patientId: string;
  question: string;
  answer: string;
  answerStatus: "answered" | "insufficient_evidence";
  citationMapping?: boolean;
  sources: ApiMedicalRagSource[];
  requestId: string;
  createdAt: string | null;
};

export type ApiMedicalRagSummarySection = {
  key: string;
  title: string;
  content: string;
  sources: ApiMedicalRagSource[];
};

export type ApiMedicalRagSummary = {
  status: "ok" | "no_records" | "verification_failed";
  message: string;
  sections: ApiMedicalRagSummarySection[];
  sources: ApiMedicalRagSource[];
  patientId: string;
  requestId: string;
};


/* ------------------------------------------------------------------ */
/* Patient-uploaded medical documents (doctor view)                    */
/* ------------------------------------------------------------------ */

export type ApiOcrReview = { id: string; versionId: string; revision: number; previousReviewId: string | null; reviewerId: string; reviewerName: string | null; decision: "reviewed" | "corrected"; text: string; lines: string[]; type: string | null; date: string | null; reason: string | null; requiresReindex: boolean; createdAt: string };
export type ApiOcrReviewInput = { version_id: string; expected_review_id: string | null; decision: "reviewed" | "corrected"; text?: string; reason?: string; verified_type?: string | null; verified_date?: string | null };

export type ApiPatientDocument = {
  id: string;
  patientUserId: string;
  uploadedByUserId: string;
  type: "lab_result" | "prescription" | "radiology" | "medical_report";
  typeLabel: string;
  date: string | null;
  title: string | null;
  status: string;
  version: { id: string; number: number; mimeType: string; sizeBytes: number; pageCount: number | null } | null;
  ocr: {
    engine: string | null;
    pages: number | null;
    pageLineCounts?: number[] | null;
    detectedType: string | null;
    detectedTypeLabel: string | null;
    extractedDate: string | null;
    typeMismatch: boolean;
    dateMismatch: boolean;
    hasText: boolean;
    attempts: number;
    errorCode: string | null;
    errorMessage: string | null;
  };
  rag: {
    status: string;
    attempts: number;
    requestedAt: string | null;
    errorCode: string | null;
    errorMessage: string | null;
  };
  quality: {
    machineRead: boolean;
    needsReview: boolean;
    reason: "type_mismatch" | "date_mismatch" | null;
  };
  consent: {
    externalRequired: boolean;
    scope: string | null;
    version: string | null;
    grantedAt: string | null;
  };
  canRetry: boolean;
  review?: { status: "unreviewed" | "reviewed" | "corrected"; reviewedAt: string | null; requiresReindex: boolean };
  /** Doctor detail only, after care access is checked. */
  ocrText?: string | null;
  ocrLines?: string[];
  createdAt: string;
  updatedAt: string;
};

export type MedicalRagFilters = {
  docType?: string;
  dateFrom?: string;
  dateTo?: string;
  documentId?: string;
};


/* ------------------------------------------------------------------ */
/* AI scheduling review (clinician)                                    */
/* ------------------------------------------------------------------ */

export type ApiSchedulingReview = {
  id: string;
  appointmentId: string;
  patientName: string | null;
  requestedAt: string | null;
  suggestedAppointmentAt: string | null;
  suggestedAppointmentEndAt: string | null;
  schedulingStatus:
    | "proposed"
    | "moved_up"
    | "review_required"
    | "after_estimated_wait"
    | "waiting_list"
    | "emergency_escalation";
  reviewStatus: "pending" | "approved" | "rejected";
  proposalStatus: "active" | "expired" | "superseded" | "booked" | "invalidated";
  needsHumanReview: boolean;
  canConfirm: boolean;
  canReview: boolean;
  timezone: string;
  urgencyLevel: number;
  aiReason: string | null;
  redFlags: string[];
  score: number | null;
  maxSafeWaitHours: number | null;
  latestSafeSlot: string | null;
  caseDescription: string | null;
  sourceAppointmentVersion: number;
  reviewedAt: string | null;
  reviewNote: string | null;
  bookedAppointmentId: string | null;
  runId: string;
  generatedAt: string | null;
  expiresAt: string | null;
  model: string | null;
};


/* ------------------------------------------------------------------ */
/* Consultation workflow                                               */
/* ------------------------------------------------------------------ */

export type ApiConsentType =
  | "audio_recording"
  | "transcription"
  | "ai_assisted_documentation";

export type ApiConsent = {
  id: string;
  consentType: ApiConsentType;
  status: "granted" | "declined" | "revoked";
  method: string | null;
  grantedAt: string | null;
  revokedAt: string | null;
  revocationReason?: string | null;
  createdAt?: string | null;
};

export type ApiRecording = {
  id: string;
  status: string;
  storageProvider: string;
  mimeType: string;
  sizeBytes: number | null;
  durationSeconds: number | null;
  recordedStartedAt?: string | null;
  recordedEndedAt?: string | null;
  createdAt: string | null;
  retentionExpiresAt: string | null;
  /** Additive fields from the workflow snapshot. */
  transferStatus?: string;
  transferErrorCode?: string | null;
  transcription?: { status?: string; attempt?: number; errorCode?: string | null; retryable?: boolean };
};

export type ApiTranscriptVersion = {
  id: string;
  versionNumber: number;
  contentFormat: string;
  isDoctorEdited: boolean;
  content: string;
  reviewDecision: "approved" | "rejected" | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string | null;
};

export type ApiTranscript = {
  id: string;
  consultationId: string;
  recordingId: string | null;
  source: string;
  language: string;
  status: string;
  createdAt: string | null;
  latestVersionId: string | null;
  approvedVersionId: string | null;
  versions: ApiTranscriptVersion[];
};

export type ApiReportType =
  | "report_1_patient_summary"
  | "report_2_structured_profile"
  | "report_3_medical_report";

export type ApiReportVersion = {
  id: string;
  versionNumber: number;
  contentSchemaVersion: string;
  sourceTranscriptVersionId: string | null;
  renderedText: string | null;
  sections?: import("@/lib/reportContent").ReportSection[];
  contentState?: import("@/lib/reportContent").ReportContentState;
  content: unknown;
  reviewDecision: "approved" | "rejected" | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string | null;
};

export type ApiReport = {
  id: string;
  reportType: ApiReportType;
  status: string;
  publicationState: string;
  publishedVersionId: string | null;
  publishedAt: string | null;
  createdAt: string | null;
  versions: ApiReportVersion[];
};

export type ApiProposal = {
  id: string;
  patientUserId: string;
  targetEntityType: string;
  targetEntityId: string | null;
  proposalType: "create" | "update" | "resolve" | "discontinue" | "correct";
  proposedChanges: Record<string, unknown>;
  rationale: string | null;
  conflictDetected: boolean;
  conflictDetails: Record<string, unknown> | null;
  status: "proposed" | "approved" | "rejected" | "applied" | "superseded";
  reviewedAt: string | null;
  appliedAt: string | null;
  createdAt: string | null;
  sourceReportVersionId: string;
};

export type ApiAppointmentProposal = {
  id: string;
  followUpId: string | null;
  doctorId: string;
  consultationType: string;
  startsAt: string | null;
  endsAt: string | null;
  expiresAt: string | null;
  status: string;
  bookedAppointmentId: string | null;
  createdAt: string | null;
};

export type ApiFollowUp = {
  id: string;
  patientUserId: string;
  doctorUserId: string;
  consultationId: string | null;
  recommendation: string;
  recommendedIntervalDays: number | null;
  dueOn: string | null;
  status: string;
  createdAt: string | null;
  appointmentProposals: ApiAppointmentProposal[];
};

export type ApiWorkflowGates = {
  canRecordAudio: boolean;
  canAuthorTranscript: boolean;
  canReviewTranscript: boolean;
  canGenerateReports: boolean;
  canReviewReports: boolean;
  canPublishReport1: boolean;
  canReviewProposals: boolean;
  canApplyProposals: boolean;
  canAcceptFollowUp: boolean;
  canDeclineFollowUp: boolean;
  /** Server-reported audio transfer capability (additive, optional for older payloads). */
  canTranscribe?: boolean;
  syntheticTransferEnabled?: boolean;
  canCaptureLiveAudio?: boolean;
};

export type ApiConsultationWorkflow = {
  consultation: {
    id: string;
    appointmentId: string | null;
    patientUserId: string;
    doctorUserId: string;
    status: string;
    startedAt: string | null;
    endedAt: string | null;
    createdAt: string | null;
    patientName: string | null;
    specialty: string | null;
    appointmentReason: string | null;
    scheduledStartAt: string | null;
    patientProfile: { dateOfBirth: string | null; phone: string | null; gender: string | null };
    activeAllergies: { id: string; allergen: string; severity: string | null; status: string }[];
    consents: ApiConsent[];
    recordings: ApiRecording[];
  };
  transcript: ApiTranscript | null;
  reports: ApiReport[];
  proposals: ApiProposal[];
  followUps: ApiFollowUp[];
  gates: ApiWorkflowGates;
  reportGeneration?: {
    disabled: boolean; status: string; state: string; attempt: number;
    executionId: string | null; sourceVersionId: string | null; approvedSourceVersionId: string | null;
    eligibilityErrorCode: string | null; errorCode: string | null; retryable: boolean;
    queuedAt: string | null; startedAt: string | null; completedAt: string | null;
    outputs: Record<string, { state: string; versionId: string | null }>;
  };
  demoInput?: { manualTranscript: string; speechCorrection?: string | null; format: string; maxBytes: number; expiresMinutes: number } | null;
};

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function queryString(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

/* ------------------------------------------------------------------ */
/* Endpoints                                                           */
/* ------------------------------------------------------------------ */

export const doctorApi = {
  getDocument: (id: string) =>
    request<{ success: boolean; document: DoctorDocumentDetail }>(
      `/api/doctor/documents/${encodeURIComponent(id)}`,
    ),

  /* overview + directory */
  getDashboard: () => request<ApiDashboard>("/api/doctor/dashboard"),

  listPatients: (params: { q?: string; limit?: number; offset?: number } = {}) =>
    request<ApiPatientList>(`/api/doctor/patients${queryString(params)}`),

  /* own workspace */
  getMe: () => request<{ doctor: Record<string, unknown> }>("/api/doctor/me"),

  /* availability */
  listLocations: () =>
    request<{ success: boolean; locations: ApiClinicLocation[] }>("/api/doctor/locations"),

  getAvailability: () =>
    request<{ success: boolean } & ApiAvailability>("/api/doctor/availability"),

  createAvailability: (body: AvailabilityPayload) =>
    request<{ success: boolean; id: string; availability: ApiAvailabilityWindow }>(
      "/api/doctor/availability",
      { method: "POST", body: JSON.stringify(body) },
    ),

  updateAvailability: (id: string, body: AvailabilityPayload) =>
    request<{ success: boolean; id: string; availability: ApiAvailabilityWindow }>(
      `/api/doctor/availability/${id}`,
      { method: "PATCH", body: JSON.stringify(body) },
    ),

  createTimeOff: (body: TimeOffPayload) =>
    request<{ success: boolean; id: string; timeOff: ApiTimeOff }>("/api/doctor/time-off", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  cancelTimeOff: (id: string) =>
    request<{ success: boolean; cancelled: boolean; id: string }>(
      `/api/doctor/time-off/${id}`,
      { method: "DELETE" },
    ),

  /* appointments */
  listAppointments: (params: { date?: string; status?: string; limit?: number; offset?: number } = {}) =>
    request<{ appointments: ApiAppointment[]; pagination: ApiPagination }>(
      `/api/doctor/appointments${queryString(params)}`,
    ),

  startAppointment: (id: string) =>
    request<{ appointment: ApiAppointment }>(`/api/doctor/appointments/${id}/start`, { method: "POST" }),

  completeAppointment: (id: string) =>
    request<{ appointment: ApiAppointment }>(`/api/doctor/appointments/${id}/complete`, { method: "POST" }),

  /* consultations */
  listConsultations: (params: { status?: string; appointmentId?: string } = {}) =>
    request<{ consultations: ApiConsultationSummary[] }>(
      `/api/doctor/consultations${queryString({
        status: params.status,
        appointment_id: params.appointmentId,
      })}`,
    ),

  getConsultation: (id: string) =>
    request<{ consultation: Record<string, unknown> }>(`/api/doctor/consultations/${id}`),

  getConsultationWorkflow: (id: string) =>
    request<ApiConsultationWorkflow>(`/api/doctor/consultations/${id}/workflow`),

  startConsultation: (id: string) =>
    request<{ consultation: Record<string, unknown> }>(`/api/doctor/consultations/${id}/start`, {
      method: "POST",
    }),

  completeConsultation: (id: string) =>
    request<{ consultation: Record<string, unknown> }>(`/api/doctor/consultations/${id}/complete`, {
      method: "POST",
    }),

  /* consent + recording */
  createConsent: (
    consultationId: string,
    body: {
      consentType: ApiConsentType;
      status: "granted" | "declined";
      method: "in_person_verbal" | "patient_portal" | "written";
      note?: string;
    },
  ) =>
    request<{ consent: ApiConsent }>(
      `/api/doctor/consultations/${consultationId}/consents`,
      {
        method: "POST",
        body: JSON.stringify({
          consent_type: body.consentType,
          status: body.status,
          method: body.method,
          notes: body.note,
        }),
      },
    ),

  revokeConsent: (consultationId: string, consentId: string, body: { reason?: string } = {}) =>
    request<{ consent: ApiConsent }>(
      `/api/doctor/consultations/${consultationId}/consents/${consentId}/revoke`,
      { method: "POST", body: JSON.stringify({ revocation_reason: body.reason }) },
    ),

  registerRecording: (
    consultationId: string,
    body: {
      storageProvider: string;
      storageKey: string;
      mimeType: string;
      sizeBytes?: number;
      durationSeconds?: number;
      recordedStartedAt?: string;
      recordedEndedAt?: string;
    },
  ) =>
    request<{ recording: ApiRecording }>(
      `/api/doctor/consultations/${consultationId}/recordings`,
      {
        method: "POST",
        body: JSON.stringify({
          storage_provider: body.storageProvider,
          storage_key: body.storageKey,
          mime_type: body.mimeType,
          size_bytes: body.sizeBytes,
          duration_seconds: body.durationSeconds,
          recorded_started_at: body.recordedStartedAt,
          recorded_ended_at: body.recordedEndedAt,
        }),
      },
    ),

  /* transcripts */
  registerSyntheticRecording: (id: string) => request<{ recording: { id: string } }>(`/api/doctor/consultations/${id}/recordings`, {
    method: "POST", body: JSON.stringify({ storage_provider: "synthetic_memory", mime_type: "audio/wav" }),
  }),
  uploadSyntheticFixture: (id: string, recordingId: string) => request<{ recording: { id: string; status: string } }>(`/api/doctor/consultations/${id}/recordings/${recordingId}/fixture`, { method: "POST" }),
  uploadRecordingAudio: (id: string, recordingId: string, file: Blob) => request<{ recording: { id: string; status: string } }>(`/api/doctor/consultations/${id}/recordings/${recordingId}/audio`, { method: "PUT", headers: { "Content-Type": "audio/wav" }, body: file }),
  transcribeRecording: (id: string, recordingId: string) => request<unknown>(`/api/doctor/consultations/${id}/recordings/${recordingId}/transcribe`, { method: "POST" }),
  listConsultationTranscripts: (consultationId: string) =>
    request<{ transcripts: ApiTranscript[] }>(
      `/api/doctor/consultations/${consultationId}/transcripts`,
    ),

  createTranscript: (body: { consultationId: string; content: string }) =>
    request<{ transcript: ApiTranscript; version: ApiTranscriptVersion }>(
      "/api/doctor/transcripts",
      {
        method: "POST",
        body: JSON.stringify({ consultation_id: body.consultationId, content: body.content }),
      },
    ),

  createTranscriptVersion: (transcriptId: string, content: string) =>
    request<{ version: ApiTranscriptVersion }>(`/api/doctor/transcripts/${transcriptId}/versions`, {
      method: "POST",
      body: JSON.stringify({ content }),
    }),

  reviewTranscriptVersion: (
    versionId: string,
    body: { decision: "approved" | "rejected"; note?: string },
  ) =>
    request<{ version: ApiTranscriptVersion }>(
      `/api/doctor/transcript-versions/${versionId}/review`,
      { method: "POST", body: JSON.stringify({ decision: body.decision, note: body.note }) },
    ),

  /**
   * Queue Agent 1 for an approved transcript version. 202 means the execution
   * was queued, not that reports exist; 503 means no provider is configured.
   * `generation_id` is the server's idempotency intent: one UUID per explicit
   * generation request, so a retried HTTP call cannot create a duplicate job.
   */
  regenerateReports: (versionId: string, generationId?: string) =>
    request<{ queued: boolean; duplicate: boolean }>(
      `/api/doctor/transcript-versions/${encodeURIComponent(versionId)}/regenerate`,
      {
        method: "POST",
        body: JSON.stringify({
          generation_id:
            generationId ??
            (typeof crypto !== "undefined" && "randomUUID" in crypto
              ? crypto.randomUUID()
              : `${Date.now()}-${Math.random().toString(16).slice(2)}`),
        }),
      },
    ),

  /* reports */
  createReportVersion: (reportId: string, body: { content: Record<string, unknown>; source_transcript_version_id: string; content_schema_version: string; rendered_text?: string }) =>
    request<{ version: ApiReportVersion }>(`/api/doctor/reports/${reportId}/versions`, { method: "POST", body: JSON.stringify(body) }),
  withdrawReport: (reportId: string, reason: string) =>
    request<{ report: ApiReport }>(`/api/doctor/reports/${reportId}/withdraw`, { method: "POST", body: JSON.stringify({ reason }) }),
  reviewReportVersion: (
    versionId: string,
    body: { decision: "approved" | "rejected"; note?: string },
  ) =>
    request<{ version: ApiReportVersion }>(`/api/doctor/report-versions/${versionId}/review`, {
      method: "POST",
      body: JSON.stringify({ decision: body.decision, note: body.note }),
    }),

  publishReport: (reportId: string, versionId: string) =>
    request<{ report: ApiReport }>(`/api/doctor/reports/${reportId}/publish`, {
      method: "POST",
      body: JSON.stringify({ version_id: versionId }),
    }),

  /* proposals + follow-ups */
  reviewProposal: (
    proposalId: string,
    body: { decision: "approved" | "rejected"; note?: string },
  ) =>
    request<{ proposal: ApiProposal }>(`/api/doctor/proposals/${proposalId}/review`, {
      method: "POST",
      body: JSON.stringify({ decision: body.decision, note: body.note }),
    }),

  applyProposal: (proposalId: string) =>
    request<{ proposal: ApiProposal }>(`/api/doctor/proposals/${proposalId}/apply`, {
      method: "POST",
    }),

  acceptFollowUp: (followUpId: string, note?: string) =>
    request<{ followUp: ApiFollowUp }>(`/api/doctor/follow-ups/${followUpId}/accept`, {
      method: "POST",
      body: JSON.stringify({ note }),
    }),

  declineFollowUp: (followUpId: string, note?: string) =>
    request<{ followUp: ApiFollowUp }>(`/api/doctor/follow-ups/${followUpId}/decline`, {
      method: "POST",
      body: JSON.stringify({ note }),
    }),

  /* patient chart */
  getPatientRecord: (patientId: string) =>
    request<ApiPatientRecord>(`/api/doctor/patients/${patientId}/record`),

  listPatientProposals: (patientId: string) =>
    request<{ proposals: Record<string, unknown>[] }>(`/api/doctor/patients/${patientId}/proposals`),

  listPatientFollowUps: (patientId: string) =>
    request<{ followUps: Record<string, unknown>[] }>(`/api/doctor/patients/${patientId}/follow-ups`),

  /* medical AI */
  ragQuery: (body: { question: string; patientId?: string; conversationId?: string; limit?: number }) =>
    request<{ query: ApiRagQuery; citations: ApiRagCitation[] }>("/api/reference/rag/query", {
      method: "POST",
      body: JSON.stringify({
        question: body.question,
        patient_id: body.patientId,
        conversation_id: body.conversationId,
        limit: body.limit,
      }),
    }),

  listConversations: (patientId?: string) =>
    request<{ conversations: ApiRagConversation[] }>(
      `/api/reference/rag/conversations${queryString({ patient_id: patientId })}`,
    ),

  getConversation: (id: string) =>
    request<{
      conversation: {
        id: string;
        patientId: string | null;
        title: string;
        startedAt: string | null;
        lastAt: string | null;
        messages: (ApiRagQuery & { citations: ApiRagCitation[] })[];
      };
    }>(`/api/reference/rag/conversations/${id}`),

  /* patient-uploaded documents (care-access enforced server-side) */
  listPatientDocuments: (patientId: string, params: { limit?: number; offset?: number } = {}) =>
    request<{ documents: ApiPatientDocument[]; pagination: ApiPagination }>(
      `/api/doctor/patients/${patientId}/documents${queryString(params)}`,
    ),

  getPatientDocument: (documentId: string) =>
    request<{ document: ApiPatientDocument & { ocrText?: string | null } }>(
      `/api/doctor/documents/${documentId}`,
    ),

  listOcrReviews: (documentId: string) => request<{ versionId: string; reviews: ApiOcrReview[] }>(`/api/doctor/documents/${encodeURIComponent(documentId)}/ocr-reviews`),
  saveOcrReview: (documentId: string, body: ApiOcrReviewInput) => request<{ review: ApiOcrReview }>(`/api/doctor/documents/${encodeURIComponent(documentId)}/ocr-reviews`, { method: "POST", body: JSON.stringify(body) }),

  /** Re-queue processing for a document whose OCR or indexing failed. */
  retryPatientDocument: (documentId: string) =>
    request<{ success: boolean; document: ApiPatientDocument }>(
      `/api/doctor/documents/${encodeURIComponent(documentId)}/retry`,
      { method: "POST" },
    ),

  /* AI scheduling review — only runs this doctor owns */
  listSchedulingReviews: (status: "pending" | "approved" | "rejected" | "all" = "pending") =>
    request<{ reviews: ApiSchedulingReview[]; count: number }>(
      `/api/doctor/ai-scheduling/reviews${queryString({ status })}`,
    ),

  getSchedulingReview: (id: string) =>
    request<{ review: ApiSchedulingReview }>(`/api/doctor/ai-scheduling/reviews/${id}`),

  decideSchedulingReview: (id: string, body: { decision: "approved" | "rejected"; note?: string }) =>
    request<{ review: ApiSchedulingReview }>(
      `/api/doctor/ai-scheduling/reviews/${id}/decision`,
      { method: "POST", body: JSON.stringify({ decision: body.decision, note: body.note }) },
    ),

  /* medical AI — generated answers from the patient's indexed documents */
  medicalRagAsk: (
    patientId: string,
    body: { question: string; conversationId?: string | null; clientRequestId?: string; filters?: MedicalRagFilters },
  ) =>
    request<ApiMedicalRagAnswer>(`/api/doctor/patients/${patientId}/rag/ask`, {
      method: "POST",
      body: JSON.stringify({
        question: body.question,
        client_request_id: body.clientRequestId,
        conversation_id: body.conversationId || undefined,
        optional_filters: filtersToBody(body.filters),
      }),
    }),

  medicalRagSources: (patientId: string) => request<{sources:{documentId:string;label:string}[]}>(`/api/doctor/patients/${patientId}/rag/sources`),

  medicalRagSummary: (
    patientId: string,
    body: { language?: "en" | "ar"; maxDocuments?: number; filters?: MedicalRagFilters } = {},
  ) =>
    request<ApiMedicalRagSummary>(`/api/doctor/patients/${patientId}/rag/summary`, {
      method: "POST",
      body: JSON.stringify({
        language: body.language,
        max_documents: body.maxDocuments,
        optional_filters: filtersToBody(body.filters),
      }),
    }),

  listMedicalRagConversations: (patientId: string) =>
    request<{ conversations: ApiMedicalRagConversation[] }>(
      `/api/doctor/patients/${patientId}/rag/conversations`,
    ),

  getMedicalRagConversation: (conversationId: string) =>
    request<{ conversation: ApiMedicalRagConversationThread }>(
      `/api/doctor/rag/conversations/${conversationId}`,
    ),
};

export type ApiMedicalRagConversation = {
  id: string;
  patientId: string;
  title: string;
  messages: number;
  startedAt: string | null;
  lastAt: string | null;
};

export type ApiMedicalRagConversationThread = {
  id: string;
  patientId: string;
  title: string;
  startedAt: string | null;
  lastAt: string | null;
  messages: {
    id: string;
    question: string;
    answer: string | null;
    answerStatus: string;
    citationMapping?: boolean;
    clientRequestId?: string | null;
    filters?: {document_id?:string;doc_type?:string;date_from?:string;date_to?:string} | null;
    createdAt: string | null;
    sources: (ApiMedicalRagSource & { sourceLabel?: string | null })[];
  }[];
};

/**
 * The RAG accepts `doc_type` and `date_from` only. Anything else is a defect in
 * the UI, so it is dropped here rather than sent upstream.
 */
function filtersToBody(filters?: MedicalRagFilters) {
  if (!filters) return undefined;
  const body: Record<string, string> = {};
  if (filters.docType) body.doc_type = filters.docType;
  if (filters.dateFrom) body.date_from = filters.dateFrom;
  if (filters.dateTo) body.date_to = filters.dateTo;
  if (filters.documentId) body.document_id = filters.documentId;
  return Object.keys(body).length > 0 ? body : undefined;
}

/**
 * Human-readable message for a failed call, including the backend error code so
 * a clinical gate (`consent_required`, `clinical_access_denied`) is never shown
 * as a generic failure.
 */
export function messageFor(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.code === "clinical_access_denied") {
      return "You are not authorized to access this patient's record.";
    }
    return error.message || fallback;
  }
  return fallback;
}
