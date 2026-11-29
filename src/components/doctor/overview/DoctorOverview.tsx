"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Stethoscope } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { formatPersonName } from "@/lib/format";
import { Avatar } from "@/components/patient/ui";
import { RevealOnScroll } from "@/components/motion/RevealOnScroll";
import {
  type PortalAppointment,
  type PortalPatient,
  type PendingTask,
} from "@/lib/mock/doctorPortal";
import { useDoctorWorkspace } from "@/components/doctor/DoctorWorkspace";
import { consultationUrl, scheduleUrl } from "@/lib/doctor/navigation";
import {
  AppointmentStatusCard,
  DoctorGreeting,
  DoctorHero,
  DoctorStats,
  PendingTasksCard,
  QuickActionsCard,
  RecentPatientsCard,
  TodaySchedule,
  type QuickActionKey,
} from "./OverviewSections";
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

const CONSULTATION_ELIGIBLE = ["Waiting", "Arrived", "Upcoming", "In Progress"];

function isConsultationEligible(appointment: PortalAppointment) {
  return CONSULTATION_ELIGIBLE.includes(appointment.status);
}

export function DoctorOverview() {
  const router = useRouter();
  const { user } = useAuth();
  const {
    appointments,
    patients,
    counts,
    pendingTasks,
    recentPatients,
    status,
    error,
    reload,
    startConsultation,
  } = useDoctorWorkspace();

  const [greeting, setGreeting] = useState("Good morning");
  const [dateLabel, setDateLabel] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  const [appointmentId, setAppointmentId] = useState<string | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const displayName = formatPersonName(user?.full_name) || "Dr. Sarah Ahmed";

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

  const notify = (message: string) => setToast(message);
  const comingSoon = (label: string) => notify(`${label} is coming in a later phase.`);

  const tasks: PendingTask[] = useMemo(
    () =>
      pendingTasks.map((task) => ({
        id: `task-${task.key}`,
        label: task.label,
        count: task.count,
        tone: task.tone as PendingTask["tone"],
      })),
    [pendingTasks],
  );
  const schedule = useMemo(() => appointments.slice(0, 4), [appointments]);

  const selectedAppointment = appointmentId
    ? appointments.find((appointment) => appointment.id === appointmentId) ?? null
    : null;

  /* -------------------------------------------------------------- */
  /* Consultation entry points                                       */
  /* -------------------------------------------------------------- */

  const launchConsultation = async (appointment: PortalAppointment) => {
    const started = await startConsultation(appointment.id);
    if (!started) return;
    setAppointmentId(null);
    setPatientId(null);
    router.push(`/doctor/consultation/${appointment.id}`);
  };

  const startForPatient = async (id: string) => {
    const eligible = appointments.find(
      (appointment) => appointment.patientId === id && isConsultationEligible(appointment),
    );

    if (!eligible) {
      notify("This patient has no eligible appointment today. Start a consultation from today's schedule.");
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
      router.push(consultationUrl("today"));
      return;
    }
    router.push(scheduleUrl("day"));
  };

  const handleQuickAction = (key: QuickActionKey) => {
    switch (key) {
      case "start":
        // No patient/appointment context yet — ask for one instead of starting
        // an unassociated consultation.
        setPickerOpen(true);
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

  const handleTask = (task: PendingTask) => {
    if (task.id === "task-reports") {
      router.push(consultationUrl("pending-review"));
      return;
    }
    if (task.id === "task-followups") {
      router.push(scheduleUrl("follow-ups"));
      return;
    }
    router.push("/doctor/patients");
  };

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

      <RevealOnScroll y={14}>
        <DoctorHero onStartConsultation={() => handleQuickAction("start")} />
      </RevealOnScroll>

      <DoctorStats counts={counts} onSelect={handleStat} />

      <RevealOnScroll
        stagger={55}
        y={16}
        className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)]"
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
          <PendingTasksCard tasks={tasks} onSelect={handleTask} />
        </div>
      </RevealOnScroll>

      <p className="text-[11.5px] text-[#9AA9B8] dark:text-foreground-muted">
        {status === "loading"
          ? "Loading today's schedule from the database…"
          : "Today's schedule and counters are read from the database. Status changes are saved to the server."}
      </p>

      <AppointmentQuickView
        appointment={selectedAppointment}
        dateLabel={dateLabel}
        onClose={() => setAppointmentId(null)}
        onViewPatient={(id) => {
          setAppointmentId(null);
          setPatientId(id);
        }}
        onStartConsultation={launchConsultation}
        onReschedule={() => comingSoon("Rescheduling")}
        onMarkArrived={() =>
          notify("Patient check-in is handled by the reception desk.")
        }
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
  const eligible = appointments.filter(isConsultationEligible);

  return (
    <DoctorOverlay
      open={open}
      onClose={onClose}
      variant="dialog"
      title="Select a patient to consult"
      description="A consultation must be linked to a specific appointment. Choose who you are seeing now."
    >
      {eligible.length === 0 ? (
        <p className="py-6 text-center text-[12.5px] text-[#7187A6] dark:text-foreground-muted">
          No eligible appointments are waiting right now.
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
                  <Stethoscope size={13} aria-hidden className="shrink-0 text-[#0A9189] dark:text-primary-dark" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </DoctorOverlay>
  );
}
