"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Brain,
  CalendarDays,
  ClipboardList,
  Clock3,
  ChevronRight,
  Download,
  Droplets,
  FileText,
  FlaskConical,
  Heart,
  HeartPulse,
  MapPin,
  MoreVertical,
  Phone,
  Pill,
  Stethoscope,
  UserRound,
  Users,
  type LucideIcon, ExternalLink } from "lucide-react";
import { Avatar } from "@/components/patient/ui";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import { useDoctorWorkspace } from "@/components/doctor/DoctorWorkspace";
import { useConsultationWorkflow } from "@/components/doctor/consultation/ConsultationWorkflowProvider";
import { DoctorCard } from "@/components/doctor/overview/OverviewSections";
import { RevealOnScroll } from "@/components/motion/RevealOnScroll";
import { formatPortalDate } from "@/lib/mock/doctorPortal";
import { resumeStep } from "@/lib/consultation/server";
import { PATIENT_TABS, patientTabUrl, resolveTab } from "@/lib/doctor/navigation";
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
import { cn } from "@/lib/cn";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "history", label: "Medical History" },
  { key: "visits", label: "Visits" },
  { key: "medications", label: "Medications & Prescriptions" },
  { key: "labs", label: "Lab Results" },
  { key: "reports", label: "Medical Reports" },
  { key: "follow-ups", label: "Follow-ups" },
  { key: "documents", label: "Documents" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

const LAB_TONE: Record<PatientLab["status"], string> = {
  Normal: "bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-[#F4F8F5]",
  High: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D]",
  Low: "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#3B6EF6] dark:text-[#BFDBFE]",
};

const DOC_ICON: Record<PatientDocument["type"], LucideIcon> = {
  "Lab report": FlaskConical,
  Imaging: HeartPulse,
  Referral: ChevronRight,
  Consent: FileText,
  "Visit summary": FileText,
};

