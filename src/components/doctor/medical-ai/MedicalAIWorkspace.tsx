"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Brain, History, Layers, UserRound } from "lucide-react";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import {
  MEDICAL_AI_PATIENTS,
  answerQuestion,
  buildPatientSummary,
  conversationsFor,
  getMedicalAIPatient,
} from "@/lib/medical-ai/mock-data";
import type {
  AssistantMessage,
  Conversation,
  MedicalAIPatient,
  MedicalSource,
  PatientSummaryResponse,
  SummaryLanguage,
} from "@/lib/medical-ai/types";
import { MedicalAIHero } from "./MedicalAIHero";
import { PatientContextBar } from "./PatientContextBar";
import { PatientSelectionDialog } from "./PatientSelectionDialog";
import { ConversationSidebar } from "./ConversationSidebar";
import { MedicalAIChat, type ChatTab } from "./MedicalAIChat";
import { EvidencePanel } from "./EvidencePanel";
import { PatientSummaryView } from "./PatientSummaryView";

function nowId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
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
  const initialPatientId = searchParams.get("patient");
  const [patientId, setPatientId] = useState<string | null>(() =>
    initialPatientId && getMedicalAIPatient(initialPatientId) ? initialPatientId : null,
  );
  const patient = patientId ? getMedicalAIPatient(patientId) ?? null : null;

  const [conversationsByPatient, setConversationsByPatient] = useState<Record<string, Conversation[]>>({});
  const [activeByPatient, setActiveByPatient] = useState<Record<string, string | null>>({});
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
  const requestToken = useRef(0);
  const lastQuestion = useRef<string | null>(null);

  const conversations = patientId ? conversationsByPatient[patientId] ?? [] : [];
  const activeId = patientId ? activeByPatient[patientId] ?? null : null;
  const activeConversation = conversations.find((conversation) => conversation.id === activeId) ?? null;

  const seedPatient = useCallback((id: string) => {
    const seeded = conversationsFor(id);
    setConversationsByPatient((current) => (current[id] ? current : { ...current, [id]: seeded }));
    setActiveByPatient((active) =>
      active[id] ? active : { ...active, [id]: seeded[0]?.id ?? null },
    );
  }, []);

  useEffect(() => {
    if (!patientId) return;
    seedPatient(patientId);
    const seeded = getMedicalAIPatient(patientId);
    if (seeded) {
      setDepartment(seeded.department);
      setCondition(seeded.condition ?? "all");
    }
  }, [patientId, seedPatient]);

  useEffect(() => {
    setEvidence(lastAssistant(activeConversation)?.sources ?? []);
    setHighlightId(null);
  }, [activeConversation]);

  const selectPatient = (next: MedicalAIPatient) => {
    requestToken.current += 1;
    setPatientId(next.id);
    setPickerOpen(false);
    setHistoryOpen(false);
    setEvidenceOpen(false);
    setError(null);
    setLoading(false);
    setSummary(null);
    setSummaryLoading(false);
    setEvidence([]);
    setHighlightId(null);
    setTab("ask");
    setDepartment(next.department);
    setCondition(next.condition ?? "all");
    seedPatient(next.id);
    window.history.replaceState(null, "", `/doctor/medical-ai?patient=${next.id}`);
  };

  const updateConversations = (updater: (items: Conversation[]) => Conversation[]) => {
    if (!patientId) return;
    setConversationsByPatient((current) => ({
      ...current,
      [patientId]: updater(current[patientId] ?? []),
    }));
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
    updateConversations((items) => [conversation, ...items]);
    setActiveByPatient((current) => ({ ...current, [patientId]: conversation.id }));
    setEvidence([]);
    setHighlightId(null);
    setError(null);
    setTab("ask");
  };

  const send = (question: string) => {
    if (!patientId || loading) return;
    const trimmed = question.trim();
    if (!trimmed) return;

    const targetId = activeId;
    let conversationId = targetId;
    if (!conversationId) {
      const conversation: Conversation = {
        id: nowId("conv"),
        patientId,
        title: trimmed.slice(0, 60),
        updatedAt: new Date().toISOString(),
        messages: [],
      };
      updateConversations((items) => [conversation, ...items]);
      setActiveByPatient((current) => ({ ...current, [patientId]: conversation.id }));
      conversationId = conversation.id;
    }

    const doctorMessage = {
      id: nowId("msg"),
      role: "user" as const,
      content: trimmed,
      createdAt: new Date().toISOString(),
    };

    updateConversations((items) =>
      items.map((conversation) =>
        conversation.id === conversationId
          ? {
              ...conversation,
              title: conversation.messages.length === 0 ? trimmed.slice(0, 60) : conversation.title,
              updatedAt: doctorMessage.createdAt,
              messages: [...conversation.messages, doctorMessage],
            }
          : conversation,
      ),
    );

    lastQuestion.current = trimmed;
    setLoading(true);
    setError(null);
    const token = (requestToken.current += 1);

    window.setTimeout(() => {
      if (requestToken.current !== token) return;
      const result = answerQuestion(patientId, trimmed);

      if (result.status === "error") {
        setLoading(false);
        setError("The assistant could not complete this request. Please retry.");
        return;
      }

      const assistant: AssistantMessage = {
        id: nowId("msg"),
        role: "assistant",
        answer: result.answer,
        explanation: result.explanation,
        keyDetails: result.keyDetails,
        sources: result.sources,
        createdAt: new Date().toISOString(),
        status: result.status,
      };

      updateConversations((items) =>
        items.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, updatedAt: assistant.createdAt, messages: [...conversation.messages, assistant] }
            : conversation,
        ),
      );
      setEvidence(assistant.sources);
      setHighlightId(null);
      setLoading(false);
    }, 900);
  };

  const retry = () => {
    if (lastQuestion.current) send(lastQuestion.current);
  };

  const onCitation = (messageId: string, index: number) => {
    const message = activeConversation?.messages.find((item) => item.id === messageId);
    if (!message || message.role !== "assistant") return;
    const source = message.sources[index - 1];
    if (!source) return;
    setEvidence(message.sources);
    setHighlightId(source.document_id);
  };

  const generateSummary = () => {
    if (!patientId || summaryLoading) return;
    setSummaryLoading(true);
    setSummary(null);
    window.setTimeout(() => {
      const result = buildPatientSummary(patientId, language);
      setSummary(result);
      setEvidence(result.sources);
      setHighlightId(null);
      setSummaryLoading(false);
    }, 700);
  };

  const highlightSource = (documentId: string) => {
    setHighlightId(documentId);
    setEvidenceOpen(true);
  };

  const departments = useMemo(
    () => Array.from(new Set(MEDICAL_AI_PATIENTS.map((item) => item.department))).sort(),
    [],
  );
  const conditions = useMemo(
    () => Array.from(new Set(MEDICAL_AI_PATIENTS.map((item) => item.condition).filter(Boolean))).sort() as string[],
    [],
  );

  return (
    <div className="space-y-3">
      <MedicalAIHero />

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

      {!patient ? (
        <section className="grid place-items-center rounded-2xl border border-dashed border-[#D8E8E5] bg-white px-6 py-16 text-center dark:border-border dark:bg-surface">
          <div className="max-w-[420px]">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#E7FBF8] text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
              <Brain size={26} aria-hidden />
            </span>
            <h2 className="mt-3 text-[17px] font-bold text-[#0F2D4A] dark:text-foreground">Select a patient to begin</h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
              The Medical AI Assistant only answers from the records of the patient you select. Conversations and
              evidence are never shared between patients.
            </p>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-[#087F78] px-4 text-[12.5px] font-semibold text-white transition hover:bg-[#00645F] dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
            >
              <UserRound size={14} aria-hidden />
              Select Patient
            </button>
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
                onSelect={(id) => setActiveByPatient((current) => ({ ...current, [patientId!]: id }))}
                onNew={newConversation}
                onRename={(id, title) =>
                  updateConversations((items) => items.map((item) => (item.id === id ? { ...item, title } : item)))
                }
                onDelete={(id) => {
                  updateConversations((items) => items.filter((item) => item.id !== id));
                  if (activeId === id) setActiveByPatient((current) => ({ ...current, [patientId!]: null }));
                }}
              />
            </div>

            <div className="flex min-h-[520px] min-w-0 flex-col">
              {tab === "ask" ? (
                <MedicalAIChat
                  patient={patient}
                  conversation={activeConversation}
                  tab={tab}
                  onTabChange={setTab}
                  onSend={send}
                  onRetry={retry}
                  loading={loading}
                  error={error}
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
                      }}
                      summary={summary}
                      loading={summaryLoading}
                      onGenerate={generateSummary}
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
      />

      <DoctorOverlay open={historyOpen} onClose={() => setHistoryOpen(false)} title="Conversation History" variant="sheet">
        <div className="h-[70vh]">
          <ConversationSidebar
            conversations={conversations}
            activeId={activeId}
            disabled={!patient}
            onSelect={(id) => setActiveByPatient((current) => ({ ...current, [patientId!]: id }))}
            onNew={newConversation}
            onRename={(id, title) =>
              updateConversations((items) => items.map((item) => (item.id === id ? { ...item, title } : item)))
            }
            onDelete={(id) => {
              updateConversations((items) => items.filter((item) => item.id !== id));
              if (activeId === id) setActiveByPatient((current) => ({ ...current, [patientId!]: null }));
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
