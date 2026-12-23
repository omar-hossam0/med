"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Brain, History, Layers, Loader2, RefreshCw, UserRound } from "lucide-react";
import { SelectField } from "@/components/ui/SelectField";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import {
  ApiError,
  doctorApi,
  type ApiMedicalRagConversation,
  type ApiMedicalRagSource,
  type ApiPatientRow,
  type MedicalRagFilters,
} from "@/lib/api/doctor";
import type {
  AssistantMessage,
  ChatMessage,
  Conversation,
  MedicalAIState,
  MedicalAIPatient,
  MedicalSource,
  PatientSummaryResponse,
  SummaryLanguage,
} from "@/lib/medical-ai/types";
import { MedicalAIHero } from "./MedicalAIHero";
import { PatientContextBar } from "./PatientContextBar";
import { PatientSelectionDialog } from "./PatientSelectionDialog";
import { ConversationSidebar } from "./ConversationSidebar";
import { MedicalAIChat, type ChatTab, type EvidenceReadiness } from "./MedicalAIChat";
import { EvidencePanel } from "./EvidencePanel";
import { PatientSummaryView } from "./PatientSummaryView";

const FALLBACK_DEPARTMENT = "General Medicine";

function nowId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/** The directory row is the only patient shape the workspace may render. */
function toMedicalAIPatient(row: ApiPatientRow): MedicalAIPatient {
  return {
    id: row.id,
    name: row.name,
    age: row.age,
    gender: row.gender || "Not recorded",
    department: row.lastDepartment || FALLBACK_DEPARTMENT,
    condition: row.primaryCondition,
  };
}

function toMedicalSource(source: ApiMedicalRagSource): MedicalSource {
  return {
    documentId: source.documentId,
    docType: source.docType as MedicalSource["docType"],
    docDate: source.docDate,
    referenceSnippet: source.referenceSnippet,
    resolution: source.resolution,
  };
}

/**
 * Translate a failed call into a message the doctor can act on.
 *
 * The kinds are kept distinct on purpose: "the service is down" must never look
 * like "this patient has no records", and a revoked care relationship must not
 * look like a network problem.
 */
function describeError(error: unknown): { message: string; kind: MedicalAIState } {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "rag_not_configured":
      case "rag_unavailable":
        return {
          message:
            "The Medical AI service is temporarily unavailable. Your patient records are unaffected — open them directly to continue.",
          kind: "service_unavailable",
        };
      case "rag_timeout":
        return {
          message: "The Medical AI service did not respond in time. Please try again.",
          kind: "timeout",
        };
      case "rag_busy":
        return {
          message: "The Medical AI service is busy right now. Please try again in a moment.",
          kind: "rate_limited",
        };
      case "rag_correction_pending":
        return { message: "A doctor-reviewed document correction awaits indexing. Review the original documents while Medical AI is temporarily unavailable for this patient.", kind: "service_unavailable" };
      case "rag_model_mismatch":
        return {
          message: "The Medical AI index must be rebuilt before it can answer questions.",
          kind: "service_unavailable",
        };
      case "rag_citation_mismatch":
        return {
          message:
            "The answer was withheld because its evidence did not match this patient's records. Please report this to an administrator.",
          kind: "service_unavailable",
        };
      case "clinical_access_denied":
        return {
          message: "You are not authorized to access this patient's record.",
          kind: "forbidden",
        };
      case "rag_document_too_large":
        return { message: "That document is too large to index.", kind: "network_error" };
      default:
        break;
    }
    if (error.status === 401) {
      return { message: "Your session has expired. Please sign in again.", kind: "unauthorized" };
    }
    if (error.status === 403) {
      return {
        message: "You are not authorized to use Medical AI for this patient.",
        kind: "forbidden",
      };
    }
    if (error.status === 429) {
      return { message: "Too many requests. Please wait a moment.", kind: "rate_limited" };
    }
    return { message: error.message, kind: "network_error" };
  }
  return {
    message: "The request could not be completed. Check your connection and try again.",
    kind: "network_error",
  };
}

function lastAssistant(conversation: Conversation | null): AssistantMessage | null {
  if (!conversation) return null;
  for (let index = conversation.messages.length - 1; index >= 0; index -= 1) {
    const message = conversation.messages[index];
    if (message.role === "assistant") return message;
  }
  return null;
}

