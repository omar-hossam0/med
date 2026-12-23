/**
 * Patient API client.
 *
 * Every call reuses the shared transport exported by `admin.ts` (`request`):
 * same `credentials: "include"` session cookie, same `x-csrf-token` echo from
 * the readable `medora_csrf` cookie, same `ApiError` shape. There is no second
 * networking layer.
 *
 * Types mirror the actual backend serializers documented in
 * `docs/PATIENT_API_HANDOFF.md`. Nothing here is invented: fields that the
 * backend does not return are absent, and fields that are always empty
 * (`vitals`, `patientMessages`) are typed as empty arrays rather than `any`.
 */
import { request, requestForm, ApiError, type Pagination } from "./admin";

export { ApiError };
export type { Pagination };

/** Patient detail and both roles' document lists contain metadata only. */
export type PatientDocument = {
  id: string;
  patientUserId: string;
  uploadedByUserId: string;
  type: DocumentType;
  typeLabel: string;
  date: string | null;
  title: string | null;
  status: DocumentStatus;
  version: {
    id: string;
    number: number;
    mimeType: string;
    sizeBytes: number;
    pageCount: number | null;
  } | null;
  ocr: {
    engine: string | null;
    pages: number | null;
    pageLineCounts?: number[] | null;
    detectedType: DocumentType | null;
    detectedTypeLabel: string | null;
    extractedDate: string | null;
    typeMismatch: boolean;
    dateMismatch: boolean;
    hasText: boolean;
    errorCode: string | null;
    errorMessage: string | null;
    attempts: number;
  };
  rag: {
    status: "not_started" | "not_configured" | "pending" | "indexed" | "failed";
    attempts: number;
    errorCode: string | null;
    errorMessage: string | null;
    requestedAt: string | null;
  };
  createdAt: string;
  updatedAt: string;
};

/* ------------------------------------------------------------------ */
/* Primitives                                                          */
/* ------------------------------------------------------------------ */

/** `status` is the tab bucket; `rawStatus`/`statusLabel` are the real state. */
export type AppointmentBucket = "Upcoming" | "Completed" | "Cancelled";

export type RawAppointmentStatus =
  | "requested"
  | "pending_confirmation"
  | "confirmed"
  | "checked_in"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "no_show"
  | "rescheduled";

export type ConsultationType = "In-Person" | "Online";

export type PatientProfile = {
  id: string;
  full_name: string;
  email: string;
  date_of_birth: string | null;
  phone: string | null;
  gender: "female" | "male" | "non_binary" | "prefer_not_to_say" | null;
  profile_completed_at: string | null;
  completed: boolean;
};

/**
 * Only these three fields are accepted by `PATCH /api/patient/profile`.
 * `null` clears a value; the backend stores NULL and recomputes completion.
 */
export type UpdateProfilePayload = {
  date_of_birth?: string | null;
  phone?: string | null;
  gender?: "female" | "male" | "non_binary" | "prefer_not_to_say" | null;
};

/* ------------------------------ directory ------------------------- */

export type DoctorWeekly = Record<string, { start: string; end: string }[]>;

export type DoctorSummary = {
  id: string;
  name: string;
  title: string;
  specialty: string;
  department: string;
  departmentId: string | null;
  verified: boolean;
  /** Always 0 — no review table exists. Not a rating. */
  rating: number;
  /** Always 0 — no review table exists. */
  reviews: number;
  years: number;
  experience: string;
  languages: string[];
  bio: string;
  tags: string[];
  services: string[];
  clinic: string;
  address: string;
  city: string;
  supportsInPerson: boolean;
  supportsOnline: boolean;
  photoUrl: string | null;
  featured: boolean;
  weekly: DoctorWeekly;
  patientReviews: unknown[];
};

export type Department = {
  /** The department slug — this is the identifier the backend returns. */
  id: string;
  name: string;
  icon: string;
  tone: string;
  blurb: string;
};

export type AvailabilitySlot = {
  startsAt: string;
  endsAt: string;
  /** Local `HH:MM` label rendered in the doctor's clinic time zone. */
  time: string;
  available: boolean;
};

/* ---------------------------- appointments ------------------------ */

