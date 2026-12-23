"use client";

import { useEffect, useRef, useState } from "react";
import {
  Brain,
  Check,
  Copy,
  Send,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { Avatar } from "@/components/patient/ui";
import { formatDocDate, formatMessageTime } from "@/lib/medical-ai/format";
import type { AssistantMessage, ChatMessage, Conversation, MedicalAIPatient } from "@/lib/medical-ai/types";
import { cn } from "@/lib/cn";

export type ChatTab = "ask" | "summary";

export type EvidenceReadiness = {
  total: number;
  ready: number;
  processing: number;
  failed: number;
};

export function MedicalAIChat({
  patient,
  conversation,
  tab,
  onTabChange,
  onSend,
  onRetry,
  loading,
  error,
  readiness,
  onCitationClick,
  onFeedback,
}: {
  patient: MedicalAIPatient | null;
  conversation: Conversation | null;
  tab: ChatTab;
  onTabChange: (tab: ChatTab) => void;
  onSend: (question: string) => void;
  onRetry: () => void;
  loading: boolean;
  error: string | null;
  /** Indexed-document readiness for the selected patient, when known. */
  readiness?: EvidenceReadiness | null;
  onCitationClick: (messageId: string, index: number) => void;
  onFeedback: (messageId: string, value: "up" | "down") => void;
}) {
  const messages = conversation?.messages ?? [];
  // The composer is controlled here so a suggested question can fill the input
  // for the doctor to review instead of firing a query immediately.
  const [draft, setDraft] = useState("");

  return (
    <section className="flex h-full min-h-0 flex-col rounded-2xl border border-[#E6EFEE] bg-white shadow-[0_10px_30px_-26px_rgba(15,45,74,0.35)] dark:border-border dark:bg-surface">
      <div role="tablist" aria-label="Medical AI views" className="flex items-center gap-1 border-b border-[#EDF3F3] px-3 pt-2 dark:border-border">
        <TabButton active={tab === "ask"} onClick={() => onTabChange("ask")} icon={Sparkles} label="Ask AI" />
        <TabButton active={tab === "summary"} onClick={() => onTabChange("summary")} icon={Brain} label="Patient Summary" />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {tab === "ask" ? (
          messages.length === 0 ? (
            <ChatEmptyState
              patient={patient}
              onPick={setDraft}
              disabled={!patient}
              readiness={readiness ?? null}
            />
          ) : (
            <div className="space-y-2.5">
              {messages.map((message) =>
                message.role === "user" ? (
                  <DoctorMessage key={message.id} message={message} patient={patient} />
                ) : (
                  <AIResponseCard
                    key={message.id}
                    message={message}
                    onCitationClick={(index) => onCitationClick(message.id, index)}
                    onFeedback={(value) => onFeedback(message.id, value)}
                  />
                ),
              )}
              {loading ? <LoadingBubble /> : null}
              {error ? (
                <div className="rounded-xl border border-[#F3C9CE] bg-[#FFF5F6] px-3 py-2.5 text-[12px] text-[#A3282F] dark:border-[#E5484D]/50 dark:bg-[#E5484D]/15 dark:text-[#FFC9D1]">
                  <p>{error}</p>
                  <button type="button" onClick={onRetry} className="mt-1.5 rounded-full bg-[#D92B33] px-3 py-1 text-[11px] font-semibold text-white">
                    Retry
                  </button>
                </div>
              ) : null}
            </div>
          )
        ) : null}
      </div>

      <Composer
        disabled={!patient || tab !== "ask"}
        loading={loading}
        onSend={(question) => {
          setDraft("");
          onSend(question);
        }}
        patientName={patient?.name}
        value={draft}
        onChange={setDraft}
      />
    </section>
  );
}

function TabButton({
  active,
  onClick,
  icon: Icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof Sparkles;
  label: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "relative inline-flex items-center gap-1.5 rounded-t-lg px-3 py-2 text-[12.5px] font-semibold transition",
        active
          ? "text-[#087F78] dark:text-primary-dark"
          : "text-[#5B6B7C] hover:text-[#0F2D4A] dark:text-foreground-secondary dark:hover:text-foreground",
      )}
    >
      <Icon size={14} aria-hidden />
      {label}
      {active ? <span className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-[#087F78] dark:bg-primary" /> : null}
    </button>
  );
}

function ChatEmptyState({
  patient,
  onPick,
  disabled,
  readiness,
}: {
  patient: MedicalAIPatient | null;
  onPick: (question: string) => void;
  disabled: boolean;
  readiness: EvidenceReadiness | null;
}) {
  const suggestions = [
    "What medications are recorded in this patient's documents?",
    "What do the available laboratory results show?",
    "Summarize the patient's available medical history.",
    "What information is in the previous medical reports?",
  ];
  const noEvidence = readiness !== null && readiness.ready === 0;

  return (
    <div className="grid h-full place-items-center py-8 text-center">
      <div className="max-w-[420px]">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[#E7FBF8] text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
          <Brain size={24} aria-hidden />
        </span>
        <h3 className="mt-3 text-[16px] font-bold text-[#0F2D4A] dark:text-foreground">
          {patient ? `What would you like to know about ${patient.name}?` : "Select a patient to begin"}
        </h3>
        <p className="mt-1 text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
          {patient
            ? "Ask questions about medications, laboratory results, medical reports, and previous visits."
            : "The assistant only answers from the selected patient's records."}
        </p>
        {patient && noEvidence ? (
          <div className="mt-3 rounded-xl border border-[#F7E4BF] bg-[#FFF8EC] px-3 py-2.5 text-left text-[12px] leading-relaxed text-[#8A6A1E] dark:border-[#FBBF24]/35 dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]">
            <p className="font-semibold">No documents are ready for Medical AI yet</p>
            <p className="mt-0.5">
              {readiness && readiness.total > 0
                ? `${readiness.total} document${readiness.total === 1 ? " is" : "s are"} uploaded but not yet indexed${
                    readiness.processing > 0 ? ` (${readiness.processing} still processing)` : ""
                  }${readiness.failed > 0 ? ` (${readiness.failed} failed)` : ""}.`
                : "This patient has no uploaded documents."}{" "}
              Answers will be limited until a document is indexed — an empty answer is not a
              clinical finding.
            </p>
          </div>
        ) : null}
        {patient ? (
          <>
            <p className="mt-3 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5B6B7C] dark:text-foreground-muted">
              Suggested questions — click to edit before sending
            </p>
            <ul className="mt-1.5 space-y-1.5 text-left">
              {suggestions.map((question) => (
                <li key={question}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onPick(question)}
                    className="w-full rounded-xl border border-[#E8F0EF] bg-[#FBFEFD] px-3 py-2 text-left text-[12px] text-[#33475B] transition hover:border-[#BFE8E2] hover:bg-[#F2FBF9] disabled:opacity-60 dark:border-border dark:bg-surface-muted dark:text-foreground-secondary dark:hover:border-primary/50 dark:hover:bg-surface-hover"
                  >
                    {question}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </div>
  );
}

function DoctorMessage({ message, patient }: { message: ChatMessage; patient: MedicalAIPatient | null }) {
  if (message.role !== "user") return null;
  return (
    <div data-message-role="user" className="flex items-end justify-end gap-2">
      <div className="max-w-[78%]">
        <div className="rounded-2xl rounded-br-md bg-[#E7FBF8] px-3 py-2 text-[12.5px] leading-relaxed text-[#0F2D4A] dark:bg-primary/25 dark:text-foreground">
          {message.content}
        </div>
        <p className="mt-1 text-right text-[10.5px] text-[#5B6B7C] dark:text-foreground-muted">
          {formatMessageTime(message.createdAt)}
        </p>
      </div>
      {patient ? <Avatar name={patient.name} size={28} /> : null}
    </div>
  );
}

function AIResponseCard({
  message,
  onCitationClick,
  onFeedback,
}: {
  message: AssistantMessage;
  onCitationClick: (index: number) => void;
  onFeedback: (value: "up" | "down") => void;
}) {
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<"up" | "down" | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.answer.replace(/\*\*/g, ""));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex items-start gap-2">
      <span className="mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#E7FBF8] dark:bg-primary/20 text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
        <Brain size={14} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="rounded-2xl rounded-tl-md border border-[#E6EFEE] bg-white px-3 py-2.5 dark:border-border dark:bg-surface-elevated">
          <p className="text-[12px] leading-[1.55] text-[#33475B] dark:text-foreground">
            {renderInline(message.answer, message.citationMapping ? onCitationClick : undefined, message.sources.length)}
          </p>

          {message.sources.length ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-[#F4FCFA] px-2.5 py-1.5 dark:bg-surface-muted">
              <span className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-[#087F78] dark:text-primary-dark">
                Sources Used:
              </span>
              {message.sources.map((source, index) => (
                <button
                  key={`${source.documentId}-${index}`}
                  type="button"
                  onClick={() => onCitationClick(index + 1)}
                  className="rounded-full px-1.5 py-0.5 text-[10.5px] font-medium text-[#2F6B6A] underline-offset-2 hover:underline dark:text-foreground-secondary"
                >
                  [{index + 1}] {docTypeLabel(source.docType)} — {formatDocDate(source.docDate)}
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-2.5 rounded-lg bg-[#FFF8EC] px-2.5 py-1.5 text-[10.5px] text-[#8A6A1E] dark:bg-[#D98A0B]/15 dark:text-[#FCD34D]">
              No supporting document was found for this question. An empty result is not a clinical
              finding.
            </p>
          )}

          <div className="mt-2.5 flex items-center gap-1 border-t border-[#F1F6F6] pt-2 dark:border-border">
            <button type="button" onClick={copy} aria-label="Copy response" className="grid h-6 w-6 place-items-center rounded-md text-[#5B6B7C] hover:bg-[#F3F9F8] dark:text-foreground-muted dark:hover:bg-surface-hover">
              {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
            </button>
            <button
              type="button"
              aria-label="Helpful"
              aria-pressed={feedback === "up"}
              onClick={() => {
                setFeedback("up");
                onFeedback("up");
              }}
              className={cn(
                "grid h-6 w-6 place-items-center rounded-md hover:bg-[#F3F9F8] dark:hover:bg-surface-hover",
                feedback === "up" ? "text-[#087F78] dark:text-primary-dark" : "text-[#5B6B7C] dark:text-foreground-muted",
              )}
            >
              <ThumbsUp size={13} aria-hidden />
            </button>
            <button
              type="button"
              aria-label="Not helpful"
              aria-pressed={feedback === "down"}
              onClick={() => {
                setFeedback("down");
                onFeedback("down");
              }}
              className={cn(
                "grid h-6 w-6 place-items-center rounded-md hover:bg-[#F3F9F8] dark:hover:bg-surface-hover",
                feedback === "down" ? "text-[#E5484D] dark:text-[#FFC9D1]" : "text-[#5B6B7C] dark:text-foreground-muted",
              )}
            >
              <ThumbsDown size={13} aria-hidden />
            </button>
            <span className="ml-auto text-[10.5px] text-[#5B6B7C] dark:text-foreground-muted">
              {formatMessageTime(message.createdAt)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function LoadingBubble() {
  return (
    <div className="flex items-center gap-2 text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
      <span className="grid h-7 w-7 place-items-center rounded-full bg-[#E7FBF8] dark:bg-primary/20 text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
        <Brain size={14} className="animate-pulse" aria-hidden />
      </span>
      <span className="inline-flex items-center gap-1 rounded-xl bg-[#F4FCFA] px-3 py-2 dark:bg-surface-muted">
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#087F78] dark:bg-primary-dark" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#087F78] [animation-delay:120ms] dark:bg-primary-dark" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#087F78] [animation-delay:240ms] dark:bg-primary-dark" />
        <span className="ml-1.5">Searching patient records…</span>
      </span>
    </div>
  );
}

function Composer({
  disabled,
  loading,
  onSend,
  patientName,
  value,
  onChange,
}: {
  disabled: boolean;
  loading: boolean;
  onSend: (value: string) => void;
  patientName?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [composing, setComposing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!ref.current) return;
    ref.current.style.height = "auto";
    ref.current.style.height = `${Math.min(ref.current.scrollHeight, 120)}px`;
  }, [value]);

  // A suggested question fills the box; put the cursor at the end so it can be edited.
  useEffect(() => {
    if (value && ref.current && document.activeElement !== ref.current) {
      ref.current.focus();
      ref.current.setSelectionRange(value.length, value.length);
    }
  }, [value]);

  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed || disabled || loading) return;
    if (trimmed.length > 2000) {
      setError("Questions are limited to 2,000 characters.");
      return;
    }
    setError(null);
    onSend(trimmed);
  };

  return (
    <div className="border-t border-[#EDF3F3] p-2.5 dark:border-border">
      <div className="flex items-end gap-2 rounded-xl border border-[#E1EBEA] bg-white px-2.5 py-1.5 focus-within:border-[#087F78] focus-within:ring-2 focus-within:ring-[#0A9189]/15 dark:border-border dark:bg-input-background">
        <textarea
          ref={ref}
          rows={1}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !composing) {
              event.preventDefault();
              submit();
            }
          }}
          placeholder={patientName ? "Ask a question about this patient's records..." : "Select a patient to ask a question..."}
          aria-label="Question"
          dir="auto"
          className="max-h-[120px] min-h-[28px] flex-1 resize-none bg-transparent py-1 text-[12.5px] leading-relaxed text-[#0F2D4A] placeholder:text-[#94A3B8] outline-none disabled:cursor-not-allowed dark:text-foreground dark:placeholder:text-input-placeholder"
        />
        <button
          type="button"
          onClick={submit}
          disabled={disabled || loading || !value.trim()}
          aria-label="Send question"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#087F78] text-white transition hover:bg-[#00645F] disabled:cursor-not-allowed disabled:bg-[#C9DCD9] disabled:text-white/80 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover dark:disabled:bg-surface-muted dark:disabled:text-foreground-muted"
        >
          <Send size={15} aria-hidden />
        </button>
      </div>
      <div className="mt-1 flex items-center justify-between px-1">
        <p className="text-[10px] text-[#5B6B7C] dark:text-foreground-muted">
          Review original patient records before making clinical decisions.
        </p>
        <span className={cn("text-[10px]", value.length > 2000 ? "text-[#D92B33] dark:text-[#FFC9D1]" : "text-[#5B6B7C] dark:text-foreground-muted")}>
          {value.length}/2000
        </span>
      </div>
      {error ? <p className="mt-1 px-1 text-[10.5px] text-[#D92B33] dark:text-[#FFC9D1]">{error}</p> : null}
    </div>
  );
}

export function docTypeLabel(type: string): string {
  switch (type) {
    case "lab_result":
      return "Lab Result";
    case "prescription":
      return "Prescription";
    case "radiology":
      return "Imaging Report";
    case "medical_report":
      return "Medical Report";
    case "session_report":
      return "Consultation Report";
    default:
      return "Document";
  }
}

/** Render a clickable marker only for answers with the canonical mapping. */
function renderInline(text: string, onCitationClick?: (index:number)=>void, sourceCount=0) {
  const tokens = text.split(/(\*\*[^*]+\*\*|\[\d+\])/g).filter(Boolean);
  return tokens.map((token, index) => {
    if (token.startsWith("**") && token.endsWith("**")) {
      return (
        <strong key={index} className="font-semibold text-[#0F2D4A] dark:text-foreground">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (/^\[\d+\]$/.test(token)) {
      const citation=Number(token.slice(1,-1));
      if (onCitationClick && citation>0 && citation<=sourceCount) return <button type="button" key={index} aria-label={`Show source ${citation}`} className="mx-0.5 rounded text-xs font-semibold text-foreground underline" onClick={()=>onCitationClick(citation)}>{token}</button>;
      return (
        <span
          key={index}
          className="mx-0.5 align-super text-[10.5px] font-semibold text-[#5B6B7C] dark:text-foreground-muted"
        >
          {token}
        </span>
      );
    }
    return <span key={index}>{token}</span>;
  });
}