export function FullPatientProfile({
  patientId,
  initialTab = "overview",
}: {
  patientId: string;
  initialTab?: TabKey;
}) {
  const router = useRouter();
  const { startConsultation } = useDoctorWorkspace();
  const [record, setRecord] = useState<PatientRecord | null>(null);
  const [recordState, setRecordState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    setRecordState("loading");
    doctorApi
      .getPatientRecord(patientId)
      .then((payload) => {
        if (cancelled) return;
        setRecord(chartToRecord(payload));
        setRecordState("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setRecord(null);
        setRecordState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [patientId]);

  const { entries } = useConsultationWorkflow();
  const consultationEntries = entries();
  const [tab, setTabState] = useState<TabKey>(() =>
    resolveTab(initialTab, PATIENT_TABS, "overview"),
  );

  const setTab = (next: TabKey) => {
    setTabState(next);
    window.history.replaceState(null, "", patientTabUrl(patientId, next));
  };
  const [consultOpen, setConsultOpen] = useState(false);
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
          Back to Patients
        </button>
        <DoctorCard className="p-8 text-center">
          <p className="text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">Patient not found</p>
          <p className="mt-1 text-[12.5px] text-[#7A8CA0] dark:text-foreground-muted">
            This record is not part of your accessible patient list.
          </p>
        </DoctorCard>
      </div>
    );
  }

  const { patient } = record;

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => router.push("/doctor/patients")}
        className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary transition hover:text-[#0A9189] dark:hover:text-primary-light"
      >
        <ArrowLeft size={13} aria-hidden />
        Back to Patients
      </button>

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
                MRN: {patient.mrn} · {patient.age} years · {patient.gender}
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
              <button
                type="button"
                onClick={() => setConsultOpen(true)}
                className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-full bg-[#0A9189] dark:bg-primary px-4 text-[12px] font-semibold text-white dark:text-primary-foreground shadow-[0_12px_24px_-16px_rgba(10,145,137,0.9)] transition hover:bg-[#087F78] dark:hover:bg-primary-hover sm:flex-none"
              >
                <Stethoscope size={13} aria-hidden />
                Start Consultation
              </button>
              <button
                type="button"
                onClick={() => router.push(`/doctor/medical-ai?patient=${patientId}`)}
                className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-full border border-[#0A9189]/30 bg-[#E7FBF8] px-3.5 text-[12px] font-semibold text-[#0A9189] transition hover:bg-[#DDF7F2] dark:border-primary/40 dark:bg-primary/15 dark:text-primary-dark dark:hover:bg-primary/25 sm:flex-none"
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
                  className="grid h-9 w-9 place-items-center rounded-full border border-[#E6EFEE] dark:border-border text-[#5B6B7C] dark:text-foreground-secondary transition hover:bg-[#F8FCFB] dark:hover:bg-surface-hover dark:bg-surface-muted hover:text-[#0F2D4A] dark:hover:text-foreground dark:text-foreground"
                >
                  <MoreVertical size={15} />
                </button>
                {menuOpen ? (
                  <div
                    role="menu"
                    className="absolute right-0 top-[calc(100%+6px)] z-30 w-[180px] overflow-hidden rounded-xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-1 shadow-[0_20px_44px_-24px_rgba(15,45,74,0.45)]"
                  >
                    <MenuItem
                      onClick={() => {
                        setMenuOpen(false);
                        setTab("labs");
                      }}
                      icon={FlaskConical}
                      label="Review lab results"
                    />
                    <MenuItem
                      onClick={() => {
                        setMenuOpen(false);
                        setTab("documents");
                      }}
                      icon={FileText}
                      label="Open documents"
                    />
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {/* Tabs */}
          <div
            role="tablist"
            aria-label="Patient record sections"
            className="mt-3 flex gap-1 overflow-x-auto rounded-full bg-[#F5FAFA] dark:bg-surface-muted p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
                    ? "bg-[#0A9189] dark:bg-primary text-white dark:text-primary-foreground shadow-[0_8px_18px_-12px_rgba(10,145,137,0.9)]"
                    : "text-[#5B6B7C] dark:text-foreground-secondary hover:bg-white dark:hover:bg-surface-hover dark:bg-surface hover:text-[#0F2D4A] dark:hover:text-foreground dark:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </DoctorCard>
      </RevealOnScroll>

      <div key={tab} className="page-enter">
        {tab === "overview" ? <OverviewTab record={record} onOpenTab={setTab} /> : null}
        {tab === "history" ? <HistoryTab record={record} /> : null}
        {tab === "visits" ? <VisitsTab record={record} entries={consultationEntries} /> : null}
        {tab === "labs" ? <LabsTab record={record} entries={consultationEntries} /> : null}
        {tab === "medications" ? <MedicationsTab record={record} /> : null}
        {tab === "reports" ? (
          <ReportsTab
            entries={consultationEntries}
            patientId={patientId}
            onOpenReview={(appointmentId, step) =>
              router.push(`/doctor/consultation/${appointmentId}?step=${step}`)
            }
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
        {tab === "documents" ? <DocumentsTab record={record} /> : null}
      </div>

      <p className="text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
        Demo record: clinical data comes from typed fixtures shared with the Overview and My Schedule
        modules. Nothing here is read from or written to PostgreSQL.
      </p>

      <StartConsultationDialog
        record={consultOpen ? record : null}
        onClose={() => setConsultOpen(false)}
        onOpenSchedule={() => {
          setConsultOpen(false);
          router.push("/doctor/appointments");
        }}
        onConfirm={(appointmentId) => {
          setConsultOpen(false);
          if (appointmentId) {
            startConsultation(appointmentId);
            router.push(`/doctor/consultation/${appointmentId}`);
          }
        }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tabs                                                                */
/* ------------------------------------------------------------------ */

function OverviewTab({
  record,
  onOpenTab,
}: {
  record: PatientRecord;
  onOpenTab: (tab: TabKey) => void;
}) {
  const { patient } = record;

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <DoctorCard className="p-3.5">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Patient Information</h2>
        <ul className="mt-2.5 space-y-2">
          <InfoRow icon={CalendarDays} label="Date of Birth" value={`${formatPortalDate(record.dateOfBirth)} (${patient.age} years)`} />
          <InfoRow icon={Users} label="Gender" value={patient.gender} />
          <InfoRow icon={Phone} label="Phone" value={patient.phone} />
          <InfoRow icon={MapPin} label="Address" value={record.address} />
          <InfoRow icon={UserRound} label="Email" value={patient.email} />
        </ul>
      </DoctorCard>

      <DoctorCard className="p-3.5">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Clinical Summary</h2>
        <ul className="mt-2.5 space-y-2">
          <InfoRow icon={HeartPulse} label="Primary Condition" value={record.primaryCondition ?? "Not recorded"} />
          <InfoRow
            icon={Heart}
            label="Other Conditions"
            value={patient.conditions.slice(1).join(", ") || "—"}
          />
          <InfoRow
            icon={AlertTriangle}
            label="Allergies"
            value={patient.allergies.join(", ") || "None recorded"}
            tone={patient.allergies.length > 0 ? "text-[#C0353B] dark:text-[#FFC9D1]" : undefined}
          />
          <InfoRow
            icon={Pill}
            label="Current Medications"
            value={patient.medications.join(", ") || "None recorded"}
          />
        </ul>
      </DoctorCard>

      <DoctorCard className="p-3.5">
        <SectionHeader title="Recent Visits" action="View All" onAction={() => onOpenTab("visits")} />
        <ul className="mt-2.5 space-y-2.5">
          {record.visits.length === 0 ? (
            <li className="text-[12.5px] text-[#9AA9B8] dark:text-foreground-muted">No visits recorded.</li>
          ) : (
            record.visits.slice(0, 2).map((visit) => (
              <li key={visit.id} className="flex items-start gap-2">
                <CalendarDays size={12} aria-hidden className="mt-[3px] shrink-0 text-[#9AA9B8] dark:text-foreground-muted" />
                <div className="min-w-0">
                  <p className="text-[12.5px] font-medium text-[#0F2D4A] dark:text-foreground">
                    {formatPortalDate(visit.date)} · {visit.title}
                  </p>
                  {visit.note ? (
                    <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-[#7A8CA0] dark:text-foreground-muted">
                      {visit.note}
                    </p>
                  ) : null}
                </div>
              </li>
            ))
          )}
        </ul>
      </DoctorCard>

      <DoctorCard className="p-3.5">
        <SectionHeader
          title="Recent Lab Results"
          action="View All"
          onAction={() => onOpenTab("labs")}
        />
        <ul className="mt-2.5 space-y-2">
          {record.labs.length === 0 ? (
            <li className="text-[12.5px] text-[#9AA9B8] dark:text-foreground-muted">No lab results recorded.</li>
          ) : (
            record.labs.slice(0, 3).map((lab) => (
              <li key={lab.id} className="flex items-center gap-2">
                <FlaskConical size={12} aria-hidden className="shrink-0 text-[#9AA9B8] dark:text-foreground-muted" />
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-[#0F2D4A] dark:text-foreground">
                  {lab.name} · {formatPortalDate(lab.date)}
                </span>
                <span className={cn("shrink-0 rounded-full px-2 py-[2px] text-[10px] font-semibold", LAB_TONE[lab.status])}>
                  {lab.status}
                </span>
              </li>
            ))
          )}
        </ul>
      </DoctorCard>
    </div>
  );
}

function HistoryTab({ record }: { record: PatientRecord }) {
  const { patient } = record;

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <DoctorCard className="p-3.5">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Known Allergies</h2>
        {patient.allergies.length === 0 ? (
          <NotRecorded text="No allergy information has been recorded for this patient." />
        ) : (
          <ul className="mt-2.5 space-y-1.5">
            {patient.allergies.map((allergy) => (
              <li
                key={allergy}
                className="flex items-center gap-2 rounded-xl bg-[#FFF1F3] dark:bg-[#E5484D]/20 px-2.5 py-2 text-[12.5px] font-medium text-[#C0353B] dark:text-[#FFC9D1]"
              >
                <AlertTriangle size={12} aria-hidden />
                {allergy}
              </li>
            ))}
          </ul>
        )}
      </DoctorCard>

      <DoctorCard className="p-3.5">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Chronic Conditions</h2>
        {patient.conditions.length === 0 ? (
          <NotRecorded text="No chronic condition has been recorded for this patient." />
        ) : (
          <ul className="mt-2.5 space-y-1.5">
            {patient.conditions.map((condition) => (
              <li
                key={condition}
                className="flex items-center gap-2 rounded-xl bg-[#FFF8EC] dark:bg-[#D98A0B]/20 px-2.5 py-2 text-[12.5px] font-medium text-[#A9740A] dark:text-[#FCD34D]"
              >
                <HeartPulse size={12} aria-hidden />
                {condition}
              </li>
            ))}
          </ul>
        )}
      </DoctorCard>

      <DoctorCard className="p-3.5 lg:col-span-2">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Past Diagnoses</h2>
        {record.visits.length === 0 ? (
          <NotRecorded text="No past diagnoses recorded in this portal." />
        ) : (
          <ul className="mt-2 divide-y divide-[#F2F7F7] dark:divide-border">
            {record.visits.map((visit) => (
              <li key={visit.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="w-[92px] shrink-0 text-[12px] text-[#7A8CA0] dark:text-foreground-muted">
                  {formatPortalDate(visit.date)}
                </span>
                <span className="min-w-0 flex-1 text-[12.5px] font-medium text-[#0F2D4A] dark:text-foreground">
                  {visit.title}
                </span>
                <span className="shrink-0 text-[12px] text-[#9AA9B8] dark:text-foreground-muted">{visit.doctor}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
          Medical history is read-only in this phase. Recording new history belongs to the
          Consultation Workspace.
        </p>
      </DoctorCard>

      <DoctorCard className="p-3.5 lg:col-span-2">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
          Clinical Observations
        </h2>
        {record.notes.length === 0 ? (
          <NotRecorded text="No clinician observation has been recorded for this patient." />
        ) : (
          <ul className="mt-2 divide-y divide-[#F2F7F7] dark:divide-border">
            {record.notes.map((note) => (
              <li key={note.id} className="py-2">
                <p className="text-[12.5px] leading-relaxed text-[#33475B] dark:text-foreground">
                  {note.text}
                </p>
                <p className="mt-1 text-[11.5px] text-[#9AA9B8] dark:text-foreground-muted">
                  {formatPortalDate(note.date)} · {note.author} · demo patient record
                </p>
              </li>
            ))}
          </ul>
        )}
      </DoctorCard>
    </div>
  );
}

function VisitsTab({
  record,
  entries,
}: {
  record: PatientRecord;
  entries: ConsultationEntry[];
}) {
  const router = useRouter();
  const consultation = entries.find((entry) => entry.patientId === record.patient.id);

  return (
    <DoctorCard className="p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Visit History</h2>
        {consultation ? (
          <button
            type="button"
            onClick={() =>
              router.push(
                `/doctor/consultation/${consultation.appointmentId}?step=${
                  consultation.state.completed ? "completed" : resumeStep(consultation.state)
                }`,
              )
            }
            className="rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-[#0A9189] dark:text-[#F4F8F5] hover:bg-[#F5FAFA] dark:hover:bg-surface-hover"
          >
            Open Consultation
          </button>
        ) : null}
      </div>
      {record.visits.length === 0 ? (
        <NotRecorded text="No visits recorded for this patient." />
      ) : (
        <ul className="mt-2 divide-y divide-[#F2F7F7] dark:divide-border">
          {record.visits.map((visit) => (
            <li key={visit.id} className="py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12px] text-[#7A8CA0] dark:text-foreground-muted">
                  {formatPortalDate(visit.date)}
                </span>
                <span className="min-w-0 flex-1 text-[12.5px] font-medium text-[#0F2D4A] dark:text-foreground">
                  {visit.title}
                </span>
                <span className="shrink-0 rounded-full bg-[#E7FBF8] dark:bg-primary/20 dark:bg-primary/20 px-2 py-[2px] text-[10px] font-semibold text-[#0A9189] dark:text-[#F4F8F5]">
                  {visit.status}
                </span>
              </div>
              <p className="mt-1 text-[11.5px] text-[#8A9AAA] dark:text-foreground-muted">
                {visit.doctor} · {visit.location}
                {visit.note ? ` · ${visit.note}` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
        Completed visits are shown read-only. Related reports, medications and follow-ups are
        available in their dedicated tabs.
      </p>
    </DoctorCard>
  );
}

type LabFilter = "all" | "requested" | "available" | "historical";

function LabsTab({
  record,
  entries,
}: {
  record: PatientRecord;
  entries: ConsultationEntry[];
}) {
  const [filter, setFilter] = useState<LabFilter>("all");

  const consulted = entries.filter((entry) => entry.patientId === record.patient.id);
  const requested = consulted.flatMap((entry) =>
    entry.state.recordUpdates.proposals
      .filter((proposal) => proposal.category === "test")
      .map((proposal) => ({
        id: `${entry.appointmentId}-${proposal.id}`,
        name: proposal.title,
        detail: proposal.detail,
        status: proposal.applied ? "Requested" : "Proposed",
        source: proposal.source,
      })),
  );

  const latestByName = new Map<string, string>();
  for (const lab of record.labs) {
    const current = latestByName.get(lab.name);
    if (!current || lab.date > current) latestByName.set(lab.name, lab.date);
  }
  const visibleLabs = record.labs.filter((lab) => {
    if (filter === "requested") return false;
    if (filter === "historical") return lab.date !== latestByName.get(lab.name);
    if (filter === "available") return lab.date === latestByName.get(lab.name);
    return true;
  });

  return (
    <div className="space-y-3">
      <DoctorCard className="p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
            Requested Tests
          </h2>
          <span className="text-[11.5px] text-[#9AA9B8] dark:text-foreground-muted">
            From doctor-reviewed consultation proposals
          </span>
        </div>
        {requested.length === 0 ? (
          <NotRecorded text="No test has been requested in a recorded consultation." />
        ) : (
          <ul className="mt-2 divide-y divide-[#F2F7F7] dark:divide-border">
            {requested.map((item) => (
              <li key={item.id} className="py-2">
                <p className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                  {item.name}
                </p>
                <p className="mt-0.5 text-[12px] text-[#5B6B7C] dark:text-foreground-secondary">
                  {item.detail}
                </p>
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
          <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
            Available Results
          </h2>
          <div className="flex flex-wrap gap-1">
            {(["all", "requested", "available", "historical"] as LabFilter[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={
                  filter === key
                    ? "rounded-full bg-[#E7FBF8] dark:bg-primary/20 dark:bg-primary/15 px-2.5 py-1 text-[11.5px] font-semibold text-[#0A9189] dark:text-[#F4F8F5]"
                    : "rounded-full px-2.5 py-1 text-[11.5px] font-medium text-[#5B6B7C] dark:text-foreground-secondary hover:bg-[#F5FAFA] dark:hover:bg-surface-hover"
                }
              >
                {key === "all" ? "All" : key === "requested" ? "Requested Tests" : key === "available" ? "Available Results" : "Historical Results"}
              </button>
            ))}
          </div>
        </div>

        {filter === "requested" ? (
          <p className="mt-3 text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
            Requested tests are listed above. A test order does not produce a result until one is
            recorded.
          </p>
        ) : visibleLabs.length === 0 ? (
          <NotRecorded text="No laboratory results have been recorded for this patient." />
        ) : (
          <div className="mt-2.5 overflow-x-auto pr-1.5">
            <table className="w-full min-w-[520px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#EDF3F3] dark:border-border text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#5B6B7C] dark:text-foreground-secondary">
                  <th className="px-3 py-2.5 font-semibold">Test</th>
                  <th className="px-3 py-2.5 font-semibold">Date</th>
                  <th className="px-3 py-2.5 font-semibold">Result</th>
                  <th className="px-3 py-2.5 font-semibold">Reference</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {visibleLabs.map((lab) => (
                  <tr key={lab.id} className="border-b border-[#F5F9F9] dark:border-border text-[12.5px] text-[#33475B] dark:text-foreground">
                    <td className="px-3 py-2.5 font-medium text-[#0F2D4A] dark:text-foreground">{lab.name}</td>
                    <td className="px-3 py-2.5">{formatPortalDate(lab.date)}</td>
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
          Values are shown as recorded. Flagged results are not a diagnosis. A requested test is
          never shown as a completed result.
        </p>
      </DoctorCard>
    </div>
  );
}

function MedicationsTab({ record }: { record: PatientRecord }) {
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
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-[#F4F8F5]">
              <Pill size={13} aria-hidden />
            </span>
            <button
              type="button"
              onClick={() => setSelected(medication)}
              className="min-w-0 flex-1 text-left"
            >
              <span className="block text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
                {medication.name}
              </span>
              <span className="block text-[12px] text-[#8A9AAA] dark:text-foreground-muted">
                {medication.dose} · {medication.frequency} · since{" "}
                {formatPortalDate(medication.started)}
              </span>
            </button>
            <span className="shrink-0 rounded-full bg-[#E7FBF8] dark:bg-primary/20 dark:bg-primary/20 px-2 py-[2px] text-[10px] font-semibold text-[#0A9189] dark:text-[#F4F8F5]">
              {medication.status}
            </span>
          </li>
        ))}
      </ul>
    );

  return (
    <>
      <div className="space-y-3">
        <DoctorCard className="p-3.5">
          <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
            Current Medications
          </h2>
          {list(current, "No current medication has been recorded for this patient.")}
        </DoctorCard>
        <DoctorCard className="p-3.5">
          <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
            Previous Medications
          </h2>
          {list(previous, "No completed, discontinued or historical medication is recorded.")}
          <p className="mt-3 text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
            Read-only history. Medication and prescription documentation belongs to the
            Consultation Workspace clinical approval flow.
          </p>
        </DoctorCard>
      </div>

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
              ["Dosage", selected.dose],
              ["Frequency", selected.frequency],
              ["Start date", formatPortalDate(selected.started)],
              ["Status", selected.status],
            ].map(([label, value]) => (
              <p key={label} className="flex justify-between gap-3 border-b border-border pb-1.5">
                <span className="text-[#8A9AAA] dark:text-foreground-muted">{label}</span>
                <span className="font-medium text-[#0F2D4A] dark:text-foreground">{value}</span>
              </p>
            ))}
            <p className="border-t border-border pt-2 text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
              Source: patient record demo fixture. No prescriber or related consultation was
              recorded in this data source.
            </p>
          </div>
        ) : null}
      </DoctorOverlay>
    </>
  );
}

type ReportFilter = "all" | "report1" | "report2" | "report3";

function ReportsTab({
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
            Medical Reports
          </h2>
          <div className="flex flex-wrap gap-1">
            {(["all", "report1", "report2", "report3"] as ReportFilter[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={
                  filter === key
                    ? "rounded-full bg-[#E7FBF8] dark:bg-primary/20 dark:bg-primary/15 px-2.5 py-1 text-[11.5px] font-semibold text-[#0A9189] dark:text-[#F4F8F5]"
                    : "rounded-full px-2.5 py-1 text-[11.5px] font-medium text-[#5B6B7C] dark:text-foreground-secondary hover:bg-[#F5FAFA] dark:hover:bg-surface-hover"
                }
              >
                {key === "all"
                  ? "All Reports"
                  : key === "report1"
                    ? "Patient-Friendly"
                    : key === "report2"
                      ? "Structured Profile"
                      : "Medical Reports"}
              </button>
            ))}
          </div>
        </div>

        {reports.length === 0 ? (
          <NotRecorded text="No report has been generated for this patient in the current consultation workspace." />
        ) : (
          <ul className="mt-2 divide-y divide-[#F2F7F7] dark:divide-border">
            {reports.map((report) => (
              <li key={report.id} className="flex flex-wrap items-center gap-2 py-2.5">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#F3EEFF] dark:bg-[#8B5CF6]/20 text-[#8B5CF6] dark:text-[#DDD6FE]">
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
                <span className="shrink-0 rounded-full bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 px-2 py-[2px] text-[10px] font-semibold text-[#3B6EF6] dark:text-[#BFDBFE]">
                  {report.status}
                </span>
                <button
                  type="button"
                  onClick={() => setViewing(report)}
                  className="rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-[#0A9189] dark:text-[#F4F8F5] hover:bg-[#F5FAFA] dark:hover:bg-surface-hover"
                >
                  View Report
                </button>
                {needsReview(report.status, report.key) ? (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenReview(report.appointmentId, reportReviewStep(report))
                    }
                    className="rounded-full bg-[#0A9189] dark:bg-primary px-2.5 py-1 text-[11.5px] font-semibold text-white dark:text-primary-foreground"
                  >
                    Open Review
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
          Reports are read from the consultation workspace. Report 2 becomes available to record
          updates only after doctor approval; Report 3 is doctor-facing and is never published to
          the patient.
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
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D]">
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
                <span className="shrink-0 rounded-full bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 px-2 py-[2px] text-[10px] font-semibold text-[#3B6EF6] dark:text-[#BFDBFE]">
                  {item.status}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenConsultation(item.appointmentId)}
                  className="rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-[#0A9189] dark:text-[#F4F8F5] hover:bg-[#F5FAFA] dark:hover:bg-surface-hover"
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
          <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
            Follow-up Due
          </h2>
          <p className="mt-2 text-[12.5px] text-[#5B6B7C] dark:text-foreground-secondary">
            {formatPortalDate(record.followUpDue)}
          </p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
            This date is a fixture value, not a confirmed appointment.
          </p>
        </DoctorCard>
      ) : null}
    </div>
  );
}

function DocumentsTab({ record }: { record: PatientRecord }) {
  return (
    <div className="space-y-3">
      <DoctorCard className="p-3.5">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
          Patient-uploaded documents
        </h2>
        <p className="mt-0.5 text-[11.5px] text-[#8A9AAA] dark:text-foreground-muted">
          Files this patient uploaded themselves. They are not approved clinical facts.
        </p>
        <UploadedPatientDocuments patientUserId={record.patient.id} />
      </DoctorCard>

      <DoctorCard className="p-3.5">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
          Chart attachments
        </h2>
        {record.documents.length === 0 ? (
          <NotRecorded text="No documents are attached to the clinical record." />
        ) : (
          <ul className="mt-2.5 divide-y divide-[#F2F7F7] dark:divide-border">
            {record.documents.map((document) => {
              const Icon = DOC_ICON[document.type] ?? FileText;
              return (
                <li key={document.id} className="flex items-center gap-2.5 py-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#F1F7F6] dark:bg-surface-muted text-[#0A9189] dark:text-[#F4F8F5]">
                    <Icon size={14} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-medium text-[#0F2D4A] dark:text-foreground">
                      {document.title}
                    </span>
                    <span className="block text-[12px] text-[#8A9AAA] dark:text-foreground-muted">
                      {document.type} · {formatPortalDate(document.date)}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </DoctorCard>
    </div>
  );
}

const UPLOAD_STATUS_LABEL: Record<string, string> = {
  uploaded: "Uploaded",
  upload_failed: "Upload failed",
  ocr_pending: "Processing document",
  ocr_running: "Processing document",
  ocr_succeeded: "Document read",
  ocr_failed: "Unable to read document",
  rag_pending: "Preparing document",
  rag_indexed: "Ready",
  rag_failed: "Processing incomplete",
  deleted: "Removed",
};

/**
 * The patient's own uploads, read from the care-access-guarded doctor endpoint.
 *
 * A doctor who is not on this patient's care team gets a 403 from the backend,
 * which surfaces here as an honest message instead of an empty list.
 */
function UploadedPatientDocuments({ patientUserId }: { patientUserId: string }) {
  const [documents, setDocuments] = useState<ApiPatientDocument[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Clinician-only machine-read text. Fetched on demand from the authorized
  // detail endpoint; the list endpoint never carries OCR content.
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ApiPatientDocument | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const toggleText = async (id: string) => {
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
      setDetail(result.document);
    } catch {
      setDetailError("The machine-read text could not be loaded, or you are not authorized to view it.");
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await doctorApi.listPatientDocuments(patientUserId, { limit: 50 });
        if (!cancelled) setDocuments(result.documents);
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
  }, [patientUserId]);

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
    <ul className="mt-2 divide-y divide-[#F2F7F7] dark:divide-border">
      {documents.map((document) => (
        <li key={document.id} className="py-2.5">
          <div className="flex flex-wrap items-start gap-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-medium text-[#0F2D4A] dark:text-foreground">
                {document.title || document.typeLabel}
              </span>
              <span className="block text-[11.5px] text-[#8A9AAA] dark:text-foreground-muted">
                {document.typeLabel} · {document.date || "date not recorded"} ·{" "}
                {UPLOAD_STATUS_LABEL[document.status] ?? document.status}
              </span>
              {document.ocr.typeMismatch && document.ocr.detectedTypeLabel ? (
                <span className="mt-1 inline-flex rounded-full bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-semibold text-[#92400E] dark:bg-[#51452C] dark:text-[#FCD34D]">
                  read as {document.ocr.detectedTypeLabel}
                </span>
              ) : null}
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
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
              {document.version && document.status !== "deleted" ? (
                <a
                  href={`/api/doctor/documents/${document.id}/file`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-[#E1EBEA] px-2.5 text-[11px] font-semibold text-[#0F2D4A] transition hover:bg-[#F1FBF9] dark:border-border dark:text-foreground-secondary dark:hover:bg-surface-hover"
                >
                  <ExternalLink size={11} aria-hidden /> Open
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
              ) : detail ? (
                <>
                  <dl className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                    <span>Engine: {detail.ocr.engine || "not recorded"}</span>
                    <span>Pages: {detail.ocr.pages ?? "not recorded"}</span>
                    <span>Read as: {detail.ocr.detectedTypeLabel || "not detected"}</span>
                    <span>Date: {detail.ocr.extractedDate || "not detected"}</span>
                  </dl>
                  {detail.ocrText ? (
                    <pre className="mt-2 max-h-[240px] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-white p-2 text-[11px] leading-relaxed text-[#33475B] dark:bg-surface dark:text-foreground">
                      {detail.ocrText}
                    </pre>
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
                          <li key={`${index}-${line.slice(0, 12)}`}>{line}</li>
                        ))}
                      </ol>
                    </details>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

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
    <li
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold",
        tone,
      )}
    >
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
          className="text-[12px] font-semibold text-[#0A9189] dark:text-[#F4F8F5] transition hover:text-[#087F78] dark:hover:text-primary-light"
        >
          {action}
        </button>
      ) : null}
    </div>
  );
}

function NotRecorded({ text }: { text: string }) {
  return (
    <div className="mt-2.5 flex items-start gap-2 rounded-xl bg-[#F7FCFB] dark:bg-surface-muted px-3 py-2.5">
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
      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] text-[#33475B] dark:text-foreground transition hover:bg-[#F5FAFA] dark:hover:bg-surface-hover dark:bg-surface-muted"
    >
      <Icon size={12} aria-hidden className="text-[#0A9189] dark:text-[#F4F8F5]" />
      {label}
    </button>
  );
}