export type PatientAppointment = {
  id: string;
  reference: string;
  doctorId: string;
  doctorName: string | null;
  specialty: string | null;
  startsAt: string | null;
  endsAt: string | null;
  durationMinutes: number;
  consultationType: ConsultationType;
  /** Coarse bucket used by the tabs. */
  status: AppointmentBucket;
  /** Exact persisted state. */
  rawStatus: RawAppointmentStatus;
  /** Human label for `rawStatus`. */
  statusLabel: string;
  /** True only while the request has not been accepted by staff. */
  pendingConfirmation: boolean;
  /** True once staff accepted it (confirmed or later). */
  confirmed: boolean;
  version: number;
  reason?: string;
  notes?: string;
  cancellationReason?: string;
  location: string | null;
  address: string | null;
  createdAt: string | null;
  timezone?: string;
  flexible?: boolean;
  schedulingProgress?: { stage: "request_received" | "awaiting_review" | "awaiting_confirmation" | "needs_scheduling" | "confirmed" | "closed"; updatedAt: string };
  rescheduledFromId?: string | null;
  replacementId?: string | null;
  relatedVisitId?: string | null;
};

export type TimelineEntry = {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  reason: string | null;
  changedByUserId: string | null;
  changeSource: string | null;
  changedAt: string | null;
};

export type CreateAppointmentPayload = {
  client_request_id?: string;
  doctor_id: string;
  consultation_type: "in_person" | "online";
  /** Required unless `flexible` is true. */
  requested_start_at?: string;
  requested_end_at?: string;
  /**
   * Ask for a SUGGESTED time instead of picking one. The appointment is stored
   * as a request with no slot; a time is proposed by AI Smart Scheduling and
   * only becomes real after clinical review and staff confirmation.
   */
  flexible?: boolean;
  reason?: string;
  patient_notes?: string;
  clinic_location_id?: string;
};

export type ReschedulePayload = {
  version: number;
  requested_start_at: string;
  requested_end_at: string;
  reason?: string;
};

export type CancelPayload = {
  version: number;
  cancellation_reason: string;
  notes?: string;
};

export const CANCEL_REASONS = [
  "Schedule conflict",
  "Feeling better",
  "Found another provider",
  "Financial reasons",
  "Other",
] as const;

/* ------------------------- medical information -------------------- */

export type RecordType =
  | "visit"
  | "prescription"
  | "lab"
  | "imaging"
  | "document"
  | "report";

export type MedicalRecordEntry = {
  key: string;
  type: RecordType;
  id: string;
  title: string;
  subtitle: string;
  facility: string;
  date: string;
  time?: string;
  status: string;
  searchText: string;
};

export type MedicalRecordFeed = {
  entries: MedicalRecordEntry[];
  stats: {
    total: number;
    visits: number;
    prescriptions: number;
    labs: number;
    reports: number;
    imaging: number;
    documents: number;
  };
  pagination: Pagination;
};

export type LabObservation = {
  name: string;
  value: string;
  unit: string;
  referenceRange: string;
  status: string;
};

export type LabTrend = {
  label: string;
  unit: string;
  range: [number, number];
  points: { date: string; value: number }[];
};

export type LabResult = {
  id: string;
  name: string;
  date: string;
  facility: string;
  category: string;
  /** "Pending" while the order has no final analyte — never "Normal". */
  status: "Normal" | "Abnormal" | "Pending";
  resultState: "ordered" | "resulted";
  doctorId?: string | null;
  relatedVisitId?: string;
  specimen: string;
  method: string;
  collectedAt: string | null;
  reportedAt: string | null;
  notes: string;
  results: LabObservation[];
  trends: LabTrend[];
};

export type LabResultDetail = LabResult & {
  reportId?: string;
  observations: LabObservation[];
};

/** Mirrors `serializeMedication` in the backend exactly. */
export type Medication = {
  id: string;
  prescriptionId: string;
  name: string;
  dosage: string;
  /** Not stored separately — always "" from the current schema. */
  strength: string;
  frequency: string;
  /** No administration ledger exists, so this is always []. */
  times: string[];
  duration: string;
  startDate: string;
  endDate: string;
  status: "Active" | "Completed" | "Expired";
  instructions: string[];
  /** No refill ledger exists — 0 is the true recorded count. */
  refillsRemaining: number;
  selfReported?: boolean;
};

/** Mirrors `serializePrescriptionRecord` in the backend exactly. */
export type PrescriptionRecord = {
  id: string;
  title: string;
  doctorId: string | null;
  date: string;
  status: "Active" | "Completed";
  relatedVisitId?: string;
  instructions: string[];
  notes?: string;
  fileIds: string[];
};

