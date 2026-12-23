"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Brain,
  CalendarDays,
  ClipboardList,
  Clock3,
  Droplets,
  ExternalLink,
  FileText,
  FlaskConical,
  Heart,
  HeartPulse,
  MoreVertical,
  Phone,
  Pill,
  Play,
  Stethoscope,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Avatar } from "@/components/patient/ui";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import { useDoctorWorkspace } from "@/components/doctor/DoctorWorkspace";
import { useConsultationWorkflow } from "@/components/doctor/consultation/ConsultationWorkflowProvider";
import { DoctorCard, DoctorStatusBadge } from "@/components/doctor/overview/OverviewSections";
import { describeStage } from "@/components/doctor/overview/PriorityPanels";
import { RevealOnScroll } from "@/components/motion/RevealOnScroll";
import { formatPortalDate } from "@/lib/mock/doctorPortal";
import {
  consultationReason,
  consultationStartedAt,
  type ApiConsultationSummary,
} from "@/lib/api/doctor";
import {
  getPatientFollowUps,
  getPatientReports,
  reportReviewStep,
  type ConsultationEntry,
} from "@/lib/consultation/selectors";
import {
  type PatientDocument,
  type PatientLab,
  type PatientRecord,
} from "@/lib/mock/doctorPatients";
import { doctorApi, type ApiPatientDocument } from "@/lib/api/doctor";
import { chartToRecord } from "@/lib/doctor/adapters";
import { StartConsultationDialog } from "./StartConsultationDialog";
import { DocumentReviewDialog } from "./DocumentReviewDialog";
import { OcrLine } from "@/components/ui/OcrLine";
import { useVisibleInterval } from "@/lib/hooks/useVisibleInterval";
import { cn } from "@/lib/cn";

/* ------------------------------------------------------------------ */
/* Workspace sections                                                  */
/* ------------------------------------------------------------------ */

type WorkspaceTab = "overview" | "history" | "records" | "visits" | "follow-ups";
type RecordsSection = "all" | "documents" | "labs" | "reports";
type HistorySection = "all" | "allergies" | "conditions" | "medications";

const TABS: { key: WorkspaceTab; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "history", label: "Medical History" },
  { key: "records", label: "Medical Records" },
  { key: "visits", label: "Previous Visits" },
  { key: "follow-ups", label: "Follow-ups" },
];

/**
 * Map a `?tab=` value (including legacy keys) onto a workspace section.
 * Old deep links such as `?tab=labs` or `?tab=medications` keep working and
 * land on the right sub-section instead of a dead tab.
 */
function resolveWorkspace(raw: string | null): {
  tab: WorkspaceTab;
  records?: RecordsSection;
  history?: HistorySection;
} {
  switch (raw) {
    case "history":
      return { tab: "history" };
    case "medications":
      return { tab: "history", history: "medications" };
    case "records":
      return { tab: "records" };
    case "labs":
      return { tab: "records", records: "labs" };
    case "reports":
      return { tab: "records", records: "reports" };
    case "documents":
      return { tab: "records", records: "documents" };
    case "visits":
      return { tab: "visits" };
    case "follow-ups":
      return { tab: "follow-ups" };
    default:
      return { tab: "overview" };
  }
}

function workspaceUrl(patientId: string, tab: WorkspaceTab, section?: string): string {
  const base = `/doctor/patients/${encodeURIComponent(patientId)}`;
  const params = new URLSearchParams({ tab });
  if (section && section !== "all") params.set("section", section);
  return `${base}?${params.toString()}`;
}

const LAB_TONE: Record<PatientLab["status"], string> = {
  Normal: "bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-[#F4F8F5]",
  High: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D]",
  Low: "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#3B6EF6] dark:text-[#BFDBFE]",
};

const DOC_ICON: Record<PatientDocument["type"], LucideIcon> = {
  "Lab report": FlaskConical,
  Imaging: HeartPulse,
  Referral: FileText,
  Consent: FileText,
  "Visit summary": FileText,
};

function formatClockTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function FullPatientProfile({
  patientId,
  initialTab = "overview",
  initialSection,
}: {
  patientId: string;
  initialTab?: string;
  initialSection?: string | null;
}) {
  const router = useRouter();
  const { appointments, startConsultation } = useDoctorWorkspace();
  const { entries, consultations, stateFor } = useConsultationWorkflow();
  const [record, setRecord] = useState<PatientRecord | null>(null);
  const [recordState, setRecordState] = useState<"loading" | "ready" | "error">("loading");
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setRecordState("loading");
    doctorApi
      .getPatientRecord(patientId)
      .then((payload) => {
        if (cancelled) return;
        const mapped = chartToRecord(payload);
        setRecord(mapped);
        setRecordState(mapped ? "ready" : "error");
      })
      .catch(() => {
        if (cancelled) return;
        setRecord(null);
        setRecordState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [patientId, reloadToken]);

  const consultationEntries = entries();
  const resolved = useMemo(() => resolveWorkspace(initialTab), [initialTab]);
  const [tab, setTabState] = useState<WorkspaceTab>(resolved.tab);
  const [recordsSection, setRecordsSection] = useState<RecordsSection>(
    resolved.records ?? "all",
  );
  const [historySection, setHistorySection] = useState<HistorySection>(
    resolved.history ?? "all",
  );

  // A new patient id must never keep the previous patient's section state.
  useEffect(() => {
    const next = resolveWorkspace(initialTab);
    setTabState(next.tab);
    setRecordsSection(next.records ?? "all");
    setHistorySection(next.history ?? "all");
  }, [patientId, initialTab]);

  const setTab = (next: WorkspaceTab, section?: string) => {
    setTabState(next);
    if (next === "records") setRecordsSection((section as RecordsSection) ?? "all");
    if (next === "history") setHistorySection((section as HistorySection) ?? "all");
    window.history.replaceState(null, "", workspaceUrl(patientId, next, section));
  };

  const setRecords = (section: RecordsSection) => {
    setRecordsSection(section);
    window.history.replaceState(null, "", workspaceUrl(patientId, "records", section));
  };

  const setHistory = (section: HistorySection) => {
    setHistorySection(section);
    window.history.replaceState(null, "", workspaceUrl(patientId, "history", section));
  };

  const [consultOpen, setConsultOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  if (recordState === "loading") {
    return (
      <div className="space-y-3">
        <DoctorCard className="p-8 text-center">
          <p className="text-[12.5px] text-[#7A8CA0] dark:text-foreground-muted">
            Loading the patient record…
          </p>
        </DoctorCard>
      </div>
    );
  }

  if (!record) {
    return (
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => router.push("/doctor/patients")}
          className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary transition hover:text-[#0A9189] dark:hover:text-primary-light"
        >
          <ArrowLeft size={13} aria-hidden />
          Back to My Patients
        </button>
        <DoctorCard className="p-8 text-center">
          <p className="text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
            This record could not be opened
          </p>
          <p className="mt-1 text-[12.5px] text-[#7A8CA0] dark:text-foreground-muted">
            The patient is not part of your accessible patient list, or the record could not be
            loaded.
          </p>
          <button
            type="button"
            onClick={() => setReloadToken((value) => value + 1)}
            className="mt-3 h-8 rounded-full bg-[#0A9189] px-3.5 text-[12px] font-semibold text-white dark:bg-primary dark:text-primary-foreground"
          >
            Retry
          </button>
        </DoctorCard>
      </div>
    );
  }

  const { patient } = record;

  /* ----------------------- appointment context ----------------------- */
  const patientAppointments = appointments.filter((item) => item.patientId === patientId);
  const activeConsultation =
    consultations.find((item) => item.patientUserId === patientId && item.status === "in_progress") ??
    null;
  const waitingAppointment =
    patientAppointments.find((item) => item.status === "Waiting" || item.status === "Arrived") ?? null;
  const inProgressAppointment =
    patientAppointments.find((item) => item.status === "In Progress") ?? null;
  const contextAppointment = inProgressAppointment ?? waitingAppointment ?? patientAppointments[0] ?? null;
  const patientConsultations = consultations.filter((item) => item.patientUserId === patientId);
  const activeState = activeConsultation ? stateFor(activeConsultation.id) : null;
  const activeStage = activeState ? describeStage(activeState) : null;

  const resumeConsultation = () => {
    const appointmentId = activeConsultation?.appointmentId ?? inProgressAppointment?.id;
    if (appointmentId) router.push(`/doctor/consultation/${appointmentId}`);
    else router.push("/doctor/consultation");
  };

  return (
    <div className="space-y-3">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-[12px]">
        <button
          type="button"
          onClick={() => router.push("/doctor/patients")}
          className="inline-flex items-center gap-1.5 font-semibold text-[#5B6B7C] transition hover:text-[#0A9189] dark:text-foreground-secondary dark:hover:text-primary-light"
        >
          <ArrowLeft size={13} aria-hidden />
          My Patients
        </button>
        <span aria-hidden className="text-[#C3CFDA] dark:text-foreground-muted">/</span>
        <span className="truncate font-semibold text-[#0F2D4A] dark:text-foreground">{patient.name}</span>
      </nav>

      {/* Identity header */}
      <RevealOnScroll y={12}>
        <DoctorCard className="overflow-visible p-3.5 sm:p-4">
          <div className="flex flex-wrap items-start gap-3">
            <Avatar name={patient.name} size={58} />
            <div className="min-w-0 flex-1">
              <h1 className="text-[17px] font-bold tracking-[-0.01em] text-[#0F2D4A] dark:text-foreground sm:text-[19px]">
                {patient.name}
              </h1>
              <p className="mt-0.5 text-[12.5px] text-[#7187A6] dark:text-foreground-muted">
                Patient ID: {patient.mrn}
                {" · "}
                {patient.age !== null ? `${patient.age} years` : "Age not recorded"}
                {patient.gender !== "Not recorded" ? ` · ${patient.gender}` : ""}
              </p>

              <ul className="mt-2 flex flex-wrap items-center gap-1.5">
                {record.primaryCondition ? (
                  <Badge tone="bg-[#FFF1F3] dark:bg-[#E5484D]/20 text-[#C0353B] dark:text-[#FFC9D1]" icon={Heart}>
                    {record.primaryCondition}
                  </Badge>
                ) : null}
                {record.medications[0] ? (
                  <Badge tone="bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#3B6EF6] dark:text-[#BFDBFE]" icon={Pill}>
                    {`${record.medications[0].name} ${record.medications[0].dose} ${record.medications[0].frequency}`.trim()}
                  </Badge>
                ) : null}
                {patient.allergies.length > 0 ? (
                  <Badge tone="bg-[#FFF1F3] dark:bg-[#E5484D]/20 text-[#C0353B] dark:text-[#FFC9D1]" icon={AlertTriangle}>
                    {patient.allergies.join(", ")}
                  </Badge>
                ) : null}
              </ul>
            </div>

            <div className="flex w-full items-center gap-1.5 sm:w-auto">
              {activeConsultation || inProgressAppointment ? (
                <button
                  type="button"
                  onClick={resumeConsultation}
                  className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-full bg-[#0A9189] px-4 text-[12px] font-semibold text-white shadow-[0_12px_24px_-16px_rgba(10,145,137,0.9)] transition hover:bg-[#087F78] sm:flex-none dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
                >
                  <Play size={12} aria-hidden fill="currentColor" />
                  Resume Consultation
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConsultOpen(true)}
                  className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-full bg-[#0A9189] px-4 text-[12px] font-semibold text-white shadow-[0_12px_24px_-16px_rgba(10,145,137,0.9)] transition hover:bg-[#087F78] sm:flex-none dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
                >
                  <Stethoscope size={13} aria-hidden />
                  Start Consultation
                </button>
              )}
              <button
                type="button"
                onClick={() => router.push(`/doctor/medical-ai?patient=${patientId}`)}
                className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-full border border-[#0A9189]/30 bg-[#E7FBF8] px-3.5 text-[12px] font-semibold text-[#0A9189] transition hover:bg-[#DDF7F2] sm:flex-none dark:border-primary/40 dark:bg-primary/15 dark:text-primary-dark dark:hover:bg-primary/25"
              >
                <Brain size={13} aria-hidden />
                Ask Medical AI
              </button>
              <div ref={menuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((current) => !current)}
                  aria-label="More patient actions"
                  aria-expanded={menuOpen}
                  className="grid h-9 w-9 place-items-center rounded-full border border-[#E6EFEE] text-[#5B6B7C] transition hover:bg-[#F8FCFB] hover:text-[#0F2D4A] dark:border-border dark:bg-surface-muted dark:text-foreground-secondary dark:hover:bg-surface-hover dark:hover:text-foreground"
                >
                  <MoreVertical size={15} />
                </button>
                {menuOpen ? (
                  <div
                    role="menu"
                    className="absolute right-0 top-[calc(100%+6px)] z-30 w-[190px] overflow-hidden rounded-xl border border-[#E6EFEE] bg-white p-1 shadow-[0_20px_44px_-24px_rgba(15,45,74,0.45)] dark:border-border dark:bg-surface"
                  >
                    <MenuItem
                      onClick={() => {
                        setMenuOpen(false);
                        setTab("records", "labs");
                      }}
                      icon={FlaskConical}
                      label="Review lab results"
                    />
                    <MenuItem
                      onClick={() => {
                        setMenuOpen(false);
                        setTab("records", "documents");
                      }}
                      icon={FileText}
                      label="Open documents"
                    />
                    <MenuItem
                      onClick={() => {
                        setMenuOpen(false);
                        setTab("visits");
                      }}
                      icon={CalendarDays}
                      label="Previous visits"
                    />
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {/* Current appointment / consultation context */}
          {activeConsultation || contextAppointment ? (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-[#F7FCFB] px-3 py-2 text-[12px] text-[#33475B] dark:bg-surface-muted dark:text-foreground-secondary">
              {activeConsultation ? (
                <>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F2D4A] dark:text-foreground">
                    <Stethoscope size={12} aria-hidden className="text-[#0A9189] dark:text-primary-dark" />
                    Consultation in progress
                  </span>
                  <span>{consultationReason(activeConsultation)}</span>
                  {consultationStartedAt(activeConsultation) ? (
                    <span>· started {formatClockTime(consultationStartedAt(activeConsultation))}</span>
                  ) : null}
                  {activeStage ? (
                    <span className="rounded-full bg-[#FFF6E5] px-2 py-[2px] text-[11px] font-semibold text-[#8A5A06] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]">
                      {activeStage.label}
                    </span>
                  ) : null}
                </>
              ) : contextAppointment ? (
                <>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F2D4A] dark:text-foreground">
                    <CalendarDays size={12} aria-hidden className="text-[#0A9189] dark:text-primary-dark" />
                    Today&apos;s appointment
                  </span>
                  <span>
                    {contextAppointment.time} · {contextAppointment.reason}
                  </span>
                  <DoctorStatusBadge status={contextAppointment.status} />
                </>
              ) : null}
            </div>
          ) : null}

          {/* Tabs */}
          <div
            role="tablist"
            aria-label="Patient record sections"
            className="mt-3 flex gap-1 overflow-x-auto rounded-full bg-[#F5FAFA] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden dark:bg-surface-muted"
          >
            {TABS.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab === item.key}
                onClick={() => setTab(item.key)}
                className={cn(
                  "shrink-0 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors duration-150",
                  tab === item.key
                    ? "bg-[#0A9189] text-white shadow-[0_8px_18px_-12px_rgba(10,145,137,0.9)] dark:bg-primary dark:text-primary-foreground"
                    : "text-[#5B6B7C] hover:bg-white hover:text-[#0F2D4A] dark:text-foreground-secondary dark:hover:bg-surface-hover dark:hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </DoctorCard>
      </RevealOnScroll>

      <div key={tab} className="page-enter">
        {tab === "overview" ? (
          <OverviewTab
            record={record}
            consultations={patientConsultations}
            contextAppointment={contextAppointment}
            onOpenTab={setTab}
          />
        ) : null}
        {tab === "history" ? (
          <HistoryTab record={record} section={historySection} onSection={setHistory} />
        ) : null}
        {tab === "records" ? (
          <RecordsTab
            record={record}
            patientId={patientId}
            entries={consultationEntries}
            section={recordsSection}
            onSection={setRecords}
            onOpenReview={(appointmentId, step) =>
              router.push(`/doctor/consultation/${appointmentId}?step=${step}`)
            }
          />
        ) : null}
        {tab === "visits" ? (
          <VisitsTab
            consultations={patientConsultations}
            stateFor={stateFor}
            onOpen={(appointmentId) => router.push(`/doctor/consultation/${appointmentId}`)}
          />
        ) : null}
        {tab === "follow-ups" ? (
          <FollowUpsTab
            entries={consultationEntries}
            patientId={patientId}
            record={record}
            onOpenConsultation={(appointmentId) =>
              router.push(`/doctor/consultation/${appointmentId}`)
            }
          />
        ) : null}
      </div>

      <p className="text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
        Read-only view of the patient&apos;s record, loaded from the chart endpoint under your care
        access. Changes to the clinical record are made only through doctor-approved consultation
        reports.
      </p>

      <StartConsultationDialog
        open={consultOpen}
        patientName={patient.name}
        patientReference={patient.mrn}
        appointment={waitingAppointment}
        starting={starting}
        onClose={() => setConsultOpen(false)}
        onOpenSchedule={() => {
          setConsultOpen(false);
          router.push("/doctor/appointments");
        }}
        onConfirm={async (appointmentId) => {
          setStarting(true);
          const ok = await startConsultation(appointmentId);
          setStarting(false);
          setConsultOpen(false);
          if (ok) router.push(`/doctor/consultation/${appointmentId}`);
        }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Overview                                                            */
/* ------------------------------------------------------------------ */

function OverviewTab({
  record,
  consultations,
  contextAppointment,
  onOpenTab,
}: {
  record: PatientRecord;
  consultations: ApiConsultationSummary[];
  contextAppointment: ReturnType<typeof useDoctorWorkspace>["appointments"][number] | null;
  onOpenTab: (tab: WorkspaceTab, section?: string) => void;
}) {
  const { patient } = record;
  const latestConsultation = consultations[0] ?? null;

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <DoctorCard className="p-3.5">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Patient Information</h2>
        <ul className="mt-2.5 space-y-2">
          <InfoRow
            icon={CalendarDays}
            label="Date of Birth"
            value={
              record.dateOfBirth
                ? `${formatPortalDate(record.dateOfBirth)}${patient.age !== null ? ` (${patient.age} years)` : ""}`
                : "Not recorded"
            }
          />
          <InfoRow icon={Users} label="Gender" value={patient.gender} />
          <InfoRow icon={Phone} label="Phone" value={patient.phone || "Not recorded"} />
          <InfoRow icon={UserRound} label="Email" value={patient.email || "Not recorded"} />
        </ul>
      </DoctorCard>

      <DoctorCard className="p-3.5">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Clinical Summary</h2>
        <ul className="mt-2.5 space-y-2">
          <InfoRow icon={HeartPulse} label="Primary Condition" value={record.primaryCondition ?? "Not recorded"} />
          <InfoRow
            icon={Heart}
            label="Other Conditions"
            value={patient.conditions.slice(1).join(", ") || "Not recorded"}
          />
          <InfoRow
            icon={AlertTriangle}
            label="Allergies"
            value={patient.allergies.length > 0 ? patient.allergies.join(", ") : "No allergy recorded"}
            tone={patient.allergies.length > 0 ? "text-[#C0353B] dark:text-[#FFC9D1]" : undefined}
          />
          <InfoRow
            icon={Pill}
            label="Current Medications"
            value={patient.medications.length > 0 ? patient.medications.join(", ") : "None recorded"}
          />
        </ul>
        <button
          type="button"
          onClick={() => onOpenTab("history")}
          className="mt-2.5 text-[12px] font-semibold text-[#0A9189] transition hover:text-[#087F78] dark:text-primary-dark"
        >
          Open medical history
        </button>
      </DoctorCard>

      <DoctorCard className="p-3.5">
        <SectionHeader title="Current Visit" action="Open visits" onAction={() => onOpenTab("visits")} />
        {contextAppointment ? (
          <div className="mt-2.5 space-y-1 text-[12.5px] text-[#33475B] dark:text-foreground">
            <p className="font-medium text-[#0F2D4A] dark:text-foreground">
              {contextAppointment.time} · {contextAppointment.reason}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <DoctorStatusBadge status={contextAppointment.status} />
              <span className="text-[12px] text-[#8A9AAA] dark:text-foreground-muted">
                {contextAppointment.location || "Location not set"} · {contextAppointment.durationMinutes} min
              </span>
            </div>
          </div>
        ) : (
          <p className="mt-2 text-[12.5px] text-[#9AA9B8] dark:text-foreground-muted">
            No appointment with you today.
          </p>
        )}
      </DoctorCard>

      <DoctorCard className="p-3.5">
        <SectionHeader title="Latest Consultation" action="Open visits" onAction={() => onOpenTab("visits")} />
        {latestConsultation ? (
          <div className="mt-2.5 space-y-1 text-[12.5px] text-[#33475B] dark:text-foreground">
            <p className="font-medium text-[#0F2D4A] dark:text-foreground">
              {consultationReason(latestConsultation)}
            </p>
            <p className="text-[12px] text-[#8A9AAA] dark:text-foreground-muted">
              {consultationStartedAt(latestConsultation)
                ? new Date(consultationStartedAt(latestConsultation)!).toLocaleDateString()
                : "Date not recorded"}{" "}
              · {latestConsultation.status.replace(/_/g, " ")}
            </p>
          </div>
        ) : (
          <p className="mt-2 text-[12.5px] text-[#9AA9B8] dark:text-foreground-muted">
            No consultation recorded with you yet.
          </p>
        )}
      </DoctorCard>

      <DoctorCard className="p-3.5">
        <SectionHeader
          title="Recent Lab Results"
          action="View All"
          onAction={() => onOpenTab("records", "labs")}
        />
        <ul className="mt-2.5 space-y-2">
          {record.labs.length === 0 ? (
            <li className="text-[12.5px] text-[#9AA9B8] dark:text-foreground-muted">No lab results recorded.</li>
          ) : (
            record.labs.slice(0, 3).map((lab) => (
              <li key={lab.id} className="flex items-center gap-2">
                <FlaskConical size={12} aria-hidden className="shrink-0 text-[#9AA9B8] dark:text-foreground-muted" />
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-[#0F2D4A] dark:text-foreground">
                  {lab.name} · {lab.date ? formatPortalDate(lab.date) : "date not recorded"}
                </span>
                <span className={cn("shrink-0 rounded-full px-2 py-[2px] text-[10px] font-semibold", LAB_TONE[lab.status])}>
                  {lab.status}
                </span>
              </li>
            ))
          )}
        </ul>
      </DoctorCard>

      <DoctorCard className="p-3.5">
        <SectionHeader
          title="Medical Records"
          action="View All"
          onAction={() => onOpenTab("records", "documents")}
        />
        <p className="mt-2 text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
          {record.documents.length === 0
            ? "No report or document is stored on this record yet."
            : `${record.documents.length} report${record.documents.length === 1 ? "" : "s"} on file.`}{" "}
          Patient-uploaded documents, extracted text and provenance open in Medical Records.
        </p>
        <button
          type="button"
          onClick={() => onOpenTab("records", "documents")}
          className="mt-2 text-[12px] font-semibold text-[#0A9189] transition hover:text-[#087F78] dark:text-primary-dark"
        >
          Open medical records
        </button>
      </DoctorCard>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Medical history                                                     */
/* ------------------------------------------------------------------ */

function HistoryTab({
  record,
  section,
  onSection,
}: {
  record: PatientRecord;
  section: HistorySection;
  onSection: (section: HistorySection) => void;
}) {
  const { patient } = record;
  const show = (key: Exclude<HistorySection, "all">) => section === "all" || section === key;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Medical history sections">
        {(["all", "allergies", "conditions", "medications"] as HistorySection[]).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={section === key}
            onClick={() => onSection(key)}
            className={
              section === key
                ? "rounded-full bg-[#E7FBF8] px-3 py-1 text-[12px] font-semibold text-[#0A9189] dark:bg-primary/20 dark:text-primary-dark"
                : "rounded-full px-3 py-1 text-[12px] font-medium text-[#5B6B7C] transition hover:bg-[#F5FAFA] dark:text-foreground-secondary dark:hover:bg-surface-hover"
            }
          >
            {key === "all" ? "All" : key === "allergies" ? "Allergies" : key === "conditions" ? "Conditions" : "Medications"}
          </button>
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {show("allergies") ? (
          <DoctorCard className="p-3.5">
            <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Known Allergies</h2>
            {patient.allergies.length === 0 ? (
              <NotRecorded text="No allergy information has been recorded for this patient." />
            ) : (
              <ul className="mt-2.5 space-y-1.5">
                {patient.allergies.map((allergy) => (
                  <li
                    key={allergy}
                    className="flex items-center gap-2 rounded-xl bg-[#FFF1F3] px-2.5 py-2 text-[12.5px] font-medium text-[#C0353B] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1]"
                  >
                    <AlertTriangle size={12} aria-hidden />
                    {allergy}
                  </li>
                ))}
              </ul>
            )}
          </DoctorCard>
        ) : null}

        {show("conditions") ? (
          <DoctorCard className="p-3.5">
            <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Chronic Conditions</h2>
            {patient.conditions.length === 0 ? (
              <NotRecorded text="No chronic condition has been recorded for this patient." />
            ) : (
              <ul className="mt-2.5 space-y-1.5">
                {patient.conditions.map((condition) => (
                  <li
                    key={condition}
                    className="flex items-center gap-2 rounded-xl bg-[#FFF8EC] px-2.5 py-2 text-[12.5px] font-medium text-[#A9740A] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]"
                  >
                    <HeartPulse size={12} aria-hidden />
                    {condition}
                  </li>
                ))}
              </ul>
            )}
          </DoctorCard>
        ) : null}

        {show("medications") ? <MedicationsPanel record={record} /> : null}

        {show("conditions") || show("allergies") ? (
          <DoctorCard className="p-3.5 lg:col-span-2">
            <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
              Recorded History
            </h2>
            {record.notes.length === 0 ? (
              <NotRecorded text="No history entry has been recorded for this patient." />
            ) : (
              <ul className="mt-2 divide-y divide-[#F2F7F7] dark:divide-border">
                {record.notes.map((note) => (
                  <li key={note.id} className="py-2">
                    <p className="text-[12.5px] leading-relaxed text-[#33475B] dark:text-foreground">
                      {note.text || "Entry without a description."}
                    </p>
                    <p className="mt-1 text-[11.5px] text-[#9AA9B8] dark:text-foreground-muted">
                      {note.date ? formatPortalDate(note.date) : "Date not recorded"} · {note.author}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </DoctorCard>
        ) : null}
      </div>

      <p className="text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
        Medical history is read-only here. New conditions, medications and allergies enter the
        record only through doctor-approved consultation reports.
      </p>
    </div>
  );
}

function MedicationsPanel({ record }: { record: PatientRecord }) {
  const [selected, setSelected] = useState<PatientRecord["medications"][number] | null>(null);
  const current = record.medications.filter((item) => item.status === "Active");
  const previous = record.medications.filter((item) => item.status !== "Active");

  const list = (items: typeof record.medications, emptyText: string) =>
    items.length === 0 ? (
      <NotRecorded text={emptyText} />
    ) : (
      <ul className="mt-2 divide-y divide-[#F2F7F7] dark:divide-border">
        {items.map((medication) => (
          <li key={medication.id} className="flex flex-wrap items-center gap-2 py-2.5">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#E7FBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]">
              <Pill size={13} aria-hidden />
            </span>
            <button type="button" onClick={() => setSelected(medication)} className="min-w-0 flex-1 text-left">
              <span className="block text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
                {medication.name}
              </span>
              <span className="block text-[12px] text-[#8A9AAA] dark:text-foreground-muted">
                {[medication.dose, medication.frequency, medication.started ? `since ${formatPortalDate(medication.started)}` : null]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </button>
            <span className="shrink-0 rounded-full bg-[#E7FBF8] px-2 py-[2px] text-[10px] font-semibold text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]">
              {medication.status}
            </span>
          </li>
        ))}
      </ul>
    );

  return (
    <>
      <DoctorCard className="p-3.5 lg:col-span-2">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
          Current Medications
        </h2>
        {list(current, "No current medication has been recorded for this patient.")}
        <h2 className="mt-3 text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
          Previous Medications
        </h2>
        {list(previous, "No stopped or historical medication is recorded.")}
      </DoctorCard>

      <DoctorOverlay
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.name ?? "Medication"}
        description="Recorded treatment information"
        variant="dialog"
      >
        {selected ? (
          <div className="space-y-2 text-[12.5px] text-[#33475B] dark:text-foreground">
            {[
              ["Dosage", selected.dose || "Not recorded"],
              ["Frequency", selected.frequency || "Not recorded"],
              ["Start date", selected.started ? formatPortalDate(selected.started) : "Not recorded"],
              ["Status", selected.status],
            ].map(([label, value]) => (
              <p key={label} className="flex justify-between gap-3 border-b border-border pb-1.5">
                <span className="text-[#8A9AAA] dark:text-foreground-muted">{label}</span>
                <span className="font-medium text-[#0F2D4A] dark:text-foreground">{value}</span>
              </p>
            ))}
            <p className="border-t border-border pt-2 text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
              Read from the patient&apos;s structured medication record.
            </p>
          </div>
        ) : null}
      </DoctorOverlay>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Medical records                                                     */
/* ------------------------------------------------------------------ */

function RecordsTab({
  record,
  patientId,
  entries,
  section,
  onSection,
  onOpenReview,
}: {
  record: PatientRecord;
  patientId: string;
  entries: ConsultationEntry[];
  section: RecordsSection;
  onSection: (section: RecordsSection) => void;
  onOpenReview: (appointmentId: string, step: string) => void;
}) {
  const show = (key: Exclude<RecordsSection, "all">) => section === "all" || section === key;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Medical record sections">
        {(["all", "documents", "labs", "reports"] as RecordsSection[]).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={section === key}
            onClick={() => onSection(key)}
            className={
              section === key
                ? "rounded-full bg-[#E7FBF8] px-3 py-1 text-[12px] font-semibold text-[#0A9189] dark:bg-primary/20 dark:text-primary-dark"
                : "rounded-full px-3 py-1 text-[12px] font-medium text-[#5B6B7C] transition hover:bg-[#F5FAFA] dark:text-foreground-secondary dark:hover:bg-surface-hover"
            }
          >
            {key === "all" ? "All records" : key === "documents" ? "Documents" : key === "labs" ? "Lab results" : "Reports"}
          </button>
        ))}
      </div>

      {show("documents") ? (
        <>
          <DoctorCard className="p-3.5">
            <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
              Patient-uploaded documents
            </h2>
            <p className="mt-0.5 text-[11.5px] text-[#8A9AAA] dark:text-foreground-muted">
              Files this patient uploaded themselves. They are not approved clinical facts; extracted
              text is machine-read and unreviewed.
            </p>
            <UploadedPatientDocuments patientUserId={record.patient.id} />
          </DoctorCard>

          <DoctorCard className="p-3.5">
            <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
              Reports on file
            </h2>
            {record.documents.length === 0 ? (
              <NotRecorded text="No report is stored on the clinical record." />
            ) : (
              <ul className="mt-2.5 divide-y divide-[#F2F7F7] dark:divide-border">
                {record.documents.map((document) => {
                  const Icon = DOC_ICON[document.type] ?? FileText;
                  return (
                    <li key={document.id} className="flex items-center gap-2.5 py-2.5">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#F1F7F6] text-[#0A9189] dark:bg-surface-muted dark:text-[#F4F8F5]">
                        <Icon size={14} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-medium text-[#0F2D4A] dark:text-foreground">
                          {document.title}
                        </span>
                        <span className="block text-[12px] text-[#8A9AAA] dark:text-foreground-muted">
                          {document.date ? formatPortalDate(document.date) : "Date not recorded"}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </DoctorCard>
        </>
      ) : null}

      {show("labs") ? <LabsPanel record={record} entries={entries} /> : null}

      {show("reports") ? (
        <ReportsPanel entries={entries} patientId={patientId} onOpenReview={onOpenReview} />
      ) : null}
    </div>
  );
}

function LabsPanel({
  record,
  entries,
}: {
  record: PatientRecord;
  entries: ConsultationEntry[];
}) {
  const [filter, setFilter] = useState<"all" | "available" | "historical">("all");

  const requested = (record.testOrders ?? []).map((order) => ({
    id: order.id,
    name: order.name,
    detail: `${order.priority ?? "routine"} priority · ordered ${
      order.orderedAt ? formatPortalDate(order.orderedAt) : "date not recorded"
    }`,
    status: order.status.replace(/_/g, " "),
    source: "Recorded test order",
  }));

  const latestByName = new Map<string, string>();
  for (const lab of record.labs) {
    const current = latestByName.get(lab.name);
    if (!current || lab.date > current) latestByName.set(lab.name, lab.date);
  }
  const visibleLabs = record.labs.filter((lab) => {
    if (filter === "historical") return lab.date !== latestByName.get(lab.name);
    if (filter === "available") return lab.date === latestByName.get(lab.name);
    return true;
  });

  return (
    <>
      <DoctorCard className="p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Requested Tests</h2>
          <span className="text-[11.5px] text-[#9AA9B8] dark:text-foreground-muted">
            Test orders that do not have a result yet
          </span>
        </div>
        {requested.length === 0 ? (
          <NotRecorded text="No test order is recorded for this patient." />
        ) : (
          <ul className="mt-2 divide-y divide-[#F2F7F7] dark:divide-border">
            {requested.map((item) => (
              <li key={item.id} className="py-2">
                <p className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">{item.name}</p>
                <p className="mt-0.5 text-[12px] text-[#5B6B7C] dark:text-foreground-secondary">{item.detail}</p>
                <p className="mt-0.5 text-[11.5px] text-[#9AA9B8] dark:text-foreground-muted">
                  {item.status} · {item.source}
                </p>
              </li>
            ))}
          </ul>
        )}
      </DoctorCard>

      <DoctorCard className="p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Available Results</h2>
          <div className="flex flex-wrap gap-1">
            {(["all", "available", "historical"] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={
                  filter === key
                    ? "rounded-full bg-[#E7FBF8] px-2.5 py-1 text-[11.5px] font-semibold text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]"
                    : "rounded-full px-2.5 py-1 text-[11.5px] font-medium text-[#5B6B7C] hover:bg-[#F5FAFA] dark:text-foreground-secondary dark:hover:bg-surface-hover"
                }
              >
                {key === "all" ? "All" : key === "available" ? "Latest per test" : "Historical"}
              </button>
            ))}
          </div>
        </div>

        {visibleLabs.length === 0 ? (
          <NotRecorded text="No laboratory result has been recorded for this patient." />
        ) : (
          <div className="mt-2.5 overflow-x-auto pr-1.5">
            <table className="w-full min-w-[520px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#EDF3F3] text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#5B6B7C] dark:border-border dark:text-foreground-secondary">
                  <th className="px-3 py-2.5 font-semibold">Test</th>
                  <th className="px-3 py-2.5 font-semibold">Date</th>
                  <th className="px-3 py-2.5 font-semibold">Result</th>
                  <th className="px-3 py-2.5 font-semibold">Reference</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Flag</th>
                </tr>
              </thead>
              <tbody>
                {visibleLabs.map((lab) => (
                  <tr key={lab.id} className="border-b border-[#F5F9F9] text-[12.5px] text-[#33475B] dark:border-border dark:text-foreground">
                    <td className="px-3 py-2.5 font-medium text-[#0F2D4A] dark:text-foreground">{lab.name}</td>
                    <td className="px-3 py-2.5">{lab.date ? formatPortalDate(lab.date) : "—"}</td>
                    <td className="px-3 py-2.5">{lab.value ?? "—"}</td>
                    <td className="px-3 py-2.5 text-[#8A9AAA] dark:text-foreground-muted">{lab.reference ?? "—"}</td>
                    <td className="px-3 py-2.5 text-right">
                      <span className={cn("rounded-full px-2 py-[2px] text-[10px] font-semibold", LAB_TONE[lab.status])}>
                        {lab.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
          Values are shown as recorded. A flagged result is not a diagnosis, and a requested test is
          never shown as a completed result.
        </p>
      </DoctorCard>
    </>
  );
}

type ReportFilter = "all" | "report1" | "report2" | "report3";

function ReportsPanel({
  entries,
  patientId,
  onOpenReview,
}: {
  entries: ConsultationEntry[];
  patientId: string;
  onOpenReview: (appointmentId: string, step: string) => void;
}) {
  const [filter, setFilter] = useState<ReportFilter>("all");
  const [viewing, setViewing] = useState<ReturnType<typeof getPatientReports>[number] | null>(null);
  const reports = getPatientReports(entries, patientId).filter(
    (report) => filter === "all" || report.key === filter,
  );

  const needsReview = (status: string, key: string) =>
    status === "draft" || status === "rejected" || (key === "report1" && status === "approved");

  return (
    <>
      <DoctorCard className="p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
            Consultation Reports
          </h2>
          <div className="flex flex-wrap gap-1">
            {(["all", "report1", "report2", "report3"] as ReportFilter[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={
                  filter === key
                    ? "rounded-full bg-[#E7FBF8] px-2.5 py-1 text-[11.5px] font-semibold text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]"
                    : "rounded-full px-2.5 py-1 text-[11.5px] font-medium text-[#5B6B7C] hover:bg-[#F5FAFA] dark:text-foreground-secondary dark:hover:bg-surface-hover"
                }
              >
                {key === "all"
                  ? "All"
                  : key === "report1"
                    ? "Visit Summary"
                    : key === "report2"
                      ? "Structured Profile"
                      : "Medical Report"}
              </button>
            ))}
          </div>
        </div>

        {reports.length === 0 ? (
          <NotRecorded text="No report has been generated for this patient in a consultation loaded in this session." />
        ) : (
          <ul className="mt-2 divide-y divide-[#F2F7F7] dark:divide-border">
            {reports.map((report) => (
              <li key={report.id} className="flex flex-wrap items-center gap-2 py-2.5">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#F3EEFF] text-[#8B5CF6] dark:bg-[#8B5CF6]/20 dark:text-[#DDD6FE]">
                  <ClipboardList size={13} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    {report.title}
                  </span>
                  <span className="block text-[11.5px] text-[#8A9AAA] dark:text-foreground-muted">
                    {report.subtitle} · v{report.version}
                    {report.edited ? " · edited" : ""}
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-[#EFF4FF] px-2 py-[2px] text-[10px] font-semibold text-[#3B6EF6] dark:bg-[#3B6EF6]/20 dark:text-[#BFDBFE]">
                  {report.status}
                </span>
                <button
                  type="button"
                  onClick={() => setViewing(report)}
                  className="rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-[#0A9189] hover:bg-[#F5FAFA] dark:text-[#F4F8F5] dark:hover:bg-surface-hover"
                >
                  View Report
                </button>
                {needsReview(report.status, report.key) ? (
                  <button
                    type="button"
                    onClick={() => onOpenReview(report.appointmentId, reportReviewStep(report))}
                    className="rounded-full bg-[#0A9189] px-2.5 py-1 text-[11.5px] font-semibold text-white dark:bg-primary dark:text-primary-foreground"
                  >
                    Open Review
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
          Reports come from the consultation workspace. The structured profile becomes available to
          record updates only after doctor approval; the medical report is doctor-facing and is never
          published to the patient.
        </p>
      </DoctorCard>

      <DoctorOverlay
        open={Boolean(viewing)}
        onClose={() => setViewing(null)}
        title={viewing?.title ?? "Report"}
        description={viewing?.subtitle}
        variant="dialog"
      >
        <div className="max-h-[60vh] overflow-y-auto whitespace-pre-line text-[12.5px] leading-relaxed text-[#33475B] dark:text-foreground">
          {viewing?.body}
        </div>
      </DoctorOverlay>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Previous visits                                                     */
/* ------------------------------------------------------------------ */

function VisitsTab({
  consultations,
  stateFor,
  onOpen,
}: {
  consultations: ApiConsultationSummary[];
  stateFor: ReturnType<typeof useConsultationWorkflow>["stateFor"];
  onOpen: (appointmentId: string) => void;
}) {
  return (
    <DoctorCard className="p-3.5">
      <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Consultation History</h2>
      <p className="mt-0.5 text-[11.5px] text-[#8A9AAA] dark:text-foreground-muted">
        Consultations between you and this patient, newest first.
      </p>
      {consultations.length === 0 ? (
        <NotRecorded text="No consultation has been recorded between you and this patient yet." />
      ) : (
        <ul className="mt-2 divide-y divide-[#F2F7F7] dark:divide-border">
          {consultations.map((consultation) => {
            const state = stateFor(consultation.id);
            const stage = state ? describeStage(state) : null;
            return (
              <li key={consultation.id} className="flex flex-wrap items-center gap-2 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    {consultationReason(consultation)}
                  </span>
                  <span className="block text-[11.5px] text-[#8A9AAA] dark:text-foreground-muted">
                    {consultationStartedAt(consultation)
                      ? new Date(consultationStartedAt(consultation)!).toLocaleDateString()
                      : "Date not recorded"}
                    {" · "}
                    {consultation.status.replace(/_/g, " ")}
                    {stage ? ` · ${stage.label}` : ""}
                  </span>
                </span>
                {consultation.appointmentId ? (
                  <button
                    type="button"
                    onClick={() => onOpen(consultation.appointmentId!)}
                    className="rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-[#0A9189] hover:bg-[#F5FAFA] dark:text-[#F4F8F5] dark:hover:bg-surface-hover"
                  >
                    {consultation.status === "in_progress" ? "Resume Consultation" : "Open Consultation"}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
        Completed visits are shown read-only. Reports, record updates and follow-ups are available in
        the consultation workspace and under Medical Records.
      </p>
    </DoctorCard>
  );
}

/* ------------------------------------------------------------------ */
/* Follow-ups                                                          */
/* ------------------------------------------------------------------ */

function FollowUpsTab({
  entries,
  patientId,
  record,
  onOpenConsultation,
}: {
  entries: ConsultationEntry[];
  patientId: string;
  record: PatientRecord;
  onOpenConsultation: (appointmentId: string) => void;
}) {
  const followUps = getPatientFollowUps(entries, patientId);

  return (
    <div className="space-y-3">
      <DoctorCard className="p-3.5">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
          Follow-up History
        </h2>
        {followUps.length === 0 ? (
          <NotRecorded text="No follow-up recommendation has been recorded for this patient in the consultation workspace." />
        ) : (
          <ul className="mt-2 divide-y divide-[#F2F7F7] dark:divide-border">
            {followUps.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-2 py-2.5">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#FFF6E5] text-[#C77A0A] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]">
                  <Clock3 size={13} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    {item.reason}
                  </span>
                  <span className="block text-[11.5px] text-[#8A9AAA] dark:text-foreground-muted">
                    {item.intervalWeeks} weeks · {item.appointment ?? "No appointment selected"}
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-[#EFF4FF] px-2 py-[2px] text-[10px] font-semibold text-[#3B6EF6] dark:bg-[#3B6EF6]/20 dark:text-[#BFDBFE]">
                  {item.status}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenConsultation(item.appointmentId)}
                  className="rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-[#0A9189] hover:bg-[#F5FAFA] dark:text-[#F4F8F5] dark:hover:bg-surface-hover"
                >
                  Open Consultation
                </button>
              </li>
            ))}
          </ul>
        )}
      </DoctorCard>
      {record?.followUpDue ? (
        <DoctorCard className="p-3.5">
          <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Follow-up Due</h2>
          <p className="mt-2 text-[12.5px] text-[#5B6B7C] dark:text-foreground-secondary">
            {formatPortalDate(record.followUpDue)}
          </p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
            A recommended date is not a confirmed appointment.
          </p>
        </DoctorCard>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Patient-uploaded documents                                          */
/* ------------------------------------------------------------------ */

const UPLOAD_STATE: Record<string, { label: string; tone: string }> = {
  uploaded: { label: "Document received", tone: "bg-[#EFF4FF] text-[#3B6EF6] dark:bg-[#3B6EF6]/20 dark:text-[#BFDBFE]" },
  upload_failed: { label: "Upload failed", tone: "bg-[#FDECEF] text-[#C0353B] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1]" },
  ocr_pending: { label: "Reading document", tone: "bg-[#FFF6E5] text-[#8A5A06] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]" },
  ocr_running: { label: "Reading document", tone: "bg-[#FFF6E5] text-[#8A5A06] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]" },
  ocr_succeeded: { label: "Text extracted", tone: "bg-[#EAFBF7] text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]" },
  ocr_failed: { label: "Could not read document", tone: "bg-[#FDECEF] text-[#C0353B] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1]" },
  rag_pending: { label: "Preparing for Medical AI", tone: "bg-[#FFF6E5] text-[#8A5A06] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]" },
  rag_indexed: { label: "Ready for Medical AI", tone: "bg-[#E7FBF8] text-[#087F78] dark:bg-primary/20 dark:text-[#F4F8F5]" },
  rag_failed: { label: "Not available to Medical AI", tone: "bg-[#FDECEF] text-[#C0353B] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1]" },
  deleted: { label: "Removed", tone: "bg-[#F1F6F6] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary" },
};

function UploadedPatientDocuments({ patientUserId }: { patientUserId: string }) {
  const [documents, setDocuments] = useState<ApiPatientDocument[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Clinician-only machine-read text. Fetched on demand from the authorized
  // detail endpoint; the list endpoint never carries OCR content.
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ApiPatientDocument | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const detailRequest = useRef(0);
  const [retryMessage, setRetryMessage] = useState<string | null>(null);

  const retry = async (id: string) => {
    if (retryingId) return;
    setRetryingId(id);
    setRetryMessage(null);
    try {
      await doctorApi.retryPatientDocument(id);
      setRetryMessage("Processing was queued again for this document.");
      setReloadToken((value) => value + 1);
    } catch {
      setRetryMessage("Processing could not be queued again. Try again later.");
    } finally {
      setRetryingId(null);
    }
  };

  const toggleText = async (id: string) => {
    const request = ++detailRequest.current;
    if (openId === id) {
      setOpenId(null);
      setDetail(null);
      setDetailError(null);
      return;
    }
    setOpenId(id);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const result = await doctorApi.getPatientDocument(id);
      if (request === detailRequest.current) setDetail(result.document);
    } catch {
      if (request === detailRequest.current) setDetailError("The machine-read text could not be loaded, or you are not authorized to view it.");
    } finally {
      if (request === detailRequest.current) setDetailLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await doctorApi.listPatientDocuments(patientUserId, { limit: 50 });
        if (!cancelled) { setDocuments(result.documents); setError(null); }
      } catch {
        if (!cancelled) {
          setDocuments([]);
          setError("Uploaded documents could not be loaded, or you are not authorized to view them.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [patientUserId, reloadToken]);

  useEffect(() => { detailRequest.current++; setOpenId(null); setDetail(null); setReviewId(null); }, [patientUserId]);
  const pendingDocuments = Boolean(documents?.some(item => item.review?.requiresReindex || ["uploaded", "ocr_pending", "ocr_running", "rag_pending"].includes(item.status)));
  useVisibleInterval(() => setReloadToken(value => value + 1), 5000, pendingDocuments);
  useEffect(() => {
    const refresh = () => { if (window.document.visibilityState === "visible") setReloadToken(value => value + 1); };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  if (error) {
    return <p className="mt-2 text-[11.5px] text-[#9B2C3A] dark:text-[#FFC9D1]">{error}</p>;
  }
  if (documents === null) {
    return <p className="mt-2 text-[11.5px] text-[#8A9AAA] dark:text-foreground-muted">Loading…</p>;
  }
  if (documents.length === 0) {
    return <NotRecorded text="This patient has not uploaded any documents." />;
  }

  return (
    <>
    <div className="mt-2 flex justify-end"><button type="button" className="rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-surface-hover" onClick={() => setReloadToken(value => value + 1)}>Refresh document status</button></div>
    {retryMessage ? (
      <p role="status" className="mt-2 rounded-lg bg-[#F2FBF9] px-2.5 py-2 text-[11.5px] text-[#0F5F5A] dark:bg-primary/10 dark:text-foreground-secondary">
        {retryMessage}
      </p>
    ) : null}
    <ul className="mt-2 divide-y divide-[#F2F7F7] dark:divide-border">
      {documents.map((document) => {
        const state = document.review?.requiresReindex ? { label: "Correction awaiting indexing", tone: UPLOAD_STATE.rag_pending.tone } : UPLOAD_STATE[document.status] ?? {
          label: document.status,
          tone: "bg-[#F1F6F6] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary",
        };
        return (
          <li key={document.id} className="py-2.5">
            <div className="flex flex-wrap items-start gap-2">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-[12px] font-medium text-[#0F2D4A] dark:text-foreground">
                    {document.title || document.typeLabel}
                  </span>
                  <span className={cn("rounded-full px-2 py-[1px] text-[10px] font-semibold", state.tone)}>
                    {state.label}
                  </span>
                </span>
                <span className="mt-0.5 block text-[11.5px] text-[#8A9AAA] dark:text-foreground-muted">
                  {document.typeLabel} · {document.date ? formatPortalDate(document.date) : "date not recorded"}
                  {document.version ? ` · v${document.version.number}` : ""} · uploaded by patient
                </span>
                <span className="mt-1 block text-xs text-foreground-secondary">OCR: {document.ocr.hasText ? "Text extracted" : document.status === "ocr_failed" ? "Reading failed" : "Awaiting text"} · Review: {document.review?.status || "unreviewed"} · Medical AI: {document.review?.requiresReindex ? "Correction awaiting indexing" : document.rag.status.replaceAll("_", " ")}</span>
                <span className="block text-xs text-foreground-secondary">Engine: {document.ocr.engine || "Not reported"} · Updated {new Date(document.updatedAt).toLocaleString()}</span>
                {document.ocr.typeMismatch && document.ocr.detectedTypeLabel ? (
                  <span className="mt-1 inline-flex rounded-full bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-semibold text-[#92400E] dark:bg-[#51452C] dark:text-[#FCD34D]">
                    Patient selected “{document.typeLabel}”, machine read it as {document.ocr.detectedTypeLabel}
                  </span>
                ) : null}
                {document.ocr.dateMismatch && document.ocr.extractedDate ? (
                  <span className="mt-1 ml-1 inline-flex rounded-full bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-semibold text-[#92400E] dark:bg-[#51452C] dark:text-[#FCD34D]">
                    Document date differs from the date read on the page ({document.ocr.extractedDate})
                  </span>
                ) : null}
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                {document.ocr.hasText && <button type="button" onClick={() => setReviewId(document.id)} className="inline-flex h-7 items-center gap-1 rounded-full border border-border px-2.5 text-xs font-semibold text-foreground hover:bg-surface-hover">Review / Correct</button>}
                {document.ocr.hasText ? (
                  <button
                    type="button"
                    onClick={() => void toggleText(document.id)}
                    aria-expanded={openId === document.id}
                    className="inline-flex h-7 items-center gap-1 rounded-full border border-[#E1EBEA] px-2.5 text-[11px] font-semibold text-[#0F2D4A] transition hover:bg-[#F1FBF9] dark:border-border dark:text-foreground-secondary dark:hover:bg-surface-hover"
                  >
                    <FileText size={11} aria-hidden />
                    {openId === document.id ? "Hide text" : "Read text"}
                  </button>
                ) : null}
                {document.canRetry || document.review?.requiresReindex && document.rag.errorCode === "rag_index_unconfirmed" ? (
                  <button
                    type="button"
                    onClick={() => void retry(document.id)}
                    disabled={retryingId === document.id}
                    className="inline-flex h-7 items-center gap-1 rounded-full border border-[#E1EBEA] px-2.5 text-[11px] font-semibold text-[#0F2D4A] transition hover:bg-[#F1FBF9] disabled:opacity-60 dark:border-border dark:text-foreground-secondary dark:hover:bg-surface-hover"
                  >
                    {retryingId === document.id ? "Queuing…" : "Retry processing"}
                  </button>
                ) : null}
                {document.version && document.status !== "deleted" ? (
                  <a
                    href={`/api/doctor/documents/${document.id}/file`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-[#E1EBEA] px-2.5 text-[11px] font-semibold text-[#0F2D4A] transition hover:bg-[#F1FBF9] dark:border-border dark:text-foreground-secondary dark:hover:bg-surface-hover"
                  >
                    <ExternalLink size={11} aria-hidden /> Open original
                  </a>
                ) : null}
              </span>
            </div>

            {openId === document.id ? (
              <div className="mt-2 rounded-xl border border-[#E1EBEA] bg-[#FAFCFC] p-2.5 dark:border-border dark:bg-surface-muted">
                <p className="flex items-start gap-1.5 text-[10.5px] font-semibold text-[#92400E] dark:text-[#FCD34D]">
                  <AlertTriangle size={11} className="mt-[1px] shrink-0" aria-hidden />
                  Machine-read text — not a verified clinical result. Confirm against the original file.
                </p>
                {detailLoading ? (
                  <p className="mt-2 text-[11.5px] text-[#8A9AAA] dark:text-foreground-muted">Loading extracted text…</p>
                ) : detailError ? (
                  <p className="mt-2 text-[11.5px] text-[#9B2C3A] dark:text-[#FFC9D1]">{detailError}</p>
                ) : detail?.id === document.id ? (
                  <>
                    <dl className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                      <span>Engine: {detail.ocr.engine || "not recorded"}</span>
                      <span>Pages: {detail.ocr.pages ?? "not recorded"}</span>
                      <span>Read as: {detail.ocr.detectedTypeLabel || "not detected"}</span>
                      <span>Date on page: {detail.ocr.extractedDate || "not detected"}</span>
                      <span>Version: {detail.version ? `v${detail.version.number}` : "not recorded"}</span>
                    </dl>
                    {detail.ocrText ? (
                      <div className="mt-2 max-h-[240px] overflow-auto rounded-lg bg-white p-2 text-[11px] leading-relaxed text-[#33475B] dark:bg-surface dark:text-foreground">{detail.ocrText.split("\n").map((line,index)=><div key={index} dir="auto"><OcrLine text={line} /></div>)}</div>
                    ) : (
                      <p className="mt-2 text-[11.5px] text-[#8A9AAA] dark:text-foreground-muted">
                        No extracted text is stored for this document.
                      </p>
                    )}
                    {detail.ocrLines && detail.ocrLines.length > 0 ? (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-[10.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                          Ordered lines ({detail.ocrLines.length})
                        </summary>
                        <ol className="mt-1 max-h-[200px] list-decimal overflow-auto pl-5 text-[10.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
                          {detail.ocrLines.slice(0, 200).map((line, index) => (
                            <li dir="auto" key={`${index}-${line.slice(0, 12)}`}><OcrLine text={line} /></li>
                          ))}
                        </ol>
                      </details>
                    ) : null}
                  </>
                ) : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
    {reviewId && <DocumentReviewDialog key={reviewId} documentId={reviewId} onClose={() => setReviewId(null)} onSaved={() => setReloadToken(value => value + 1)} />}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Small pieces                                                        */
/* ------------------------------------------------------------------ */

function Badge({
  children,
  tone,
  icon: Icon,
}: {
  children: React.ReactNode;
  tone: string;
  icon: LucideIcon;
}) {
  return (
    <li className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold", tone)}>
      <Icon size={11} aria-hidden />
      {children}
    </li>
  );
}

function InfoRow({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  tone?: string;
}) {
  return (
    <li className="flex items-start gap-2">
      <Icon size={12} aria-hidden className="mt-[2px] shrink-0 text-[#9AA9B8] dark:text-foreground-muted" />
      <span className="w-[110px] shrink-0 text-[12px] text-[#7A8CA0] dark:text-foreground-muted">{label}</span>
      <span className={cn("min-w-0 flex-1 text-[12.5px] font-medium text-[#0F2D4A] dark:text-foreground", tone)}>
        {value}
      </span>
    </li>
  );
}

function SectionHeader({
  title,
  action,
  onAction,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">{title}</h2>
      {action && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="text-[12px] font-semibold text-[#0A9189] transition hover:text-[#087F78] dark:text-[#F4F8F5] dark:hover:text-primary-light"
        >
          {action}
        </button>
      ) : null}
    </div>
  );
}

function NotRecorded({ text }: { text: string }) {
  return (
    <div className="mt-2.5 flex items-start gap-2 rounded-xl bg-[#F7FCFB] px-3 py-2.5 dark:bg-surface-muted">
      <Droplets size={12} aria-hidden className="mt-[1px] shrink-0 text-[#9AA9B8] dark:text-foreground-muted" />
      <p className="text-[12px] leading-relaxed text-[#8A9AAA] dark:text-foreground-muted">{text}</p>
    </div>
  );
}

function MenuItem({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] text-[#33475B] transition hover:bg-[#F5FAFA] dark:text-foreground dark:hover:bg-surface-hover"
    >
      <Icon size={12} aria-hidden className="text-[#0A9189] dark:text-[#F4F8F5]" />
      {label}
    </button>
  );
}
