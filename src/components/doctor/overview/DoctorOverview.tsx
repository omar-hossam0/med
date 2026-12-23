"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ClipboardList, Clock, FileText, ListChecks, Send, Stethoscope, Users } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { formatPersonName } from "@/lib/format";
import { Avatar } from "@/components/patient/ui";
import { RevealOnScroll } from "@/components/motion/RevealOnScroll";
import {
  type PortalAppointment,
  type PortalPatient,
} from "@/lib/mock/doctorPortal";
import { useDoctorWorkspace } from "@/components/doctor/DoctorWorkspace";
import { useConsultationWorkflow } from "@/components/doctor/consultation/ConsultationWorkflowProvider";
import { consultationUrl, scheduleUrl, consultationReviewUrl } from "@/lib/doctor/navigation";
import { consultationReason, consultationStartedAt, doctorApi, type ApiSchedulingReview } from "@/lib/api/doctor";
import { useVisibleInterval } from "@/lib/hooks/useVisibleInterval";
import {
  AppointmentStatusCard,
  DoctorGreeting,
  DoctorHero,
  DoctorStats,
  QuickActionsCard,
  RecentPatientsCard,
  TodaySchedule,
  type QuickActionKey,
} from "./OverviewSections";
import {
  ActiveConsultationPanel,
  NextPatientPanel,
  RequiresAttentionCard,
  type ActiveConsultationItem,
  type AttentionItem,
} from "./PriorityPanels";
import { AppointmentQuickView } from "./AppointmentQuickView";
import { PatientQuickProfile } from "./PatientQuickProfile";
import { DoctorOverlay } from "./DoctorOverlay";

