/**
 * Frontend adapter types for the patient-specific Medical RAG service.
 *
 * These mirror the documented `/rag/ask` and `/rag/patient-summary` shapes but
 * are deliberately frontend-only: no request is made from the browser and no
 * field here is a finalized database schema.
 */

export type MedicalDocType =
  | "lab_result"
  | "prescription"
  | "radiology"
  | "medical_report"
  | "session_report";

export type MedicalSource = {
  document_id: string;
  doc_type: MedicalDocType;
  doc_date: string | null;
  reference_snippet: string;
  /** Only set when a demo fixture explicitly marks the document as primary. */
  primary?: boolean;
  /** Optional structured values that the demo fixture genuinely provides. */
  details?: { label: string; value: string }[];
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

export type AssistantMessage = {
  id: string;
  role: "assistant";
  /** Plain answer text. Supports **bold** and [n] citation markers only. */
  answer: string;
  explanation?: string;
  keyDetails?: KeyDetailRow[];
  sources: MedicalSource[];
  createdAt: string;
  /** Demo-only presentation state. */
  status?: "answered" | "insufficient" | "verification_failed" | "error";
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
  age: number;
  gender: "Male" | "Female" | "Not recorded";
  department: string;
  condition: string | null;
};
