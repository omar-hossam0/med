/**
 * Frontend types for the patient-specific Medical RAG workspace.
 *
 * These mirror what the Express gateway returns from
 * `POST /api/doctor/patients/:id/rag/ask` and `.../rag/summary`. The browser
 * never talks to the Python service, so nothing here carries a service key,
 * an upstream URL or a retrieval tunable.
 */

export type MedicalDocType =
  | "lab_result"
  | "prescription"
  | "radiology"
  | "medical_report"
  | "session_report";

/**
 * Where a citation points.
 *
 * `resolvable: false` is not an error — it is an honest statement that the
 * backend could not map the document to a record this doctor may open (for
 * example a synthetic fixture, or a document type with no local table yet).
 * The evidence text is still shown; no link is invented.
 */
export type MedicalSourceResolution =
  | {
      resolvable: false;
      reason:
        | "no_local_record"
        | "not_found"
        | "unrecognised_document"
        | "patient_mismatch"
        /** The document was re-uploaded and the exact cited version cannot be established. */
        | "version_ambiguous"
        /** The patient deleted the document after it was cited. */
        | "revoked" | "ocr_correction_pending";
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
      /** A patient-uploaded document, pinned to the version that was indexed. */
      kind: "patient_document";
      documentId: string;
      versionId: string;
      docType: string;
      title: string | null;
      /** The record moved on after this version was indexed. */
      superseded?: boolean;
      openPath: string;
    };

export type MedicalSource = {
  documentId: string;
  docType: MedicalDocType;
  docDate: string | null;
  referenceSnippet: string;
  resolution: MedicalSourceResolution;
};

export type KeyDetailIcon = "test" | "value" | "date" | "medication" | "condition";

export type KeyDetailRow = {
  label: string;
  value: string;
  icon: KeyDetailIcon;
};

export type DoctorMessage = {
  id: string;
  role: "user";
  content: string;
  createdAt: string;
};

/**
 * `answered` means the service returned an answer with at least one source.
 * `insufficient` means it returned no evidence at all; the text is the service's
 * own "not enough information" message, never a clinical conclusion.
 */
export type AssistantStatus = "answered" | "insufficient";

export type AssistantMessage = {
  citationMapping?: boolean;
  id: string;
  role: "assistant";
  /** Plain answer text. Supports **bold** and [n] markers only. */
  answer: string;
  sources: MedicalSource[];
  createdAt: string;
  status: AssistantStatus;
  /** Correlation id echoed by the RAG service, for support. */
  requestId?: string;
};

export type ChatMessage = DoctorMessage | AssistantMessage;

export type Conversation = {
  id: string;
  patientId: string;
  title: string;
  updatedAt: string;
  messages: ChatMessage[];
};

export type SummaryStatus = "ok" | "no_records" | "verification_failed";
export type SummaryLanguage = "en" | "ar";
export type SummarySectionKey = "medications" | "labs" | "reports" | "visits";

export type SummarySection = {
  key: SummarySectionKey;
  title: string;
  content: string;
  sources: MedicalSource[];
};

export type PatientSummaryResponse = {
  status: SummaryStatus;
  message: string;
  sections: SummarySection[];
  sources: MedicalSource[];
};

export type MedicalAIPatient = {
  id: string;
  name: string;
  age: number | null;
  gender: string;
  department: string;
  condition: string | null;
};

/**
 * Operational states the workspace distinguishes. They are deliberately
 * separate so the UI never shows "no records" when the truth is "the service
 * is down".
 */
export type MedicalAIState =
  | "idle"
  | "loading"
  | "success"
  | "empty"
  | "insufficient_evidence"
  | "rate_limited"
  | "unauthorized"
  | "forbidden"
  | "service_unavailable"
  | "timeout"
  | "network_error";
