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

export { ApiError };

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
};

export type ApiDashboard = {
  doctor: ApiDoctorIdentity;
  today: string;
  generatedAt: string;
  counts: ApiDashboardCounts;
  todayAppointments: ApiTodayAppointment[];
  statusSplit: { status: string; count: number; percent: number }[];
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
  reason?: string | null;
  startsAt?: string | null;
  createdAt?: string | null;
};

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
    tests: Record<string, unknown>[];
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
  /* overview + directory */
  getDashboard: () => request<ApiDashboard>("/api/doctor/dashboard"),

  listPatients: (params: { q?: string; limit?: number; offset?: number } = {}) =>
    request<ApiPatientList>(`/api/doctor/patients${queryString(params)}`),

  /* own workspace */
  getMe: () => request<{ doctor: Record<string, unknown> }>("/api/doctor/me"),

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
  listConsultations: (params: { status?: string } = {}) =>
    request<{ consultations: ApiConsultationSummary[] }>(
      `/api/doctor/consultations${queryString(params)}`,
    ),

  getConsultation: (id: string) =>
    request<{ consultation: Record<string, unknown> }>(`/api/doctor/consultations/${id}`),

  startConsultation: (id: string) =>
    request<{ consultation: Record<string, unknown> }>(`/api/doctor/consultations/${id}/start`, {
      method: "POST",
    }),

  completeConsultation: (id: string) =>
    request<{ consultation: Record<string, unknown> }>(`/api/doctor/consultations/${id}/complete`, {
      method: "POST",
    }),

  /* consent + recording */
  createConsent: (consultationId: string, body: { consentType: string; method?: string }) =>
    request<{ consent: Record<string, unknown> }>(
      `/api/doctor/consultations/${consultationId}/consents`,
      { method: "POST", body: JSON.stringify(body) },
    ),

  revokeConsent: (consultationId: string, consentId: string, body: { reason?: string } = {}) =>
    request<{ consent: Record<string, unknown> }>(
      `/api/doctor/consultations/${consultationId}/consents/${consentId}/revoke`,
      { method: "POST", body: JSON.stringify(body) },
    ),

  registerRecording: (
    consultationId: string,
    body: { mimeType: string; sizeBytes: number; durationSeconds: number; storageKey?: string },
  ) =>
    request<{ recording: Record<string, unknown> }>(
      `/api/doctor/consultations/${consultationId}/recordings`,
      { method: "POST", body: JSON.stringify(body) },
    ),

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
};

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