export type PrescriptionsResponse = {
  prescriptionRecords: PrescriptionRecord[];
  medications: Medication[];
  counts: {
    activePrescriptions: number;
    totalPrescriptions: number;
    currentMedications: number;
    refillsSoon: number;
    allPrescriptions: number;
    myMedications: number;
    history: number;
  };
  prescriptions: PrescriptionRecord[];
};

export type MedicationsResponse = {
  medications: Medication[];
  activeMedications: Medication[];
  todaySchedule: { medication: Medication; time: string; minutes: number }[];
};

export type PublishedReport = {
  id: string;
  title: string;
  date?: string;
  doctor?: string;
  specialty?: string;
  facility?: string;
  status?: string;
  publishedAt?: string | null;
  content?: unknown;
  sections?: import("@/lib/reportContent").ReportSection[];
  contentState?: import("@/lib/reportContent").ReportContentState;
  contentSchemaVersion?: string;
  renderedText?: string | null;
  [key: string]: unknown;
};

/* ------------------------------ follow-ups ------------------------ */

export type FollowUp = {
  id: string;
  patientUserId: string;
  doctorUserId: string;
  consultationId: string;
  recommendation: string;
  recommendedIntervalDays: number | null;
  dueOn: string | null;
  status:
    | "recommended"
    | "accepted"
    | "scheduling"
    | "scheduled"
    | "completed"
    | "declined"
    | "cancelled";
  createdAt: string | null;
};

export type AppointmentProposal = {
  id: string;
  followUpId: string | null;
  doctorId: string;
  consultationType: string;
  startsAt: string | null;
  endsAt: string | null;
  expiresAt: string | null;
  status:
    | "proposed"
    | "selected"
    | "booked"
    | "declined"
    | "expired"
    | "cancelled";
  bookedAppointmentId: string | null;
  createdAt: string | null;
  timezone?: string;
};

export type FollowUpsResponse = {
  followUps: FollowUp[];
  proposals: AppointmentProposal[];
};

/* ---------------------------- notifications ----------------------- */

export type PatientNotification = {
  id: string;
  category: string;
  channel: string;
  title: string;
  body: string;
  status: string;
  readAt: string | null;
  createdAt: string | null;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  icon: string;
  tone: string;
  text: string;
  time: string | null;
};

/* ------------------------------- dashboard ------------------------ */

export type DashboardNextAppointment = {
  id?: string;
  doctor: string;
  specialty: string;
  date: string;
  time: string;
  location: string;
  address: string;
  status?: RawAppointmentStatus;
  pendingConfirmation?: boolean;
  timezone?: string;
};

export type DashboardAppointment = {
  id: string;
  doctor: string;
  specialty: string;
  date: string;
  time: string;
  status: AppointmentBucket;
  startsAt: string | null;
  statusLabel?: string;
  pendingConfirmation?: boolean;
  timezone?: string;
};

export type DashboardCounts = {
  confirmedUpcomingAppointments: number;
  pendingRequests: number;
  completedVisits: number;
  publishedReports: number;
  activeMedications: number;
  resultedLabs: number;
  openFollowUps: number;
  pendingProposals: number;
  unreadNotifications: number;
};

export type DashboardStat = {
  key: string;
  label: string;
  value: number;
  icon: string;
  tone: string;
};

export type PatientDashboard = {
  patient: {
    id: string;
    firstName: string;
    lastName: string;
    fullName: string;
    role: string;
    avatar: string | null;
  };
  today: string;
  nextAppointment: DashboardNextAppointment | null;
  recentAppointments: DashboardAppointment[];
  activePrescriptions: {
    id: string;
    medication: string;
    dosage: string;
    status: string;
  }[];
  /** Always empty — no vitals table exists. */
  vitals: unknown[];
  quickActions: { key: string; label: string; icon: string }[];
  medicalRecords: {
    id: string;
    title: string;
    doctor: string;
    date: string;
    icon: string;
  }[];
  labResults: {
    id: string;
    name: string;
    date: string;
    status: string;
    icon: string;
    tone: string;
  }[];
  careTeam: { id: string; name: string; specialty: string }[];
  /** Always empty — no messaging table exists. */
  patientMessages: unknown[];
  unreadMessageCount: number;
  notifications: { unreadCount: number; recent: PatientNotification[] };
  followUps: {
    count: number;
    pendingProposals: number;
    items: {
      id: string;
      doctor: string;
      recommendation: string;
      dueOn: string | null;
      recommendedIntervalDays: number | null;
      status: string;
    }[];
  };
  counts: DashboardCounts;
  dashboardStats: DashboardStat[];
};