function greetingForHour(hour: number) {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** "09:30" → "9:30 AM". Kept local so the page has no fixture dependency. */
function formatClock(time: string): string {
  const [hours, minutes] = time.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return time;
  const suffix = hours >= 12 ? "PM" : "AM";
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

/** Only a checked-in patient can be started; the server enforces the same rule. */
function canStart(appointment: PortalAppointment) {
  return appointment.status === "Waiting" || appointment.status === "Arrived";
}

function byTime(a: PortalAppointment, b: PortalAppointment) {
  return a.time.localeCompare(b.time);
}

export function DoctorOverview() {
  const router = useRouter();
  const { user } = useAuth();
  const {
    appointments,
    patients,
    counts,
    clinicalAttention,
    recentPatients,
    doctor,
    status,
    error,
    refreshError,
    reload,
    startConsultation,
  } = useDoctorWorkspace();
  const { consultations, consultationsStatus, stateFor } = useConsultationWorkflow();

  const [greeting, setGreeting] = useState("Good morning");
  const [dateLabel, setDateLabel] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);

  const [appointmentId, setAppointmentId] = useState<string | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const displayName = formatPersonName(user?.full_name) || "Doctor";

  // Client-only clock keeps the greeting and date current without a
  // server/client hydration mismatch.
  useEffect(() => {
    const now = new Date();
    setGreeting(greetingForHour(now.getHours()));
    setDateLabel(
      now.toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
    );
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const [schedulingReviews, setSchedulingReviews] = useState<ApiSchedulingReview[]>([]);
  const refreshScheduling = useCallback(async () => {
    try { setSchedulingReviews((await doctorApi.listSchedulingReviews()).reviews); } catch { /* Retain last verified list. */ }
  }, []);
  useEffect(() => { void refreshScheduling(); }, [refreshScheduling]);
  useVisibleInterval(refreshScheduling, 45_000, status === "ready");

  // A receptionist check-in should reach the dashboard without a manual reload.
  useVisibleInterval(() => reload(), 45_000, status === "ready");

  const notify = (message: string) => setToast(message);

  const schedule = useMemo(() => appointments.slice(0, 4), [appointments]);

  const activeConsultations = useMemo<ActiveConsultationItem[]>(
    () =>
      consultations
        .filter((item) => item.status === "in_progress")
        .map((item) => ({
          consultationId: item.id,
          appointmentId: item.appointmentId,
          patientName: item.patientName ?? "Patient",
          reason: consultationReason(item),
          startedAt: consultationStartedAt(item),
          state: stateFor(item.id),
        })),
    [consultations, stateFor],
  );

  const nextPatient = useMemo<PortalAppointment | null>(() => {
    const waiting = appointments.filter(canStart).sort(byTime);
    if (waiting[0]) return waiting[0];
    const upcoming = appointments.filter((item) => item.status === "Upcoming").sort(byTime);
    return upcoming[0] ?? null;
  }, [appointments]);

  const attentionItems = useMemo<AttentionItem[]>(() => {
    const activeStates = activeConsultations
      .map((item) => item.state)
      .filter((state): state is NonNullable<typeof state> => Boolean(state));

    const transcripts = activeStates.filter(
      (state) => state.transcript.id && state.transcript.latestVersionId !== state.transcript.approvedVersionId,
    ).length;
    const summariesToPublish = activeStates.filter((state) => {
      const report1 = state.reports.report1;
      return Boolean(report1 && report1.status === "approved");
    }).length;
    const recordUpdates = activeStates.filter((state) => state.recordUpdates.status === "pending").length;
    const followUpDecisions = activeStates.filter((state) => state.followUp.status === "recommended").length;

    const exactLink = (predicate: (state: NonNullable<typeof activeStates[number]>) => boolean, step: string) => {
      const match = activeConsultations.find(item => item.state && predicate(item.state));
      return match?.appointmentId ? consultationReviewUrl(match.appointmentId, step) : consultationUrl("pending-review");
    };
    const attentionCount = (key: string, fallback: number) => clinicalAttention ? clinicalAttention.find(item => item.key === key)?.count ?? 0 : fallback;
    const attentionLink = (key: string, step: string, fallback: string) => {
      const id = clinicalAttention?.find(item => item.key === key)?.appointmentId;
      return id ? consultationReviewUrl(id, step) : fallback;
    };
    return [
      { key: "scheduling-reviews", label: "AI scheduling reviews", count: schedulingReviews.length,
        href: schedulingReviews[0] ? `/doctor/appointments?review=${encodeURIComponent(schedulingReviews[0].id)}` : "/doctor/appointments", tone: "amber", icon: ListChecks },
      {
        key: "waiting",
        label: "Patients waiting to be seen",
        count: counts.waitingPatients,
        href: "/doctor/waiting-queue",
        tone: "blue",
        icon: Users,
      },
      {
        key: "reports",
        label: "Reports awaiting approval",
        count: attentionCount("reports", counts.pendingReports),
        href: attentionLink("reports", "reports", consultationUrl("pending-review")),
        tone: "amber",
        icon: ClipboardList,
      },
      {
        key: "transcripts",
        label: "Transcripts awaiting approval",
        count: attentionCount("transcripts", transcripts),
        href: attentionLink("transcripts", "transcript", exactLink(state => Boolean(state.transcript.id && state.transcript.latestVersionId !== state.transcript.approvedVersionId), "transcript")),
        tone: "amber",
        icon: FileText,
      },
      {
        key: "publish",
        label: "Patient summaries awaiting publication",
        count: attentionCount("publish", summariesToPublish),
        href: attentionLink("publish", "reports", exactLink(state => state.reports.report1?.status === "approved", "reports")),
        tone: "blue",
        icon: Send,
      },
      {
        key: "record-updates",
        label: "Record updates awaiting review",
        count: attentionCount("record-updates", recordUpdates),
        href: attentionLink("record-updates", "record-updates", exactLink(state => state.recordUpdates.status === "pending", "record-updates")),
        tone: "amber",
        icon: ListChecks,
      },
      {
        key: "followup-decisions",
        label: "Follow-ups awaiting your decision",
        count: attentionCount("followup-decisions", followUpDecisions),
        href: attentionLink("followup-decisions", "follow-up", consultationUrl("pending-review")),
        tone: "blue",
        icon: ListChecks,
      },
      {
        key: "follow-ups",
        label: "Follow-ups due this week",
        count: counts.followUps,
        href: scheduleUrl("follow-ups"),
        tone: "mint",
        icon: Clock,
      },
    ];
  }, [activeConsultations, counts, schedulingReviews, clinicalAttention]);

  const selectedAppointment = appointmentId
    ? appointments.find((appointment) => appointment.id === appointmentId) ?? null
    : null;

  /* -------------------------------------------------------------- */
  /* Consultation entry points                                       */
  /* -------------------------------------------------------------- */

  const launchConsultation = useCallback(
    async (appointment: PortalAppointment) => {
      if (startingId) return;
      setStartingId(appointment.id);
      const started = await startConsultation(appointment.id);
      setStartingId(null);
      if (!started) return;
      setAppointmentId(null);
      setPatientId(null);
      router.push(`/doctor/consultation/${appointment.id}`);
    },
    [router, startConsultation, startingId],
  );

  const startForPatient = async (id: string) => {
    const eligible = appointments.find(
      (appointment) => appointment.patientId === id && canStart(appointment),
    );

    if (!eligible) {
      notify("This patient has no checked-in appointment today. Start a consultation from today's schedule.");
      return;
    }

    await launchConsultation(eligible);
  };

  const handleStat = (key: keyof typeof counts) => {
    if (key === "pendingReports") {
      router.push(consultationUrl("pending-review"));
      return;
    }
    if (key === "followUps") {
      router.push(scheduleUrl("follow-ups"));
      return;
    }
    if (key === "waitingPatients") {
      router.push("/doctor/waiting-queue");
      return;
    }
    router.push(scheduleUrl("day"));
  };

  const handleQuickAction = (key: QuickActionKey) => {
    switch (key) {
      case "start":
        // If a patient is already checked in, start them directly; otherwise
        // ask which eligible appointment this consultation belongs to.
        if (nextPatient && canStart(nextPatient)) {
          void launchConsultation(nextPatient);
        } else {
          setPickerOpen(true);
        }
        break;
      case "record":
        router.push("/doctor/patients");
        break;
      case "pending-reports":
        router.push(consultationUrl("pending-review"));
        break;
      case "labs":
        router.push("/doctor/patients");
        break;
      case "follow-ups":
        router.push(scheduleUrl("follow-ups"));
        break;
    }
  };

  const nextPatientInfo = nextPatient ? patients[nextPatient.patientId] : undefined;

  return (
    <div className="space-y-3">
      <DoctorGreeting greeting={greeting} name={displayName} dateLabel={dateLabel} />

      {status === "error" ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F3C9CF] dark:border-[#E5484D]/40 bg-[#FDECEF] dark:bg-[#E5484D]/15 px-3.5 py-2.5"
        >
          <p className="text-[12.5px] text-[#9B2C3A] dark:text-[#FFC9D1]">
            {error ?? "Your workspace could not be loaded."}
          </p>
          <button
            type="button"
            onClick={() => void reload()}
            className="h-8 rounded-lg border border-[#E5A7B0] dark:border-[#E5484D]/50 px-3 text-[12px] font-semibold text-[#9B2C3A] dark:text-[#FFC9D1] transition hover:bg-white/60 dark:hover:bg-[#E5484D]/20"
          >
            Retry
          </button>
        </div>
      ) : null}

      {refreshError && status === "ready" ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F7E4BF] bg-[#FFF8EC] px-3.5 py-2 text-[12px] text-[#8A6A1E] dark:border-[#FBBF24]/35 dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]"
        >
          <span>Could not refresh today&apos;s schedule — showing the last loaded data.</span>
          <button
            type="button"
            onClick={() => void reload()}
            className="h-7 rounded-lg border border-[#E5C88A] px-2.5 text-[11.5px] font-semibold dark:border-[#FBBF24]/40"
          >
            Retry
          </button>
        </div>
      ) : null}

      {/* Clinical priorities first: what is running, who is next. */}
      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <ActiveConsultationPanel
          items={activeConsultations}
          loading={consultationsStatus === "loading" || consultationsStatus === "idle"}
        />
        <NextPatientPanel
          appointment={nextPatient}
          patientName={nextPatientInfo?.name ?? nextPatient?.patientName ?? "Patient"}
          patientReference={nextPatientInfo?.mrn ?? nextPatient?.patientReference ?? ""}
          age={nextPatientInfo?.age ?? null}
          starting={Boolean(nextPatient && startingId === nextPatient.id)}
          onStart={(appointment) => void launchConsultation(appointment)}
        />
      </div>

      <RevealOnScroll y={14}>
        <DoctorHero onStartConsultation={() => handleQuickAction("start")} />
      </RevealOnScroll>

      {status === "loading" ? (
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4" aria-label="Loading today's summary">
          {[0, 1, 2, 3].map((key) => (
            <div
              key={key}
              className="h-[78px] animate-pulse rounded-2xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface"
            />
          ))}
        </div>
      ) : (
        <DoctorStats counts={counts} onSelect={handleStat} />
      )}

      <RevealOnScroll
        stagger={55}
        y={16}
        className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)]"
      >
        <TodaySchedule
          appointments={schedule}
          patients={patients}
          onOpen={(appointment) => setAppointmentId(appointment.id)}
          onViewFull={() => router.push("/doctor/appointments")}
        />

        <div className="min-w-0 space-y-3">
          <AppointmentStatusCard appointments={appointments} />
          <RecentPatientsCard
            patients={recentPatients}
            onOpen={(id) => setPatientId(id)}
            onViewAll={() => router.push("/doctor/patients")}
          />
        </div>

        <div className="min-w-0 space-y-3">
          <QuickActionsCard onAction={handleQuickAction} />
          <RequiresAttentionCard items={attentionItems} />
        </div>
      </RevealOnScroll>

      <p className="text-[11.5px] text-[#9AA9B8] dark:text-foreground-muted">
        {status === "loading"
          ? "Loading today's schedule from the database…"
          : "Today's schedule, counters and consultation stages are read from the database."}
      </p>

      <AppointmentQuickView
        appointment={selectedAppointment}
        patient={selectedAppointment ? patients[selectedAppointment.patientId] : undefined}
        dateLabel={dateLabel}
        specialty={doctor?.specialty ?? null}
        starting={Boolean(selectedAppointment && startingId === selectedAppointment.id)}
        onClose={() => setAppointmentId(null)}
        onViewPatient={(id) => {
          setAppointmentId(null);
          router.push(`/doctor/patients/${id}`);
        }}
        onStartConsultation={(appointment) => void launchConsultation(appointment)}
        onResumeConsultation={(appointment) => {
          setAppointmentId(null);
          router.push(`/doctor/consultation/${appointment.id}`);
        }}
      />

      <PatientQuickProfile
        patientId={patientId}
        onClose={() => setPatientId(null)}
        onStartConsultation={startForPatient}
        onOpenFullProfile={() => {
          if (patientId) router.push(`/doctor/patients/${patientId}`);
        }}
        onReviewLabs={() => {
          if (patientId) router.push(`/doctor/patients/${patientId}?tab=labs`);
        }}
      />

      <ConsultationPicker
        open={pickerOpen}
        appointments={appointments}
        patients={patients}
        onClose={() => setPickerOpen(false)}
        onPick={(appointment) => {
          setPickerOpen(false);
          void launchConsultation(appointment);
        }}
      />

      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 left-1/2 z-[90] -translate-x-1/2 rounded-full bg-navy px-4 py-2 text-[13.5px] font-medium text-white dark:border dark:border-border-strong dark:text-foreground shadow-pop"
        >
          {toast}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Consultation picker                                                 */
/* ------------------------------------------------------------------ */

function ConsultationPicker({
  open,
  appointments,
  patients,
  onClose,
  onPick,
}: {
  open: boolean;
  appointments: PortalAppointment[];
  patients: Record<string, PortalPatient>;
  onClose: () => void;
  onPick: (appointment: PortalAppointment) => void;
}) {
  const eligible = appointments
    .filter((appointment) => appointment.status === "Waiting" || appointment.status === "Arrived")
    .sort(byTime);

  return (
    <DoctorOverlay
      open={open}
      onClose={onClose}
      variant="dialog"
      title="Select a patient to consult"
      description="A consultation must be linked to a specific appointment. Only patients checked in by reception can be started."
    >
      {eligible.length === 0 ? (
        <p className="py-6 text-center text-[12.5px] text-[#7187A6] dark:text-foreground-muted">
          No checked-in patients are waiting right now.
        </p>
      ) : (
        <ul className="divide-y divide-[#F2F7F7] dark:divide-border overflow-hidden rounded-xl border border-[#EDF3F3] dark:border-border">
          {eligible.map((appointment) => {
            const patient = patients[appointment.patientId];
            if (!patient) return null;
            return (
              <li key={appointment.id}>
                <button
                  type="button"
                  onClick={() => onPick(appointment)}
                  className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors duration-150 hover:bg-[#F8FCFB] dark:hover:bg-surface-hover dark:bg-surface-muted"
                >
                  <Avatar name={patient.name} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                      {patient.name}
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] text-[#8A9AAA] dark:text-foreground-muted">
                      {formatClock(appointment.time)} · {appointment.reason}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-[#F1F6F6] dark:bg-surface-muted px-2 py-[3px] text-[12px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary">
                    {appointment.status}
                  </span>
                  <Stethoscope size={13} aria-hidden className="shrink-0 text-[#0A9189] dark:text-[#F4F8F5]" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </DoctorOverlay>
  );
}
