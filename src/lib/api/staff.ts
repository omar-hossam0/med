/**
 * Staff (reception) API client.
 *
 * Mirrors the doctor client: session cookie, CSRF echo for mutations, and the
 * backend error envelope translated into `ApiError`.
 *
 * Only this module knows endpoint paths. Components consume `staffApi` and the
 * adapters in `src/lib/receptionist/adapters.ts` map responses onto UI types.
 */

import { ApiError, request } from "./admin";

export { ApiError };


/* ---------------------------------------------------- AI scheduling shapes -- */

export type ApiAiSchedulingRunRow = {
  id: string;
  runId: string;
  appointmentId: string;
  patientName: string | null;
  doctorId: string;
  doctorName: string | null;
  consultationType: "in_person" | "online";
  appointmentVersion: number;
  appointmentStatus: string;
  expiresAt: string | null;
  timezone: string;
  bookedAppointmentId: string | null;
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
  canReplace: boolean;
  queueStatus: ApiAiSchedulingQueueStatus;
  actionReasonCode: string;
};

export type ApiAiSchedulingQueueStatus = "awaiting_review" | "ready_to_confirm" | "needs_attention" | "confirmed" | "history";
type SchedulingPagination = { total: number; limit: number; offset: number; hasMore: boolean };

export type ApiAiSchedulingRunSummary = {
  id: string;
  status: "pending" | "completed" | "failed" | "superseded";
  doctorId?: string;
  doctorName?: string | null;
  createdAt?: string | null;
  clinicLocationId?: string | null;
  consultationType?: string;
  windowFrom?: string;
  windowTo?: string;
  eligibleCount: number;
  slotCount: number;
  proposalCount?: number;
  reviewRequiredCount?: number;
  waitingListCount?: number;
  escalationCount?: number;
  invalidatedCount?: number;
  generatedAt: string | null;
  expiresAt: string | null;
  timezone?: string;
  errorCode?: string | null;
  model?: string | null;
};

export type ApiAiSchedulingEligible = {
  appointmentId: string;
  patientName: string;
  requestedAt: string | null;
  status: string;
  version: number;
};

export type ApiAiSchedulingReadiness = {
  enabled: boolean;
  configured: boolean;
  allowRealPatients: boolean;
  reachable: boolean;
  status: string | null;
  model: string | null;
  providerVerified: boolean;
  lastProviderSuccessAt: string | null;
  errorCode?: string;
};

/* ------------------------------------------------------------------ shapes -- */

export type ApiStaffProfile = {
  id: string;
  fullName: string;
  email: string;
  accountStatus: string;
  jobTitle: string | null;
  department: string | null;
  employmentId: string | null;
  phone: string | null;
  workShift: string | null;
  primaryLocationId: string | null;
  locationName: string | null;
  joinedAt: string | null;
};

export type ApiPagination = {
  total: number;
  limit: number;
  offset: number;
  returned: number;
  hasMore: boolean;
};

/** One appointment as serializeAppointment emits it for staff. */
export type ApiAppointment = {
  id: string;
  reference: string;
  doctorId: string;
  doctorName: string | null;
  specialty: string | null;
  startsAt: string | null;
  endsAt: string | null;
  durationMinutes: number;
  consultationType: "In-Person" | "Online";
  status: string;
  rawStatus: string;
  statusLabel: string;
  pendingConfirmation: boolean;
  confirmed: boolean;
  version: number;
  reason?: string;
  notes?: string;
  cancellationReason?: string;
  location: string | null;
  address: string | null;
  createdAt: string | null;
  visitType: string | null;
  visitTypeLabel: string | null;
  room: string | null;
  checkedInAt: string | null;
  waitingAt: string | null;
  waitMinutes: number | null;
  patientId?: string | null;
  patientName?: string | null;
  patientReference?: string | null;
  internalNotes?: string | null;
};

export type ApiPatient = {
  id: string;
  patientCode: string | null;
  fullName: string;
  email: string;
  accountStatus: string;
  statusLabel: string;
  dateOfBirth: string | null;
  age: number | null;
  phone: string | null;
  gender: string | null;
  address: string | null;
  profileCompletedAt: string | null;
  registeredAt: string | null;
  lastVisitAt: string | null;
  visitCount: number;
};