export function MedicalAIWorkspace() {
  const searchParams = useSearchParams();
  const requestedPatientId = searchParams.get("patient");

  /* ---------------------------- directory ---------------------------- */
  const [patients, setPatients] = useState<MedicalAIPatient[] | null>(null);
  const [patientsError, setPatientsError] = useState<string | null>(null);
  const [patientsLoading, setPatientsLoading] = useState(true);

  const loadPatients = useCallback(async () => {
    setPatientsLoading(true);
    setPatientsError(null);
    try {
      const result = await doctorApi.listPatients({ limit: 200 });
      setPatients(result.patients.map(toMedicalAIPatient));
    } catch (error) {
      setPatients([]);
      setPatientsError(describeError(error).message);
    } finally {
      setPatientsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPatients();
  }, [loadPatients]);

  /* ----------------------------- patient ----------------------------- */
  const [patientId, setPatientId] = useState<string | null>(null);
  const activePatientRef = useRef<string | null>(null);

  useEffect(() => {
    activePatientRef.current = patientId;
  }, [patientId]);

  const [invalidPatient, setInvalidPatient] = useState(false);

  useEffect(() => {
    if (!patients) return;
    if (requestedPatientId && patients.some((item) => item.id === requestedPatientId)) {
      setInvalidPatient(false);
      setPatientId(requestedPatientId);
    } else if (requestedPatientId && patients.length > 0) {
      // A hand-edited or stale ?patient= link must say so instead of silently
      // looking like "no patient selected".
      setInvalidPatient(true);
    }
    // Only the first successful load resolves the deep link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patients]);

  const patient = patientId ? patients?.find((item) => item.id === patientId) ?? null : null;

  /* --------------------- indexed-document readiness -------------------- */
  const [readiness, setReadiness] = useState<EvidenceReadiness | null>(null);
  const [readinessLoading, setReadinessLoading] = useState(false);
  const [scope, setScope] = useState<MedicalRagFilters>({});
  const [sourceOptions, setSourceOptions] = useState<{value:string;label:string}[]>([]);

  useEffect(() => {
    if (!patientId) {
      setReadiness(null);
      return;
    }
    let cancelled = false;
    setReadiness(null);
    setScope({});
    setSourceOptions([]);
    setReadinessLoading(true);
    doctorApi
      .listPatientDocuments(patientId, { limit: 100 })
      .then((result) => {
        if (cancelled) return;
        const docs = result.documents.filter((doc) => doc.status !== "deleted");
        setSourceOptions(docs.filter(doc=>doc.status === "rag_indexed" && !doc.review?.requiresReindex).map(doc=>({value:`doc:${doc.id}`,label:doc.title || doc.typeLabel})));
        void doctorApi.medicalRagSources(patientId).then(result=>{
          if (!cancelled) setSourceOptions(current=>[...current,...result.sources.map(source=>({value:source.documentId,label:source.label}))]);
        }).catch(()=>{});
        setReadiness({
          total: docs.length,
          ready: docs.filter((doc) => doc.status === "rag_indexed").length,
          processing: docs.filter((doc) =>
            ["uploaded", "ocr_pending", "ocr_running", "ocr_succeeded", "rag_pending"].includes(doc.status),
          ).length,
          failed: docs.filter((doc) => ["ocr_failed", "rag_failed", "upload_failed"].includes(doc.status)).length,
        });
      })
      .catch(() => {
        // Readiness is informational; the ask endpoint still reports its own state.
        if (!cancelled) setReadiness(null);
      })
      .finally(() => {
        if (!cancelled) setReadinessLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [patientId]);

  /* --------------------------- conversations -------------------------- */
  const [conversationsByPatient, setConversationsByPatient] = useState<Record<string, Conversation[]>>({});
  const [activeByPatient, setActiveByPatient] = useState<Record<string, string | null>>({});
  const [loadedThreads, setLoadedThreads] = useState<Record<string, boolean>>({});

  const [tab, setTab] = useState<ChatTab>("ask");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [evidence, setEvidence] = useState<MedicalSource[]>([]);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [department, setDepartment] = useState("all");
  const [condition, setCondition] = useState("all");
  const [language, setLanguage] = useState<SummaryLanguage>("en");
  const [summary, setSummary] = useState<PatientSummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const requestToken = useRef(0);
  const lastQuestion = useRef<{ patientId: string; conversationId: string; question: string; requestId: string; filters: MedicalRagFilters } | null>(null);
  const sending = useRef(false);

  const conversations = patientId ? conversationsByPatient[patientId] ?? [] : [];
  const activeId = patientId ? activeByPatient[patientId] ?? null : null;
  const activeConversation = conversations.find((conversation) => conversation.id === activeId) ?? null;

  const setConversations = useCallback(
    (pid: string, updater: (items: Conversation[]) => Conversation[]) => {
      setConversationsByPatient((current) => ({ ...current, [pid]: updater(current[pid] ?? []) }));
    },
    [],
  );

  /** Persisted threads for this doctor + patient, loaded from the backend. */
  const loadConversations = useCallback(async (pid: string) => {
    try {
      const result = await doctorApi.listMedicalRagConversations(pid);
      if (activePatientRef.current !== pid) return;
      const items: Conversation[] = result.conversations.map((row: ApiMedicalRagConversation) => ({
        id: row.id,
        patientId: pid,
        title: row.title,
        updatedAt: row.lastAt || row.startedAt || new Date().toISOString(),
        messages: [],
      }));
      setConversationsByPatient((current) => ({ ...current, [pid]: items }));
      setActiveByPatient((current) => ({
        ...current,
        [pid]: current[pid] && items.some((item) => item.id === current[pid]) ? current[pid] : items[0]?.id ?? null,
      }));
    } catch {
      // History is a convenience: an unavailable list must not block asking.
      if (activePatientRef.current !== pid) return;
      setConversationsByPatient((current) => (current[pid] ? current : { ...current, [pid]: [] }));
    }
  }, []);

  useEffect(() => {
    if (!patientId) return;
    setEvidence([]);
    setHighlightId(null);
    setSummary(null);
    setSummaryError(null);
    void loadConversations(patientId);
  }, [patientId, loadConversations]);

  useEffect(() => {
    setEvidence(lastAssistant(activeConversation)?.sources ?? []);
    setHighlightId(null);
  }, [activeConversation]);

  const hydrateConversation = useCallback(
    async (pid: string, conversationId: string, force = false) => {
      if (!force && loadedThreads[conversationId]) return;
      setLoadedThreads((current) => ({ ...current, [conversationId]: true }));
      try {
        const { conversation } = await doctorApi.getMedicalRagConversation(conversationId);
        if (activePatientRef.current !== pid) return;
        const messages: ChatMessage[] = [];
        const pending = [...conversation.messages].reverse().find(message=>message.clientRequestId && !message.answer);
        if (pending?.clientRequestId) {
          lastQuestion.current={patientId:pid,conversationId,question:pending.question,requestId:pending.clientRequestId,filters:{documentId:pending.filters?.document_id,docType:pending.filters?.doc_type,dateFrom:pending.filters?.date_from,dateTo:pending.filters?.date_to}};
          setError(pending.answerStatus === "pending" ? "This saved question may still be processing. Retry to recover its answer." : "This saved question was interrupted. Retry to continue.");
        }
        for (const message of conversation.messages) {
          messages.push({
            id: `${message.id}-q`,
            role: "user",
            content: message.question,
            createdAt: message.createdAt || new Date().toISOString(),
          });
          if (message.answer) {
            messages.push({
              id: `${message.id}-a`,
              role: "assistant",
              answer: message.answer,
              citationMapping: message.citationMapping,
              sources: message.sources.map(toMedicalSource),
              createdAt: message.createdAt || new Date().toISOString(),
              status: message.answerStatus === "answered" ? "answered" : "insufficient",
            });
          }
        }
        setConversations(pid, (items) =>
          items.map((item) => (item.id === conversationId ? { ...item, messages } : item)),
        );
      } catch {
        setLoadedThreads((current) => ({ ...current, [conversationId]: false }));
      }
    },
    [loadedThreads, setConversations],
  );

  const selectConversation = (pid: string, conversationId: string) => {
    setActiveByPatient((current) => ({ ...current, [pid]: conversationId }));
    setError(null);
    lastQuestion.current=null;
    void hydrateConversation(pid, conversationId, true);
  };

  const selectPatient = (next: MedicalAIPatient) => {
    requestToken.current += 1;
    sending.current = false;
    lastQuestion.current = null;
    setPatientId(next.id);
    setPickerOpen(false);
    setHistoryOpen(false);
    setEvidenceOpen(false);
    setError(null);
    setLoading(false);
    setSummary(null);
    setSummaryError(null);
    setSummaryLoading(false);
    setEvidence([]);
    setHighlightId(null);
    setTab("ask");
    setDepartment(next.department);
    setCondition(next.condition ?? "all");
    window.history.replaceState(null, "", `/doctor/medical-ai?patient=${next.id}`);
  };

  const newConversation = () => {
    if (!patientId) return;
    const conversation: Conversation = {
      id: nowId("conv"),
      patientId,
      title: "New conversation",
      updatedAt: new Date().toISOString(),
      messages: [],
    };
    setConversations(patientId, (items) => [conversation, ...items]);
    setActiveByPatient((current) => ({ ...current, [patientId]: conversation.id }));
    setEvidence([]);
    setHighlightId(null);
    setError(null);
    setTab("ask");
  };

  const send = async (question: string, retrying = false) => {
    if (!patientId || loading || sending.current) return;
    const pid = patientId;
    const trimmed = question.trim();
    if (!trimmed) return;

    // A brand-new local conversation gets its real id from the backend on the
    // first answer; until then it is a local placeholder that is replaced.
    const localConversationId = activeId;
    let targetConversationId = localConversationId;
    const previous = lastQuestion.current;
    if (retrying && (!previous || previous.patientId !== pid || previous.conversationId !== localConversationId)) return;
    const logicalId = retrying && previous ? previous.requestId : crypto.randomUUID();
    const filters = retrying && previous ? previous.filters : scope;
    if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo) { setError("Choose an end date on or after the start date."); return; }

    if (!targetConversationId) {
      const conversation: Conversation = {
        id: nowId("conv"),
        patientId: pid,
        title: trimmed.slice(0, 60),
        updatedAt: new Date().toISOString(),
        messages: [],
      };
      setConversations(pid, (items) => [conversation, ...items]);
      setActiveByPatient((current) => ({ ...current, [pid]: conversation.id }));
      targetConversationId = conversation.id;
    }

    const doctorMessage: ChatMessage = {
      id: nowId("msg"),
      role: "user",
      content: trimmed,
      createdAt: new Date().toISOString(),
    };

    if (!retrying) setConversations(pid, (items) =>
      items.map((conversation) =>
        conversation.id === targetConversationId
          ? {
              ...conversation,
              title: conversation.messages.length === 0 ? trimmed.slice(0, 60) : conversation.title,
              updatedAt: doctorMessage.createdAt,
              messages: [...conversation.messages, doctorMessage],
            }
          : conversation,
      ),
    );

    lastQuestion.current = {patientId: pid, conversationId: targetConversationId, question: trimmed, requestId: logicalId, filters};
    sending.current = true;
    setLoading(true);
    setError(null);
    const token = (requestToken.current += 1);

    try {
      const result = await doctorApi.medicalRagAsk(pid, {
        question: trimmed,
        clientRequestId: logicalId,
        filters,
        conversationId: isServerConversationId(targetConversationId) ? targetConversationId : null,
      });

      if (requestToken.current !== token || activePatientRef.current !== pid) return;

      const assistant: AssistantMessage = {
        id: nowId("msg"),
        role: "assistant",
        answer: result.answer,
        citationMapping: result.citationMapping,
        sources: result.sources.map(toMedicalSource),
        createdAt: result.createdAt || new Date().toISOString(),
        status: result.answerStatus === "answered" ? "answered" : "insufficient",
        requestId: result.requestId,
      };

      const serverId = result.conversationId;
      lastQuestion.current = null;
      setConversations(pid, (items) => {
        const updated = items.map((conversation) =>
          conversation.id === targetConversationId
            ? {
                ...conversation,
                id: serverId,
                updatedAt: assistant.createdAt,
                messages: [...conversation.messages, assistant],
              }
            : conversation,
        );
        // Collapse a duplicate if this thread was already known by its server id.
        const seen = new Set<string>();
        return updated.filter((conversation) => {
          if (seen.has(conversation.id)) return false;
          seen.add(conversation.id);
          return true;
        });
      });
      setLoadedThreads((current) => ({ ...current, [serverId]: true }));
      setActiveByPatient((current) => ({ ...current, [pid]: serverId }));
      setEvidence(assistant.sources);
      setHighlightId(null);
    } catch (caught) {
      if (requestToken.current !== token || activePatientRef.current !== pid) return;
      const described = describeError(caught);
      const delay = caught instanceof ApiError && caught.retryAfter ? ` Retry after ${caught.retryAfter} seconds.` : "";
      setError(`${described.message}${delay} Request ID: ${logicalId}`);
    } finally {
      if (requestToken.current === token && activePatientRef.current === pid) {
        sending.current = false;
        setLoading(false);
      }
    }
  };

  const retry = () => {
    if (lastQuestion.current) void send(lastQuestion.current.question, true);
  };

  const onCitation = (messageId: string, index: number) => {
    const message = activeConversation?.messages.find((item) => item.id === messageId);
    if (!message || message.role !== "assistant") return;
    const source = message.sources[index - 1];
    if (!source) return;
    setEvidence(message.sources);
    setHighlightId(source.documentId);
  };

  const generateSummary = async () => {
    if (!patientId || summaryLoading) return;
    const pid = patientId;
    setSummaryLoading(true);
    setSummary(null);
    setSummaryError(null);
    try {
      const result = await doctorApi.medicalRagSummary(pid, { language, filters: scope });
      if (activePatientRef.current !== pid) return;
      setSummary({
        status: result.status,
        message: result.message,
        sections: result.sections.map((section) => ({
          key: section.key as PatientSummaryResponse["sections"][number]["key"],
          title: section.title,
          content: section.content,
          sources: section.sources.map(toMedicalSource),
        })),
        sources: result.sources.map(toMedicalSource),
      });
      setEvidence(result.sources.map(toMedicalSource));
      setHighlightId(null);
    } catch (caught) {
      if (activePatientRef.current !== pid) return;
      setSummaryError(describeError(caught).message);
    } finally {
      if (activePatientRef.current === pid) setSummaryLoading(false);
    }
  };

  const highlightSource = (documentId: string) => {
    setHighlightId(documentId);
    setEvidenceOpen(true);
  };

  const departments = useMemo(
    () => Array.from(new Set((patients ?? []).map((item) => item.department))).sort(),
    [patients],
  );
  const conditions = useMemo(
    () =>
      Array.from(
        new Set((patients ?? []).map((item) => item.condition).filter(Boolean) as string[]),
      ).sort(),
    [patients],
  );

  return (
    <div className="space-y-3">
      {requestedPatientId && !invalidPatient ? (
        <Link
          href={`/doctor/patients/${requestedPatientId}`}
          className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#5B6B7C] transition hover:text-[#0A9189] dark:text-foreground-secondary dark:hover:text-primary-light"
        >
          <ArrowLeft size={13} aria-hidden />
          Back to patient record
        </Link>
      ) : null}

      <MedicalAIHero />

      {invalidPatient ? (
        <div
          role="alert"
          className="rounded-xl border border-[#F7E4BF] bg-[#FFF8EC] px-3.5 py-2.5 text-[12px] leading-relaxed text-[#8A6A1E] dark:border-[#FBBF24]/35 dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]"
        >
          The patient in this link is not one of your authorized patients. Choose one of your own
          patients below — no record was opened.
        </div>
      ) : null}

      <PatientContextBar
        patient={patient}
        departments={departments}
        conditions={conditions}
        department={department}
        condition={condition}
        onDepartment={setDepartment}
        onCondition={setCondition}
        onChangePatient={() => setPickerOpen(true)}
      />

      {patient ? (
        <div className="grid gap-2 rounded-2xl border border-border bg-surface p-3 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField id="rag-source" label="Evidence source" placeholder="All indexed documents" value={scope.documentId || ""} onChange={value=>setScope(current=>({...current,documentId:value || undefined}))} options={[{value:"",label:"All indexed documents"},...sourceOptions]} />
          <SelectField id="rag-category" label="Category" placeholder="All categories" value={scope.docType || ""} onChange={value=>setScope(current=>({...current,docType:value || undefined}))} options={[{value:"",label:"All categories"},{value:"lab_result",label:"Lab result"},{value:"prescription",label:"Prescription"},{value:"radiology",label:"Imaging report"},{value:"medical_report",label:"Medical report"},{value:"session_report",label:"Consultation report"}]} />
          <label className="text-sm text-foreground">From date<input className="medora-field mt-1 w-full" type="date" value={scope.dateFrom || ""} onChange={event=>setScope(current=>({...current,dateFrom:event.target.value || undefined}))}/></label>
          <label className="text-sm text-foreground">To date<input className="medora-field mt-1 w-full" type="date" value={scope.dateTo || ""} onChange={event=>setScope(current=>({...current,dateTo:event.target.value || undefined}))}/></label>
          <button type="button" className="text-sm text-foreground underline" onClick={()=>setScope({})}>Reset filters</button>
        </div>
      ) : null}

      {patient ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-[#E6EFEE] bg-white px-3 py-2 text-[11.5px] text-[#5B6B7C] shadow-[0_10px_30px_-26px_rgba(15,45,74,0.35)] dark:border-border dark:bg-surface dark:text-foreground-secondary">
          <span className="font-semibold text-[#0F2D4A] dark:text-foreground">
            Evidence for {patient.name}
          </span>
          {readiness ? (
            <>
              <span className="rounded-full bg-[#E7FBF8] px-2 py-[1px] font-semibold text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
                {readiness.ready} ready
              </span>
              <span>{readiness.processing} processing</span>
              <span>{readiness.failed} failed</span>
              <span>{readiness.total} uploaded</span>
              {readiness.ready === 0 ? (
                <span className="text-[#8A6A1E] dark:text-[#FCD34D]">
                  — no indexed document yet; answers will be limited.
                </span>
              ) : null}
            </>
          ) : (
            <span>{readinessLoading ? "Checking indexed documents…" : "Readiness unavailable"}</span>
          )}
          <Link
            href={`/doctor/patients/${patient.id}?tab=records&section=documents`}
            className="ml-auto font-semibold text-[#087F78] hover:underline dark:text-primary-dark"
          >
            View documents
          </Link>
        </div>
      ) : null}

      {!patient ? (
        <section className="grid place-items-center rounded-2xl border border-dashed border-[#D8E8E5] bg-white px-6 py-16 text-center dark:border-border dark:bg-surface">
          <div className="max-w-[420px]">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#E7FBF8] text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
              {patientsLoading ? <Loader2 size={26} className="animate-spin" aria-hidden /> : <Brain size={26} aria-hidden />}
            </span>
            <h2 className="mt-3 text-[17px] font-bold text-[#0F2D4A] dark:text-foreground">
              {patientsLoading ? "Loading your patients…" : "Select a patient to begin"}
            </h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
              {patientsError
                ? patientsError
                : patients && patients.length === 0
                  ? "No patients are assigned to you yet. The assistant only answers from the records of a patient you have seen."
                  : "The Medical AI Assistant only answers from the records of the patient you select. Conversations and evidence are never shared between patients."}
            </p>
            {patientsError ? (
              <button
                type="button"
                onClick={() => void loadPatients()}
                className="mt-4 inline-flex h-10 items-center gap-2 rounded-full border border-[#087F78]/30 bg-white px-4 text-[12.5px] font-semibold text-[#087F78] transition hover:bg-[#F1FBF9] dark:border-primary/40 dark:bg-surface dark:text-primary-dark"
              >
                <RefreshCw size={14} aria-hidden />
                Retry
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                disabled={patientsLoading || !patients || patients.length === 0}
                className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-[#087F78] px-4 text-[12.5px] font-semibold text-white transition hover:bg-[#00645F] disabled:opacity-60 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
              >
                <UserRound size={14} aria-hidden />
                Select Patient
              </button>
            )}
          </div>
        </section>
      ) : (
        <>
          <div className="flex items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-white px-3 text-[11.5px] font-semibold text-[#0F2D4A] dark:bg-surface dark:text-foreground"
            >
              <History size={13} aria-hidden /> History
            </button>
            <button
              type="button"
              onClick={() => setEvidenceOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-white px-3 text-[11.5px] font-semibold text-[#0F2D4A] dark:bg-surface dark:text-foreground"
            >
              <Layers size={13} aria-hidden /> Evidence ({evidence.length})
            </button>
          </div>

          <div className="grid min-h-0 gap-3 lg:h-[calc(100vh-330px)] lg:min-h-[480px] lg:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)_340px]">
            <div className="hidden min-h-0 lg:block">
              <ConversationSidebar
                conversations={conversations}
                activeId={activeId}
                disabled={!patient}
                onSelect={(id) => selectConversation(patientId!, id)}
                onNew={newConversation}
                onRename={(id, title) =>
                  setConversations(patientId!, (items) =>
                    items.map((item) => (item.id === id ? { ...item, title } : item)),
                  )
                }
                onDelete={(id) => {
                  // Deletion of a persisted thread is not offered by the API yet;
                  // removing it from the list only hides it for this session.
                  setConversations(patientId!, (items) => items.filter((item) => item.id !== id));
                  if (activeId === id) {
                    setActiveByPatient((current) => ({ ...current, [patientId!]: null }));
                  }
                }}
              />
            </div>

            <div className="flex min-h-[520px] min-w-0 flex-col">
              {tab === "ask" ? (
                <MedicalAIChat
                  key={patient.id}
                  patient={patient}
                  conversation={activeConversation}
                  tab={tab}
                  onTabChange={setTab}
                  onSend={(question) => void send(question)}
                  onRetry={retry}
                  loading={loading}
                  error={error}
                  readiness={readiness}
                  onCitationClick={onCitation}
                  onFeedback={() => undefined}
                />
              ) : (
                <section className="flex h-full min-h-0 flex-col rounded-2xl border border-[#E6EFEE] bg-white shadow-[0_10px_30px_-26px_rgba(15,45,74,0.35)] dark:border-border dark:bg-surface">
                  <div className="flex items-center gap-1 border-b border-[#EDF3F3] px-3 pt-2 dark:border-border">
                    <button
                      type="button"
                      onClick={() => setTab("ask")}
                      className="rounded-t-lg px-3 py-2 text-[12.5px] font-semibold text-[#5B6B7C] hover:text-[#0F2D4A] dark:text-foreground-secondary dark:hover:text-foreground"
                    >
                      Ask AI
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab("summary")}
                      className="relative rounded-t-lg px-3 py-2 text-[12.5px] font-semibold text-[#087F78] dark:text-primary-dark"
                    >
                      Patient Summary
                      <span className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-[#087F78] dark:bg-primary" />
                    </button>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto p-3">
                    <PatientSummaryView
                      patient={patient}
                      language={language}
                      onLanguage={(value) => {
                        setLanguage(value);
                        setSummary(null);
                        setSummaryError(null);
                      }}
                      summary={summary}
                      loading={summaryLoading}
                      error={summaryError}
                      onGenerate={() => void generateSummary()}
                      onSourceClick={highlightSource}
                    />
                  </div>
                </section>
              )}
            </div>

            <div className="hidden min-h-0 xl:block">
              <EvidencePanel sources={evidence} highlightId={highlightId} onClearHighlight={() => setHighlightId(null)} />
            </div>
          </div>
        </>
      )}

      <PatientSelectionDialog
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={selectPatient}
        currentPatientId={patientId}
        patients={patients ?? []}
        loading={patientsLoading}
        error={patientsError}
        onRetry={() => void loadPatients()}
        departments={departments}
        conditions={conditions}
      />

      <DoctorOverlay open={historyOpen} onClose={() => setHistoryOpen(false)} title="Conversation History" variant="sheet">
        <div className="h-[70vh]">
          <ConversationSidebar
            conversations={conversations}
            activeId={activeId}
            disabled={!patient}
            onSelect={(id) => selectConversation(patientId!, id)}
            onNew={newConversation}
            onRename={(id, title) =>
              setConversations(patientId!, (items) =>
                items.map((item) => (item.id === id ? { ...item, title } : item)),
              )
            }
            onDelete={(id) => {
              setConversations(patientId!, (items) => items.filter((item) => item.id !== id));
              if (activeId === id) {
                setActiveByPatient((current) => ({ ...current, [patientId!]: null }));
              }
            }}
            onCloseDrawer={() => setHistoryOpen(false)}
          />
        </div>
      </DoctorOverlay>

      <DoctorOverlay open={evidenceOpen} onClose={() => setEvidenceOpen(false)} title="Evidence & Sources" variant="sheet">
        <div className="h-[70vh]">
          <EvidencePanel sources={evidence} highlightId={highlightId} onClearHighlight={() => setHighlightId(null)} />
        </div>
      </DoctorOverlay>
    </div>
  );
}

/** A locally minted placeholder is not a UUID and must not be sent upstream. */
function isServerConversationId(value: string | null | undefined): boolean {
  if (!value) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