/* ------------------------------------------------------------------ */
/* Endpoints                                                           */
/* ------------------------------------------------------------------ */

function qs(
  params: Record<string, string | number | undefined | null>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export const patientApi = {
  /* ------------------------------ profile ------------------------- */
  getProfile(): Promise<{ success: boolean; profile: PatientProfile }> {
    return request("/api/patient/profile");
  },

  updateProfile(
    payload: UpdateProfilePayload,
  ): Promise<{ success: boolean; profile: PatientProfile }> {
    return request("/api/patient/profile", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  /* ----------------------------- dashboard ------------------------ */
  getDashboard(): Promise<{ success: boolean; dashboard: PatientDashboard }> {
    return request("/api/patient/dashboard");
  },

  /* ----------------------------- directory ------------------------ */
  listDoctors(
    params: {
      search?: string;
      specialty?: string;
      department?: string;
      location?: string;
      consultation_type?: "in_person" | "online";
    } = {},
  ): Promise<{ success: boolean; doctors: DoctorSummary[]; total: number }> {
    return request(`/api/patient/doctors${qs(params)}`);
  },

  getDoctor(id: string): Promise<{ success: boolean; doctor: DoctorSummary }> {
    return request(`/api/patient/doctors/${encodeURIComponent(id)}`);
  },

  listDepartments(): Promise<{ success: boolean; departments: Department[] }> {
    return request("/api/patient/departments");
  },

  /* ---------------------------- availability ---------------------- */
  getSlots(params: {
    doctor_id: string;
    date: string;
    consultation_type?: "in_person" | "online";
  }): Promise<{
    success: boolean;
    date: string;
    consultation_type: string | null;
    timezone: string;
    slots: AvailabilitySlot[];
  }> {
    return request(`/api/patient/availability/slots${qs(params)}`);
  },

  /* ---------------------------- appointments ---------------------- */
  listAppointments(
    params: {
      status?: string;
      tab?: "Upcoming" | "Completed" | "Cancelled";
      limit?: number;
      offset?: number;
    } = {},
  ): Promise<{
    success: boolean;
    appointments: PatientAppointment[];
    pagination: Pagination;
  }> {
    return request(`/api/patient/appointments${qs(params)}`);
  },

  getAppointment(id: string): Promise<{
    success: boolean;
    appointment: PatientAppointment;
    timeline: TimelineEntry[];
  }> {
    return request(`/api/patient/appointments/${encodeURIComponent(id)}`);
  },

  getTimeline(
    id: string,
  ): Promise<{ success: boolean; timeline: TimelineEntry[] }> {
    return request(
      `/api/patient/appointments/${encodeURIComponent(id)}/timeline`,
    );
  },

  createAppointment(
    payload: CreateAppointmentPayload,
  ): Promise<{
    success: boolean;
    appointment: PatientAppointment;
    /**
     * Present ONLY when the bounded booking-time triage returned Level 1.
     * Absence is not a medical all-clear.
     */
    emergency?: { level: number; message: string };
  }> {
    return request("/api/patient/appointments", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  rescheduleAppointment(
    id: string,
    payload: ReschedulePayload,
  ): Promise<{
    success: boolean;
    appointment: PatientAppointment;
    supersededAppointmentId: string;
  }> {
    return request(
      `/api/patient/appointments/${encodeURIComponent(id)}/reschedule`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  cancelAppointment(
    id: string,
    payload: CancelPayload,
  ): Promise<{ success: boolean; appointment: PatientAppointment }> {
    return request(
      `/api/patient/appointments/${encodeURIComponent(id)}/cancel`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  /* ------------------------- medical information ------------------ */
  getMedicalRecords(
    params: {
      type?: RecordType;
      search?: string;
      limit?: number;
      offset?: number;
    } = {},
  ): Promise<{ success: boolean } & MedicalRecordFeed> {
    return request(`/api/patient/medical-records${qs(params)}`);
  },

  getRecord(
    type: RecordType,
    id: string,
  ): Promise<{ success: boolean; record: Record<string, unknown> }> {
    return request(
      `/api/patient/medical-records/${encodeURIComponent(type)}/${encodeURIComponent(id)}`,
    );
  },

  listLabResults(
    params: {
      status?: "Normal" | "Abnormal" | "Pending";
      search?: string;
    } = {},
  ): Promise<{
    success: boolean;
    labResults: LabResult[];
    counts: {
      total: number;
      normal: number;
      attention: number;
      pending: number;
    };
  }> {
    return request(`/api/patient/lab-results${qs(params)}`);
  },

  getLabResult(
    id: string,
  ): Promise<{ success: boolean; labResult: LabResultDetail }> {
    return request(`/api/patient/lab-results/${encodeURIComponent(id)}`);
  },

  listPrescriptions(): Promise<{ success: boolean } & PrescriptionsResponse> {
    return request("/api/patient/prescriptions");
  },

  getPrescription(id: string): Promise<{
    success: boolean;
    prescription: Record<string, unknown>;
    prescriptionRecord: Record<string, unknown>;
    medications: Medication[];
  }> {
    return request(`/api/patient/prescriptions/${encodeURIComponent(id)}`);
  },

  listMedications(): Promise<{ success: boolean } & MedicationsResponse> {
    return request("/api/patient/medications");
  },

  /* ------------------------------- reports ------------------------ */
  listReports(): Promise<{ success: boolean; reports: PublishedReport[] }> {
    return request("/api/patient/reports");
  },

  getReport(
    id: string,
  ): Promise<{ success: boolean; report: PublishedReport }> {
    return request(`/api/patient/reports/${encodeURIComponent(id)}`);
  },

  /* ----------------------------- follow-ups ----------------------- */
  listFollowUps(): Promise<{ success: boolean } & FollowUpsResponse> {
    return request("/api/patient/follow-ups");
  },

  selectProposal(
    id: string,
  ): Promise<{ success: boolean; proposal: AppointmentProposal }> {
    return request(
      `/api/patient/appointment-proposals/${encodeURIComponent(id)}/select`,
      { method: "POST", body: JSON.stringify({}) },
    );
  },

  /* ----------------------- medical documents --------------------- */
  /**
   * Upload is multipart: the browser must generate the boundary, so
   * `requestForm` is used and no Content-Type header is set manually.
   * HTTP 202 means "accepted for processing", never "indexed".
   */
  uploadDocument(payload: {
    file: File;
    type: DocumentType;
    date?: string | null;
    title?: string | null;
    /** Required by the backend when the effective OCR engine transfers externally. */
    consent?: "gemini_transfer" | null;
  }): Promise<{ success: boolean; document: ApiMedicalDocument }> {
    const form = new FormData();
    form.append("file", payload.file);
    form.append("user_selected_type", payload.type);
    if (payload.date) form.append("user_selected_date", payload.date);
    if (payload.title) form.append("title", payload.title);
    if (payload.consent) form.append("consent", payload.consent);
    return requestForm("/api/patient/documents", form);
  },

  listDocuments(
    params: { limit?: number; offset?: number } = {},
  ): Promise<{
    success: boolean;
    documents: ApiMedicalDocument[];
    pagination: Pagination;
  }> {
    return request(`/api/patient/documents${qs(params)}`);
  },

  getDocument(
    id: string,
    options: { includeText?: boolean } = {},
  ): Promise<{ success: boolean; document: ApiMedicalDocument }> {
    const qs = options.includeText ? "?include=text" : "";
    return request(`/api/patient/documents/${encodeURIComponent(id)}${qs}`);
  },

  retryDocument(
    id: string,
  ): Promise<{
    success: boolean;
    retried: "ocr" | "rag";
    outcome: string;
    document: ApiMedicalDocument;
  }> {
    return request(
      `/api/patient/documents/${encodeURIComponent(id)}/retry`,
      { method: "POST", body: JSON.stringify({}) },
    );
  },

  deleteDocument(
    id: string,
  ): Promise<{
    success: boolean;
    deleted: boolean;
    objectDeleted: boolean;
    ragVectorsDeleted: boolean;
  }> {
    return request(`/api/patient/documents/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },
};

/* ------------------------------------------------------------------ */
/* Notifications (shared endpoint, patient-scoped by the session)      */
/* ------------------------------------------------------------------ */

export const notificationApi = {
  list(
    params: { unread?: boolean; limit?: number; offset?: number } = {},
  ): Promise<{
    success: boolean;
    notifications: PatientNotification[];
    unreadCount: number;
    pagination: Pagination;
  }> {
    return request(
      `/api/notifications${qs({
        unread: params.unread ? "true" : undefined,
        limit: params.limit,
        offset: params.offset,
      })}`,
    );
  },

  unreadCount(): Promise<{ success: boolean; unreadCount: number }> {
    return request("/api/notifications/unread-count");
  },

  markRead(
    id: string,
  ): Promise<{ success: boolean; notification: PatientNotification }> {
    return request(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: "PATCH",
      body: JSON.stringify({}),
    });
  },
};

/* ------------------------------------------------------------------ */
/* Error helpers                                                       */
/* ------------------------------------------------------------------ */

/**
 * Patient-facing message for a failed request.
 *
 * The backend already returns a human-readable `message`; this only adds a
 * specific sentence for the cases the UI must explain differently. It never
 * fabricates success and never hides an error.
 */
export function describeApiError(error: unknown): {
  message: string;
  code?: string;
  status?: number;
  isSession: boolean;
  isConflict: boolean;
} {
  if (error instanceof ApiError) {
    const isSession = error.status === 401;
    const isConflict =
      error.code === "slot_taken" ||
      error.code === "version_conflict" ||
      error.code === "invalid_appointment_transition" ||
      error.code === "status_unchanged" ||
      error.code === "proposal_expired" ||
      error.status === 409;
    return {
      message: error.message,
      code: error.code,
      status: error.status,
      isSession,
      isConflict,
    };
  }
  return {
    message: "We could not reach Medora. Check your connection and try again.",
    isSession: false,
    isConflict: false,
  };
}

/* ------------------------------------------------------------------ */
/* Medical documents (upload → OCR → RAG)                              */
/* ------------------------------------------------------------------ */

/** The four types a patient may choose. `session_report` is backend-only. */
export type DocumentType =
  | "lab_result"
  | "prescription"
  | "radiology"
  | "medical_report";

export type DocumentStatus =
  | "uploaded"
  | "upload_failed"
  | "ocr_pending"
  | "ocr_running"
  | "ocr_succeeded"
  | "ocr_failed"
  | "rag_pending"
  | "rag_indexed"
  | "rag_failed"
  | "deleted";

export type ApiMedicalDocument = {
  /** Present only when the detail was requested with `include=text`. */
  ocrText?: string | null;
  ocrLines?: string[];
  id: string;
  patientUserId: string;
  uploadedByUserId: string;
  type: DocumentType;
  typeLabel: string;
  date: string | null;
  title: string | null;
  status: DocumentStatus;
  version: {
    id: string;
    number: number;
    mimeType: string;
    sizeBytes: number;
    pageCount: number | null;
  } | null;
  ocr: {
    engine: string | null;
    pages: number | null;
    detectedType: DocumentType | null;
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
  review?: { status: "unreviewed" | "reviewed" | "corrected"; reviewedAt: string | null; requiresReindex: boolean };
  /** Server-side retry eligibility. The UI must not guess it. */
  canRetry: boolean;
  /** Deterministic machine-read indicator. Never a clinical approval. */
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
  createdAt: string;
  updatedAt: string;
};

/* ------------------------------------------------------------------ */
/* Account security                                                    */
/* ------------------------------------------------------------------ */

export type SecurityStatus = {
  email: string;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  hasPassword: boolean;
  activeSessions: number;
  /** Both reported as unavailable — no MFA implementation or schema exists. */
  mfa: { available: boolean; enabled: boolean };
  emailChange: { available: boolean };
  passwordChange: { available: boolean };
};

export type AccountSession = {
  id: string;
  current: boolean;
  createdAt: string | null;
  expiresAt: string | null;
  /** Always null: the sessions table stores no device metadata. */
  device: string | null;
  lastActiveAt: string | null;
};

export const accountSecurityApi = {
  getStatus(): Promise<{ success: boolean; security: SecurityStatus }> {
    return request("/api/auth/security");
  },

  changePassword(payload: {
    current_password: string;
    new_password: string;
  }): Promise<{
    success: boolean;
    message: string;
    revokedOtherSessions: number;
  }> {
    return request("/api/auth/password/change", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  listSessions(): Promise<{ success: boolean; sessions: AccountSession[] }> {
    return request("/api/auth/sessions");
  },

  revokeSession(
    id: string,
  ): Promise<{ success: boolean; id: string; wasCurrent: boolean }> {
    return request(`/api/auth/sessions/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  revokeAll(): Promise<{ success: boolean; revoked: number }> {
    return request("/api/auth/logout-all", {
      method: "POST",
      body: JSON.stringify({}),
    });
  },
};