export type ApiDoctor = {
  id: string;
  name: string;
  title: string;
  specialty: string;
  departmentId: string | null;
  department: string;
  verified: boolean;
  years: number;
  experience: string;
  bio: string;
  clinic: string;
  address: string;
  city: string;
  supportsInPerson: boolean;
  supportsOnline: boolean;
  photoUrl: string | null;
  weekly: Record<string, { start: string; end: string }[]>;
};

export type ApiSlot = {
  startsAt: string;
  endsAt: string;
  time: string;
  available: boolean;
};

export type ApiNote = {
  id: string;
  appointmentId: string;
  authorId: string;
  authorName: string | null;
  body: string;
  createdAt: string;
};

export type ApiTimelineEntry = {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  reason: string | null;
  changedByUserId: string | null;
  changeSource: string | null;
  changedAt: string;
};

export type ApiDashboard = {
  todayTotal: number;
  pendingRequests: number;
  fixedRequests: number;
  flexibleRequests: number;
  confirmedToday: number;
  checkedIn: number;
  waiting: number;
  inConsultation: number;
  completedToday: number;
  noShowsToday: number;
  cancelledToday: number;
  timezone: string;
  today: string;
};

export type ApiActivity = {
  id: string;
  kind: string;
  text: string;
  meta: {
    fromStatus: string | null;
    toStatus: string | null;
    changeSource: string | null;
    actorName: string | null;
  };
  occurredAt: string;
};

export type ApiOverviewDoctor = {
  id: string;
  name: string;
  specialty: string | null;
  photoUrl: string | null;
  status: "available" | "in_consultation";
};

export type ApiDashboardResponse = {
  dashboard: ApiDashboard;
  todayAppointments: ApiAppointment[];
  queue: { checkedIn: number; waiting: number; inConsultation: number; completed: number };
  recentActivity: ApiActivity[];
  doctors: ApiOverviewDoctor[];
};

export type ApiFollowUpProposal = {
  id: string;
  status: string;
  proposedStartAt: string | null;
  proposedEndAt: string | null;
  consultationType: string;
  expiresAt: string | null;
  bookedAppointmentId: string | null;
};

export type ApiFollowUp = {
  id: string;
  stage: string;
  status: string;
  recommendation: string;
  recommendedIntervalDays: number | null;
  dueOn: string | null;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  specialty: string | null;
  createdAt: string;
  proposals: ApiFollowUpProposal[];
};

export type ApiInvitationResult = {
  sent: boolean;
  reason: string | null;
  expiresAt: string | null;
};

/* ------------------------------------------------------------- query types -- */

export type AppointmentListQuery = {
  request_mode?: "fixed" | "flexible";
  tab?: "all" | "today" | "upcoming" | "pending" | "queue" | "follow_ups";
  status?: string;
  doctor_id?: string;
  patient?: string;
  date?: string;
  from?: string;
  to?: string;
  visit_type?: string;
  limit?: number;
  offset?: number;
};

export type PatientListQuery = {
  q?: string;
  gender?: string;
  status?: string;
  category?: "all" | "active" | "inactive";
  limit?: number;
  offset?: number;
};

function qs(params: Record<string, string | number | undefined | null>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  body: JSON.stringify(body),
});

const patch = (body: unknown): RequestInit => ({
  method: "PATCH",
  body: JSON.stringify(body),
});

/* -------------------------------------------------------------------- api -- */

export const staffApi = {
  getMe: () => request<{ profile: ApiStaffProfile }>("/api/staff/me"),

  getDashboard: () => request<ApiDashboardResponse>("/api/staff/dashboard"),

  /* patients */
  listPatients: (query: PatientListQuery = {}) =>
    request<{
      patients: ApiPatient[];
      pagination: ApiPagination;
      counts: { all: number; active: number; inactive: number };
    }>(`/api/staff/patients${qs(query as Record<string, string | number | undefined>)}`),

  getPatient: (id: string) => request<{ patient: ApiPatient }>(`/api/staff/patients/${id}`),

  listPatientAppointments: (id: string, query: { tab?: string; limit?: number; offset?: number } = {}) =>
    request<{ appointments: ApiAppointment[]; pagination: ApiPagination }>(
      `/api/staff/patients/${id}/appointments${qs(query)}`,
    ),

  registerPatient: (body: {
    full_name: string;
    email: string;
    date_of_birth?: string;
    gender?: string;
    phone?: string;
    address?: string;
  }) => request<{ patient: ApiPatient; invitation: ApiInvitationResult }>("/api/staff/patients", json(body)),

  updatePatient: (
    id: string,
    body: {
      full_name?: string;
      date_of_birth?: string;
      gender?: string;
      phone?: string;
      address?: string;
      email?: string;
    },
  ) => request<{ patient: ApiPatient }>(`/api/staff/patients/${id}`, patch(body)),

  resendInvitation: (id: string) =>
    request<{ invitation: ApiInvitationResult }>(`/api/staff/patients/${id}/invitations`, json({})),

  /* appointments */
  listAppointments: (query: AppointmentListQuery = {}) =>
    request<{
      appointments: ApiAppointment[];
      pagination: ApiPagination;
      counts: {
        all: number;
        today: number;
        upcoming: number;
        pending: number;
        queue: number;
        followUps: number;
      };
      timezone: string;
      today: string;
    }>(`/api/staff/appointments${qs(query as Record<string, string | number | undefined>)}`),

  getAppointment: (id: string) =>
    request<{ appointment: ApiAppointment; timeline: ApiTimelineEntry[]; timezone: string }>(
      `/api/staff/appointments/${id}`,
    ),

  createAppointment: (body: {
    patient_id: string;
    doctor_id: string;
    consultation_type: "in_person" | "online";
    visit_type?: string;
    scheduled_start_at: string;
    scheduled_end_at: string;
    clinic_location_id?: string;
    reason?: string;
    room?: string;
  }) => request<{ appointment: ApiAppointment }>("/api/staff/appointments", json(body)),

  schedule: (id: string, body: { scheduled_start_at: string; scheduled_end_at: string; version?: number }) =>
    request<{ appointment: ApiAppointment }>(`/api/staff/appointments/${id}/schedule`, patch(body)),

  confirm: (id: string, version?: number) =>
    request<{ appointment: ApiAppointment }>(
      `/api/staff/appointments/${id}/confirm`,
      json({ version }),
    ),

  checkIn: (id: string, version?: number, room?: string) =>
    request<{ appointment: ApiAppointment }>(
      `/api/staff/appointments/${id}/check-in`,
      json({ version, room }),
    ),

  wait: (id: string, version?: number) =>
    request<{ appointment: ApiAppointment }>(`/api/staff/appointments/${id}/wait`, json({ version })),

  start: (id: string, version?: number) =>
    request<{ appointment: ApiAppointment }>(`/api/staff/appointments/${id}/start`, json({ version })),

  complete: (id: string, version?: number) =>
    request<{ appointment: ApiAppointment }>(
      `/api/staff/appointments/${id}/complete`,
      json({ version }),
    ),

  noShow: (id: string, version?: number) =>
    request<{ appointment: ApiAppointment }>(
      `/api/staff/appointments/${id}/no-show`,
      json({ version }),
    ),

  reschedule: (
    id: string,
    body: {
      version: number;
      scheduled_start_at: string;
      scheduled_end_at: string;
      reason?: string;
      room?: string;
    },
  ) =>
    request<{ appointment: ApiAppointment; supersededAppointmentId: string }>(
      `/api/staff/appointments/${id}/reschedule`,
      json(body),
    ),

  cancel: (id: string, body: { version: number; cancellation_reason: string; notes?: string }) =>
    request<{ appointment: ApiAppointment }>(`/api/staff/appointments/${id}/cancel`, json(body)),

  updateInternalNotes: (id: string, body: { internal_notes: string; version: number }) =>
    request<{ appointment: ApiAppointment }>(`/api/staff/appointments/${id}/notes`, patch(body)),

  /* notes */
  listNotes: (appointmentId: string) =>
    request<{ notes: ApiNote[] }>(`/api/staff/appointments/${appointmentId}/notes`),

  addNote: (appointmentId: string, body: string) =>
    request<{ note: ApiNote }>(`/api/staff/appointments/${appointmentId}/notes`, json({ body })),

  /* doctors and slots */
  listDoctors: (query: { search?: string; specialty?: string; department?: string } = {}) =>
    request<{ doctors: ApiDoctor[]; total: number }>(`/api/staff/doctors${qs(query)}`),

  getSlots: (query: { doctor_id: string; date: string; consultation_type: "in_person" | "online" }) =>
    request<{ date: string; consultation_type: string; timezone: string; slots: ApiSlot[] }>(
      `/api/staff/availability/slots${qs(query)}`,
    ),

  /* follow-ups */
  listFollowUps: (query: { stage?: string; q?: string; limit?: number; offset?: number } = {}) =>
    request<{
      followUps: ApiFollowUp[];
      pagination: ApiPagination;
      counts: {
        recommended: number;
        awaitingSelection: number;
        readyToBook: number;
        booked: number;
        completed: number;
        other: number;
      };
    }>(`/api/staff/follow-ups${qs(query)}`),

  /** Book a SELECTED proposal; the backend revalidates the exact slot. */
  bookFollowUpProposal: (proposalId: string, notes?: string) =>
    request<{ appointment: ApiAppointment }>(
      `/api/staff/appointment-proposals/${proposalId}/book`,
      json({ notes }),
    ),

  /* ------------------------------------------------ AI smart scheduling --- */
  /**
   * Eligibility preview. Operational metadata only — the backend never returns
   * case descriptions or AI reasoning to a receptionist.
   */
  aiSchedulingEligible: (query: {
    doctor_id: string;
    consultation_type: "in_person" | "online";
    from: string;
    to: string;
    clinic_location_id?: string;
  }) =>
    request<{
      eligibleRequests: ApiAiSchedulingEligible[];
      eligibleCount: number;
      availableSlotCount: number;
      scheduler: { enabled: boolean; configured: boolean; allowRealPatients: boolean };
    }>(`/api/staff/ai-scheduling/eligible-requests${qs(query)}`),

  aiSchedulingReadiness: () => request<ApiAiSchedulingReadiness>("/api/staff/ai-scheduling/health"),

  /** Generate a batch. The backend builds the payload from authorized records. */
  aiSchedulingCreateRun: (body: {
    doctor_id: string;
    consultation_type: "in_person" | "online";
    from: string;
    to: string;
    clinic_location_id?: string;
    replace_proposal_id?: string;
  }) =>
    request<{
      run: ApiAiSchedulingRunSummary;
      results: ApiAiSchedulingRunRow[];
      message?: string;
    }>("/api/staff/ai-scheduling/runs", json(body)),

  aiSchedulingGetRun: (id: string) =>
    request<{ run: ApiAiSchedulingRunSummary; results: ApiAiSchedulingRunRow[] }>(
      `/api/staff/ai-scheduling/runs/${id}`,
    ),

  aiSchedulingListRuns: (query: { doctor_id?: string; status?: ApiAiSchedulingRunSummary["status"]; limit?: number; offset?: number } = {}) =>
    request<{ runs: ApiAiSchedulingRunSummary[]; pagination: SchedulingPagination }>(`/api/staff/ai-scheduling/runs${qs(query)}`),

  aiSchedulingListProposals: (query: { doctor_id?: string; status?: ApiAiSchedulingQueueStatus; appointment_id?: string; proposal_id?: string; run_id?: string; limit?: number; offset?: number } = {}) =>
    request<{ proposals: ApiAiSchedulingRunRow[]; counts: Record<ApiAiSchedulingQueueStatus, number>; pagination: SchedulingPagination }>(`/api/staff/ai-scheduling/proposals${qs(query)}`),

  /** Confirm one clinically approved proposal through the existing booking path. */
  aiSchedulingConfirm: (proposalId: string, version: number) =>
    request<{ appointment: ApiAppointment; proposal: { id: string; proposalStatus: string } }>(
      `/api/staff/ai-scheduling/proposals/${proposalId}/confirm`,
      json({ version }),
    ),
};


/** Cancellation reasons accepted by POST /appointments/:id/cancel. */
export const CANCELLATION_REASONS = [
  "Schedule conflict",
  "Feeling better",
  "Found another provider",
  "Financial reasons",
  "Other",
] as const;
