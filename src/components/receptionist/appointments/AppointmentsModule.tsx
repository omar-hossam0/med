"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Eye, Plus, Search, Sparkles } from "lucide-react";
import { SelectField } from "@/components/ui/SelectField";
import { cn } from "@/lib/cn";
import { ApiError, staffApi, type ApiAppointment } from "@/lib/api/staff";
import { toAppointments } from "@/lib/receptionist/adapters";
import {
  useAppointments,
  useDebouncedValue,
  useDoctors,
  useFollowUps,
  usePatient,
} from "@/lib/receptionist/hooks";
import {
  appointmentDateLabel,
  formatDate,
  formatTime,
  iso,
  VISIT_TYPES,
  type ReceptionistAppointment,
  type ReceptionistPatient,
} from "@/lib/receptionist/types";
import { RegisterPatientWizard } from "@/components/receptionist/patients/RegisterPatientWizard";
import { BookingWizard } from "./BookingWizard";
import { AiSchedulingPanel } from "./AiSchedulingPanel";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useWorkspaceValue } from "@/lib/receptionist/workspace-context";
import { useVisibleInterval } from "@/lib/hooks/useVisibleInterval";
import { ActionsMenu, CARD, EmptyState, GhostBtn, Initials, Modal, PrimaryBtn, Segmented, StatusPill } from "./ui";

type Tab = "all" | "today" | "upcoming" | "followups" | "pending" | "queue";
type View = "list" | "calendar";
type Range = "day" | "week" | "month";

const STATUS_OPTIONS = [
  "Requested", "Scheduled", "Checked In", "Waiting", "In Consultation", "Completed", "No-show",
];

/** UI label → the visit_type value the API validates against. */
const VISIT_TO_API: Record<string, string> = {
  "General Checkup": "general_checkup",
  Consultation: "consultation",
  "Follow-up": "follow_up",
};

/** UI label → persisted appointments.status. */
const STATUS_TO_API: Record<string, string> = {
  Requested: "requested",
  Scheduled: "confirmed",
  "Checked In": "checked_in",
  Waiting: "waiting",
  "In Consultation": "in_progress",
  Completed: "completed",
  "No-show": "no_show",
};

const TAB_TO_API: Record<Exclude<Tab, "followups">, "all" | "today" | "upcoming" | "pending" | "queue"> = {
  all: "all",
  today: "today",
  upcoming: "upcoming",
  pending: "pending",
  queue: "queue",
};

const PAGE_SIZE = 25;

export function AppointmentsModule({
  onOpen,
  initialPatientId,
  initialTab,
  initialDoctorId,
  initialStatus,
  initialFollowUpStage,
  initialRequestMode,
}: {
  onOpen: (id: string) => void;
  initialPatientId?: string;
  initialTab?: Tab;
  initialDoctorId?: string;
  initialStatus?: string;
  initialFollowUpStage?: string;
  initialRequestMode?: "fixed" | "flexible";
}) {
  const [tab, setTab] = useWorkspaceValue<Tab>("appointment-tab", initialTab ?? "all", Boolean(initialTab));
  const router = useRouter();
  const pathname = usePathname();
  const [aiOpen, setAiOpen] = useState(false);
  const explicit = Boolean(initialTab || initialDoctorId || initialPatientId || initialStatus || initialRequestMode);
  const [view, setView] = useWorkspaceValue<View>("appointment-view", "list", explicit);
  const [query, setQuery] = useWorkspaceValue("appointment-query", "", explicit);
  const [doctor, setDoctor] = useWorkspaceValue("appointment-doctor", initialDoctorId ?? "", explicit);
  const [status, setStatus] = useWorkspaceValue("appointment-status", Object.keys(STATUS_TO_API).find((label) => STATUS_TO_API[label] === initialStatus) ?? "", explicit);
  const [visitType, setVisitType] = useWorkspaceValue("appointment-visit", "", explicit);
  const [date, setDate] = useWorkspaceValue("appointment-date", "", explicit);
  const [offset, setOffset] = useWorkspaceValue("appointment-offset", 0, explicit);
  const [requestMode, setRequestMode] = useWorkspaceValue("appointment-request-mode", initialRequestMode, explicit);
  const [wizard, setWizard] = useState(Boolean(initialPatientId));
  const [registerOpen, setRegisterOpen] = useState(false);
  const [newPatient, setNewPatient] = useState<ReceptionistPatient | null>(null);

  const debouncedQuery = useDebouncedValue(query, 300);
  const selectedPatient = usePatient(initialPatientId ?? "");
  const doctorsState = useDoctors();
  const doctors = doctorsState.data ?? [];

  // All filtering, tabbing and paging happen in SQL. The tab counts are
  // computed from the same predicates as the rows, so they cannot disagree.
  const listState = useAppointments({
    tab: tab === "followups" ? undefined : TAB_TO_API[tab],
    patient: debouncedQuery.trim() || undefined,
    doctor_id: doctor || undefined,
    status: status ? STATUS_TO_API[status] ?? status : undefined,
    visit_type: visitType ? VISIT_TO_API[visitType] : undefined,
    date: date || undefined,
    limit: PAGE_SIZE,
    offset,
    request_mode: tab === "pending" ? requestMode : undefined,
  });

  const preselected = newPatient ?? (initialPatientId ? selectedPatient.data ?? null : null);

  useEffect(() => {
    if (initialTab) { setTab(initialTab); setOffset(0); }
  }, [initialTab, setTab, setOffset]);

  const appointments = listState.data?.appointments ?? [];
  const counts = listState.data?.counts ?? {
    all: 0, today: 0, upcoming: 0, pending: 0, queue: 0, followUps: 0,
  };
  const total = listState.data?.total ?? 0;
  const hasMore = listState.data?.hasMore ?? false;
  const timezone = listState.data?.timezone;

  const TABS: { id: Tab; label: string; count: number }[] = [
    { id: "all", label: "All Appointments", count: counts.all },
    { id: "today", label: "Today", count: counts.today },
    { id: "upcoming", label: "Upcoming", count: counts.upcoming },
    { id: "followups", label: "Follow-ups", count: counts.followUps },
    { id: "pending", label: "Pending Requests", count: counts.pending },
    { id: "queue", label: "Waiting Queue", count: counts.queue },
  ];

  const changeFilter = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    setOffset(0);
  };

  const resetFilters = () => {
    setQuery("");
    setDoctor("");
    setStatus("");
    setVisitType("");
    setDate("");
    setOffset(0);
    setRequestMode(undefined);
  };

  const rowActions = (appointment: ReceptionistAppointment) => {
    const items: { label: string; onClick: () => void; danger?: boolean }[] = [
      { label: "View Details", onClick: () => onOpen(appointment.id) },
    ];
    if (appointment.rawStatus === "requested" || appointment.rawStatus === "pending_confirmation") {
      items.push(appointment.start ? { label: "Confirm Appointment", onClick: () => onOpen(appointment.id) } :
        { label: "View AI Proposal", onClick: () => router.push(`/receptionist/appointments?tab=ai-scheduling&appointment=${appointment.id}`) });
    }
    if (appointment.rawStatus === "confirmed") items.push({ label: "Check In", onClick: () => onOpen(appointment.id) });
    if (appointment.rawStatus === "checked_in") items.push({ label: "Move to Waiting", onClick: () => onOpen(appointment.id) });
    if (["requested", "pending_confirmation", "confirmed", "checked_in"].includes(appointment.rawStatus)) {
      items.push({ label: "Reschedule", onClick: () => onOpen(appointment.id) });
    }
    if (["confirmed", "checked_in", "waiting"].includes(appointment.rawStatus)) {
      items.push({ label: "Mark as No-show", onClick: () => onOpen(appointment.id), danger: true });
    }
    return items;
  };

  return (
    <div className="mx-auto w-full max-w-[1440px]">
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-[19px] font-bold text-[#0F2D4A] dark:text-foreground sm:text-[21px]">
            {tab === "queue" ? "Waiting Queue" : "Appointments"}
          </h1>
          <p className="mt-0.5 text-[12px] text-[#5B6B7C] dark:text-foreground-secondary">
            {tab === "queue"
              ? "Today's checked-in patients and ongoing visits."
              : "Manage bookings, check-ins, schedules, and follow-ups in one place."}
          </p>
        </div>
        <PrimaryBtn onClick={() => setWizard(true)}>
          <Plus size={14} aria-hidden />
          Book Appointment
        </PrimaryBtn>
      </header>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="-mx-1 flex max-w-full gap-1 overflow-x-auto px-1 pb-1">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setOffset(0);
                if (item.id === "followups") setView("list");
                if (pathname === "/receptionist/appointments") {
                  const url = new URL(window.location.href);
                  url.searchParams.set("tab", item.id);
                  window.history.replaceState(null, "", url);
                }
              }}
              aria-pressed={tab === item.id}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-medium transition",
                tab === item.id
                  ? "bg-[#DBEAFE] text-[#1D4ED8] dark:bg-[#293F60] dark:text-[#BFDBFE]"
                  : "text-[#5B6B7C] hover:bg-surface-hover dark:text-foreground-secondary",
              )}
            >
              {item.label}
              <span className={cn(
                "rounded-full px-1.5 text-[10px] font-semibold",
                tab === item.id
                  ? "bg-white/70 text-[#1D4ED8] dark:bg-[#3A5673] dark:text-white"
                  : "bg-[#F1F5F4] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-muted",
              )}>
                {item.count}
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/receptionist/appointments?tab=ai-scheduling" className="inline-flex h-8 items-center rounded-full border border-border px-3 text-[11.5px] font-semibold text-foreground">AI Scheduling Requests</Link>
          {tab === "pending" && (
            <button
              type="button"
              onClick={() => setAiOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#087F78]/30 bg-[#E7FBF8] px-3 text-[11.5px] font-semibold text-[#087F78] transition hover:bg-[#DDF7F2] dark:border-primary/40 dark:bg-primary/15 dark:text-primary-light"
            >
              <Sparkles size={13} aria-hidden />
              AI Smart Scheduling
            </button>
          )}
          {tab !== "followups" && (
            <Segmented value={view} onChange={setView} options={[{ value: "list", label: "List" }, { value: "calendar", label: "Calendar" }]} />
          )}
        </div>
      </div>

      {listState.status === "error" && tab !== "followups" ? (
        <div
          role="alert"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F3C9CF] bg-[#FDECEF] px-3.5 py-2.5 dark:border-[#E5484D]/40 dark:bg-[#E5484D]/15"
        >
          <p className="text-[12.5px] text-[#9B2C3A] dark:text-[#FFC9D1]">
            {listState.error ?? "The appointment list could not be loaded."}
          </p>
          <button type="button" onClick={() => void listState.reload()} className="h-8 rounded-lg border border-[#E5A7B0] px-3 text-[12px] font-semibold text-[#9B2C3A] dark:border-[#E5484D]/50 dark:text-[#FFC9D1]">
            Retry
          </button>
        </div>
      ) : null}

      {tab === "followups" ? (
        <FollowUpsView onOpen={onOpen} initialStage={initialFollowUpStage} />
      ) : view === "calendar" ? (
        <CalendarView onOpen={onOpen} timezone={timezone} />
      ) : (
        <>
          <div className={cn(CARD, "mb-3 flex flex-wrap items-center gap-2 p-2.5")}>
            {tab === "pending" && <div className="w-[180px]"><SelectField id="request-mode" label="Request type" placeholder="All requests" value={requestMode ?? "all"} onChange={(value) => { setRequestMode(value === "fixed" || value === "flexible" ? value : undefined); setOffset(0); }} options={[{ value: "all", label: "All requests" }, { value: "fixed", label: "Selected time" }, { value: "flexible", label: "Flexible" }]} /></div>}
            <div className="relative min-w-[180px] flex-1">
              <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8A99A8]" />
              <input
                value={query}
                onChange={(e) => { setQuery(e.target.value); setOffset(0); }}
                placeholder="Search patient or doctor"
                aria-label="Search appointments"
                className="h-9 w-full rounded-full border border-[#E8EFEF] bg-[#F7FAFA] pl-9 pr-3 text-[12px] outline-none focus:border-primary/40 focus:bg-surface dark:border-input-border dark:bg-input-background dark:text-foreground"
              />
            </div>
            <div className="w-[150px]">
              <SelectField
                id="f-doctor"
                label=""
                placeholder="All doctors"
                value={doctor}
                onChange={changeFilter(setDoctor)}
                options={[{ value: "", label: "All doctors" }, ...doctors.map((item) => ({ value: item.id, label: item.name }))]}
              />
            </div>
            <div className="w-[140px]">
              <SelectField
                id="f-status"
                label=""
                placeholder="All statuses"
                value={status}
                onChange={changeFilter(setStatus)}
                options={[{ value: "", label: "All statuses" }, ...STATUS_OPTIONS.map((item) => ({ value: item, label: item }))]}
              />
            </div>
            <div className="w-[150px]">
              <SelectField
                id="f-visit"
                label=""
                placeholder="All visit types"
                value={visitType}
                onChange={changeFilter(setVisitType)}
                options={[{ value: "", label: "All visit types" }, ...VISIT_TYPES.map((item) => ({ value: item, label: item }))]}
              />
            </div>
            <label className="flex min-w-0 flex-col gap-1 text-xs text-foreground-secondary">Date <input type="date" value={date} onChange={(event) => changeFilter(setDate)(event.target.value)} className="medora-field min-w-0 rounded-lg border border-border bg-surface px-2 py-2 text-foreground" /></label>
            <GhostBtn onClick={resetFilters}>Reset</GhostBtn>
          </div>

          <section className={cn(CARD, "overflow-hidden")}>
            {listState.status === "loading" && appointments.length === 0 ? (
              <EmptyState title="Loading appointments" body="Reading today's schedule from the database…" />
            ) : listState.status === "error" && !listState.data ? (
              <EmptyState title="Appointments unavailable" body="Retry the request to load appointments." />
            ) : appointments.length === 0 ? (
              <EmptyState
                title="No appointments match these filters"
                body="Try clearing a filter or searching for a different patient."
              />
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[640px] border-collapse text-left">
                    <thead>
                      <tr className="text-[10px] uppercase tracking-[0.08em] text-[#5B6B7C] dark:text-foreground-muted">
                        {["Time", "Patient", "Doctor", "Visit Type", "Status", "Actions"].map((heading) => (
                          <th key={heading} className="whitespace-nowrap bg-[#F0FBF8] px-4 py-3.5 font-semibold first:rounded-tl-2xl last:rounded-tr-2xl dark:bg-surface-muted">
                            {heading}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {appointments.map((appointment) => (
                        <tr key={appointment.id} className="border-b border-[#F1F6F5] text-[11.5px] last:border-0 hover:bg-[#FAFEFD] dark:border-border dark:hover:bg-surface-hover">
                          <td className="whitespace-nowrap px-4 py-3 font-medium text-[#0F2D4A] dark:text-foreground">
                            {appointment.start ? (
                              <>
                                {formatTime(appointment.start)}
                                <span className="ml-1 text-[9.5px] text-[#8A99A8] dark:text-foreground-muted">{appointmentDateLabel(appointment)}</span>
                              </>
                            ) : appointmentDateLabel(appointment)}
                          </td>
                          <td className="px-4 py-3">
                            <span className="flex items-center gap-1.5">
                              <Initials name={appointment.patientName} size={24} />
                              <span className="truncate text-[#0F2D4A] dark:text-foreground">{appointment.patientName}</span>
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">{appointment.doctorName}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">{appointment.visitType}</td>
                          <td className="px-4 py-3"><StatusPill status={appointment.status} />{appointment.rawStatus === "waiting" && appointment.waitMinutes !== null && <p className="mt-1 text-xs text-foreground-secondary">Waiting {appointment.waitMinutes} min</p>}</td>
                          <td className="px-4 py-3">
                            <span className="flex items-center gap-1">
                              <button type="button" onClick={() => onOpen(appointment.id)} aria-label={`View ${appointment.patientName}`}
                                className="grid h-7 w-7 place-items-center rounded-lg text-[#5B6B7C] transition hover:bg-surface-hover dark:text-foreground-secondary">
                                <Eye size={14} />
                              </button>
                              <ActionsMenu items={rowActions(appointment)} />
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <ul className="divide-y divide-[#F1F6F5] md:hidden dark:divide-border">
                  {appointments.map((appointment) => (
                    <li key={appointment.id} className="p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <Initials name={appointment.patientName} size={30} />
                          <div className="min-w-0">
                            <p className="truncate text-[12px] font-medium text-[#0F2D4A] dark:text-foreground">{appointment.patientName}</p>
                            <p className="truncate text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                              {appointment.start ? `${formatTime(appointment.start)} · ` : ""}{appointment.doctorName}
                            </p>
                          </div>
                        </div>
                        <div><StatusPill status={appointment.status} />{appointment.rawStatus === "waiting" && appointment.waitMinutes !== null && <p className="mt-1 text-xs text-foreground-secondary">Waiting {appointment.waitMinutes} min</p>}</div>
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        <span className="text-[10.5px] text-foreground-secondary">{appointment.visitType} · {appointmentDateLabel(appointment)}</span>
                        <button type="button" onClick={() => onOpen(appointment.id)} className="text-[11px] font-medium text-[#0A9189] dark:text-[#C9E8B8]">
                          View details
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {total > PAGE_SIZE && (
              <footer className="flex items-center justify-between gap-2 border-t border-[#EDF3F3] px-4 py-3 text-[11.5px] text-[#5B6B7C] dark:border-border dark:text-foreground-secondary">
                <span>Showing {offset + 1}–{Math.min(offset + appointments.length, total)} of {total}</span>
                <div className="flex items-center gap-2">
                  <button type="button" disabled={offset === 0 || listState.status === "loading"} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                    className="h-8 rounded-lg border border-[#DDE9E6] px-3 font-medium transition hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45 dark:border-border">
                    Previous
                  </button>
                  <button type="button" disabled={!hasMore || listState.status === "loading"} onClick={() => setOffset(offset + PAGE_SIZE)}
                    className="h-8 rounded-lg border border-[#DDE9E6] px-3 font-medium transition hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45 dark:border-border">
                    Next
                  </button>
                </div>
              </footer>
            )}
          </section>
        </>
      )}

      <BookingWizard
        open={wizard}
        onClose={() => setWizard(false)}
        onViewAppointment={onOpen}
        preselect={preselected}
        onCreatePatient={() => setRegisterOpen(true)}
      />

      <RegisterPatientWizard
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        mode="booking"
        onCancel={() => setRegisterOpen(false)}
        onComplete={(patient) => {
          setNewPatient(patient);
          setRegisterOpen(false);
          setWizard(true);
        }}
      />

      <AiSchedulingPanel
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        onBooked={() => void listState.reload()}
      />
    </div>
  );
}

/* --------------------------------------------------------------- calendar -- */

const HOURS = Array.from({ length: 9 }, (_, i) => 9 + i);
const HOUR_H = 88;
const DAY_START = 9 * 60;
const toMin = (time: string) => Number(time.split(":")[0]) * 60 + Number(time.split(":")[1]);

const EVENT_SKIN: Record<string, string> = {
  Scheduled: "bg-[#A9CBF5] text-[#1E3A8A] border-l-[3px] border-[#2563EB] hover:bg-[#93BCF2] dark:bg-[#3B6EF6]/25 dark:text-[#BFDBFE] dark:border-[#60A5FA]/60 dark:hover:bg-[#3B6EF6]/35",
  Requested: "bg-[#F6D477] text-[#78350F] border-l-[3px] border-[#B45309] hover:bg-[#F2C95C] dark:bg-[#F59E0B]/20 dark:text-[#FCD34D] dark:border-[#F59E0B]/60 dark:hover:bg-[#F59E0B]/30",
  "Checked In": "bg-[#9FE5C8] text-[#064E3B] border-l-[3px] border-[#059669] hover:bg-[#85DDB8] dark:bg-[#9FE3B8]/15 dark:text-[#9FE3B8] dark:border-[#9FE3B8]/60 dark:hover:bg-[#9FE3B8]/25",
  Waiting: "bg-[#F6D477] text-[#78350F] border-l-[3px] border-[#B45309] hover:bg-[#F2C95C] dark:bg-[#F59E0B]/20 dark:text-[#FCD34D] dark:border-[#F59E0B]/60 dark:hover:bg-[#F59E0B]/30",
  "In Consultation": "bg-[#A9CBF5] text-[#1E3A8A] border-l-[3px] border-[#2563EB] hover:bg-[#93BCF2] dark:bg-[#3B6EF6]/25 dark:text-[#BFDBFE] dark:border-[#60A5FA]/60",
  Completed: "bg-[#DCC1F4] text-[#581C87] border-l-[3px] border-[#9333EA] hover:bg-[#D0AEF1] dark:bg-[#A855F7]/20 dark:text-[#DDD6FE] dark:border-[#A855F7]/60",
  Cancelled: "bg-[#F4B8C4] text-[#881337] border-l-[3px] border-[#E11D48] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1] dark:border-[#FB7185]/60",
  "No-show": "bg-[#F4B8C4] text-[#881337] border-l-[3px] border-[#E11D48] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1]",
  Rescheduled: "bg-[#CBD5E1] text-[#334155] border-l-[3px] border-[#64748B] dark:bg-[#64748B]/25 dark:text-[#E2E8F0] dark:border-[#94A3B8]/60",
};

function CalendarView({ onOpen, timezone }: { onOpen: (id: string) => void; timezone?: string }) {
  const [range, setRange] = useWorkspaceValue<Range>("calendar-range", "week");
  const [anchor, setAnchor] = useWorkspaceValue("calendar-anchor", new Date());
  const [doctor, setDoctor] = useWorkspaceValue("calendar-doctor", "");
  const [rows, setRows] = useState<ReceptionistAppointment[]>([]);
  const [viewTimezone, setViewTimezone] = useState<string | undefined>(timezone);
  const [today, setToday] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const generation = useRef(0);
  const calendarBusy = useRef(false);
  const doctorsState = useDoctors();

  const visible = useMemo(() => {
    if (range === "day") {
      return { start: new Date(anchor), end: new Date(anchor) };
    }
    if (range === "week") {
      const start = new Date(anchor);
      start.setDate(anchor.getDate() - anchor.getDay());
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      return { start, end };
    }
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const start = new Date(first);
    start.setDate(1 - first.getDay());
    const end = new Date(start);
    end.setDate(start.getDate() + 41);
    return { start, end };
  }, [anchor, range]);

  const from = iso(visible.start);
  const to = iso(visible.end);

  const load = useCallback(async (background = false) => {
    if (background && calendarBusy.current) return;
    calendarBusy.current = true;
    const requestGeneration = ++generation.current;
    if (!background) setLoading(true);
    setError(null);
    setTruncated(false);

    try {
      let offset = 0;
      let hasMore = true;
      let collected: ApiAppointment[] = [];
      let resolvedTimezone: string | undefined;
      let resolvedToday: string | null = null;

      // The API caps limit at 200. Page through the visible range so a busy
      // week/month is not silently truncated. The hard ceiling prevents a
      // pathological loop; if it is hit, the UI says so.
      while (hasMore && collected.length < 4000) {
        const response = await staffApi.listAppointments({
          from,
          to,
          limit: 200,
          offset,
        });
        collected = collected.concat(response.appointments);
        resolvedTimezone = response.timezone ?? resolvedTimezone;
        resolvedToday = response.today ?? resolvedToday;
        hasMore = response.pagination.hasMore;
        const returned = response.pagination.returned;
        if (!returned) break;
        offset += returned;
      }

      if (requestGeneration !== generation.current) return;
      setRows(toAppointments(collected, resolvedTimezone));
      setViewTimezone(resolvedTimezone ?? timezone);
      setToday(resolvedToday);
      setTruncated(hasMore);
    } catch (err) {
      if (requestGeneration !== generation.current) return;
      setError(
        err instanceof ApiError
          ? err.message
          : "The schedule could not be loaded.",
      );
    } finally {
      if (requestGeneration === generation.current) { calendarBusy.current = false; setLoading(false); }
    }
  }, [from, to, timezone]);

  useEffect(() => {
    void load();
    const refresh = () => { if (document.visibilityState === "visible") void load(true); };
    window.addEventListener("focus", refresh);
    window.addEventListener("medora:appointments-changed", refresh);
    return () => { generation.current += 1; calendarBusy.current = false; window.removeEventListener("focus", refresh); window.removeEventListener("medora:appointments-changed", refresh); };
  }, [load]);
  useVisibleInterval(() => load(true), 30_000);

  const startOfWeek = new Date(anchor);
  startOfWeek.setDate(anchor.getDate() - anchor.getDay());
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(startOfWeek);
    day.setDate(startOfWeek.getDate() + i);
    return day;
  });

  const shift = (n: number) => {
    const day = new Date(anchor);
    if (range === "day") day.setDate(day.getDate() + n);
    else if (range === "week") day.setDate(day.getDate() + n * 7);
    else day.setMonth(day.getMonth() + n);
    setAnchor(day);
  };

  const list = doctor ? rows.filter((item) => item.doctorId === doctor) : rows;

  const label =
    range === "day"
      ? anchor.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })
      : range === "week"
        ? `${week[0].toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${week[6].toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`
        : anchor.toLocaleDateString("en-US", { month: "long", year: "numeric" });

  const todayKey = today ?? iso(new Date());

  return (
    <section className={cn(CARD, "overflow-hidden")}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF3F3] p-3 dark:border-border">
        <div>
          <h2 className="text-[14px] font-semibold text-[#0F2D4A] dark:text-foreground">Schedule</h2>
          <p className="text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">
            {viewTimezone ? `Times shown in ${viewTimezone}.` : "View and manage doctors' schedules."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={range} onChange={setRange} options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }, { value: "month", label: "Month" }]} />
          <div className="w-[150px]">
            <SelectField
              id="cal-doctor"
              label=""
              placeholder="All doctors"
              value={doctor}
              onChange={setDoctor}
              options={[{ value: "", label: "All doctors" }, ...(doctorsState.data ?? []).map((item) => ({ value: item.id, label: item.name }))]}
            />
          </div>
        </div>
      </header>

      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <div>
          <p className="text-[12px] font-medium text-[#0F2D4A] dark:text-foreground">{label}</p>
          {truncated ? (
            <p className="text-[10px] text-[#9B2C3A] dark:text-[#FFC9D1]">
              Showing the first 4,000 appointments in this range. Narrow the range for a complete view.
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => shift(-1)} aria-label="Previous" className="grid h-7 w-7 place-items-center rounded-lg text-[#5B6B7C] hover:bg-surface-hover dark:text-foreground-secondary"><ChevronLeft size={15} /></button>
          <button type="button" onClick={() => setAnchor(new Date())} className="rounded-lg px-2 py-1 text-[11px] font-medium text-[#0A9189] hover:bg-[#F0FBF8] dark:hover:bg-surface-hover dark:text-[#C9E8B8]">Today</button>
          <button type="button" onClick={() => shift(1)} aria-label="Next" className="grid h-7 w-7 place-items-center rounded-lg text-[#5B6B7C] hover:bg-surface-hover dark:text-foreground-secondary"><ChevronRight size={15} /></button>
        </div>
      </div>

      {loading ? (
        <p className="px-3 py-10 text-center text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">Loading schedule…</p>
      ) : error ? (
        <div className="px-3 py-8 text-center">
          <p role="alert" className="text-[11.5px] text-[#9B2C3A] dark:text-[#FFC9D1]">{error}</p>
          <button type="button" onClick={() => void load()} className="mt-2 rounded-full border border-border px-3 py-1 text-[11px] font-semibold text-foreground-secondary hover:bg-surface-hover">Retry</button>
        </div>
      ) : range === "month" ? (
        <MonthGrid anchor={anchor} list={list} onOpen={onOpen} todayKey={todayKey} />
      ) : range === "week" ? (
        <div className="max-h-[520px] overflow-auto">
          <div className="min-w-[720px]">
            <div className="sticky top-0 z-10 grid grid-cols-[56px_repeat(7,1fr)] border-b border-[#EDF3F3] bg-surface dark:border-border dark:bg-surface">
              <span />
              {week.map((day) => {
                const key = iso(day);
                const isToday = key === todayKey;
                return (
                  <div key={key} className={cn("px-1 py-1.5 text-center text-[10.5px]", isToday ? "text-[#0A9189] dark:text-[#C9E8B8]" : "text-[#5B6B7C] dark:text-foreground-secondary")}>
                    <span className="block font-semibold">{day.toLocaleDateString("en-US", { weekday: "short" })}</span>
                    <span className={cn("mt-0.5 inline-grid h-5 w-5 place-items-center rounded-full", isToday && "bg-[#0A9189] text-white dark:bg-primary dark:text-primary-foreground")}>
                      {day.getDate()}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="relative grid grid-cols-[56px_repeat(7,1fr)]">
              <div>
                {HOURS.map((hour) => (
                  <div key={hour} className="h-[88px] border-b border-[#F1F6F5] pr-1 text-right text-[10px] text-[#8A99A8] dark:border-border dark:text-foreground-muted">
                    {hour > 12 ? hour - 12 : hour}{hour >= 12 ? "pm" : "am"}
                  </div>
                ))}
              </div>
              {week.map((day) => {
                const key = iso(day);
                const dayItems = list.filter((item) => item.date === key);
                return (
                  <div key={key} className="relative border-l border-[#F4F8F7] dark:border-border">
                    {HOURS.map((hour) => <div key={hour} className="h-[88px] border-b border-[#F1F6F5] dark:border-border" />)}
                    {dayItems.map((item) => {
                      const top = ((toMin(item.start) - DAY_START) / 60) * HOUR_H;
                      const height = ((toMin(item.end) - toMin(item.start)) / 60) * HOUR_H - 3;
                      const compact = height < 46;
                      const skin = EVENT_SKIN[item.status] ?? EVENT_SKIN.Scheduled;
                      return (
                        <button key={item.id} type="button" onClick={() => onOpen(item.id)}
                          title={`${formatTime(item.start)} ${item.patientName} · ${item.doctorName}`}
                          className={cn("absolute left-1 right-1 overflow-hidden rounded-[6px] px-1.5 py-0.5 text-left transition", skin)}
                          style={{ top: `${top}px`, height: `${height}px` }}>
                          {compact ? (
                            <span className="flex h-full items-center gap-1 truncate text-[10px] font-medium leading-none">
                              {formatTime(item.start).replace(" ", "")}
                              <span className="truncate">{item.patientName}</span>
                            </span>
                          ) : (
                            <span className="flex h-full flex-col justify-center gap-0.5">
                              <span className="truncate text-[9.5px] font-semibold leading-none opacity-90">{formatTime(item.start)}</span>
                              <span className="truncate text-[11px] font-semibold leading-tight">{item.patientName}</span>
                              {height > 70 && <span className="truncate text-[9.5px] leading-none opacity-80">{item.doctorName}</span>}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <ul className="divide-y divide-[#F1F6F5] dark:divide-border">
          {list.filter((item) => item.date === iso(anchor)).length === 0 ? (
            <li><EmptyState title="Nothing scheduled" body="No appointments on this day." /></li>
          ) : (
            list.filter((item) => item.date === iso(anchor)).map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => onOpen(item.id)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-[#FAFEFD] dark:hover:bg-surface-hover">
                  <span className="w-[64px] shrink-0 text-[11px] font-medium text-[#0F2D4A] dark:text-foreground">{formatTime(item.start)}</span>
                  <span className="min-w-0 flex-1 truncate text-[11.5px] text-[#0F2D4A] dark:text-foreground">{item.patientName}</span>
                  <span className="hidden truncate text-[10.5px] text-[#5B6B7C] sm:block dark:text-foreground-secondary">{item.doctorName}</span>
                  <StatusPill status={item.status} />
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </section>
  );
}

function MonthGrid({ anchor, list, onOpen, todayKey }: { anchor: Date; list: ReceptionistAppointment[]; onOpen: (id: string) => void; todayKey: string }) {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = new Date(first);
  start.setDate(1 - first.getDay());
  const days = Array.from({ length: 42 }, (_, i) => {
    const day = new Date(start);
    day.setDate(start.getDate() + i);
    return day;
  });

  return (
    <div className="grid grid-cols-7 border-t border-[#EDF3F3] text-[10px] dark:border-border">
      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
        <div key={day} className="border-b border-[#EDF3F3] px-1 py-1 text-center font-semibold text-[#8A99A8] dark:border-border dark:text-foreground-muted">{day}</div>
      ))}
      {days.map((day) => {
        const key = iso(day);
        const items = list.filter((item) => item.date === key);
        const outside = day.getMonth() !== first.getMonth();
        return (
          <div key={key} className={cn("min-h-[74px] border-b border-r border-[#F4F8F7] p-1 dark:border-border", outside && "bg-[#FBFDFC] dark:bg-surface-subtle/40")}>
            <span className={cn("text-[10px]", key === todayKey ? "font-bold text-[#0A9189] dark:text-[#C9E8B8]" : "text-[#8A99A8] dark:text-foreground-muted")}>
              {day.getDate()}
            </span>
            <div className="mt-0.5 space-y-0.5">
              {items.slice(0, 2).map((item) => (
                <button key={item.id} type="button" onClick={() => onOpen(item.id)}
                  className="block w-full truncate rounded bg-[#E7FBF8] px-1 py-[1px] text-left text-[9px] text-[#0A9189] hover:bg-[#D8F5EC] dark:bg-primary/25 dark:text-[#C9E8B8] dark:hover:bg-primary/30">
                  {formatTime(item.start)} {item.patientName.split(" ")[0]}
                </button>
              ))}
              {items.length > 2 && <span className="block text-[9px] text-[#8A99A8] dark:text-foreground-muted">+{items.length - 2} more</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------- follow-ups -- */

const STAGES = ["Recommended", "Awaiting Selection", "Ready to Book", "Booked", "Completed"] as const;

function FollowUpsView({ onOpen, initialStage }: { onOpen: (id: string) => void; initialStage?: string }) {
  const [stage, setStage] = useState<(typeof STAGES)[number] | "all">(STAGES.find((value) => value.toLowerCase().replace(/ /g, "_") === initialStage) ?? "all");
  const [booking, setBooking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [bookedId, setBookedId] = useState<string | null>(null);

  const followUpsState = useFollowUps({
    stage: stage === "all" ? undefined : stage.toLowerCase().replace(/ /g, "_"),
    limit: 100,
  });
  const rows = followUpsState.data?.followUps ?? [];
  const counts = followUpsState.data?.counts;
  const target = rows.find((item) => item.id === booking);

  const confirmBooking = async () => {
    if (!target?.proposal) return;
    setBusy(true);
    setFailure(null);
    try {
      const { appointment } = await staffApi.bookFollowUpProposal(target.proposal.id);
      setBookedId(appointment.id);
      window.dispatchEvent(new Event("medora:appointments-changed"));
      await followUpsState.reload();
    } catch (err) {
      setFailure(err instanceof ApiError ? err.message : "The proposal could not be booked.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className={cn(CARD, "overflow-hidden")}>
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF3F3] p-3 dark:border-border">
          <div>
            <h2 className="text-[14px] font-semibold text-[#0F2D4A] dark:text-foreground">Follow-ups</h2>
            <p className="text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">
              Doctor-approved recommendations. Staff can book a selected proposal, not create one.
            </p>
          </div>
        </header>

        <div className="-mx-0 flex gap-1 overflow-x-auto px-3 py-2">
          {(["all", ...STAGES] as const).map((item) => (
            <button key={item} type="button" onClick={() => setStage(item)} aria-pressed={stage === item}
              className={cn("shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium transition",
                stage === item ? "bg-[#DBEAFE] text-[#1D4ED8] dark:bg-[#293F60] dark:text-[#BFDBFE]"
                  : "text-[#5B6B7C] hover:bg-surface-hover dark:text-foreground-secondary")}>
              {item === "all" ? "All" : item}
            </button>
          ))}
        </div>

        {followUpsState.status === "error" ? (
          <p role="alert" className="px-3 py-6 text-center text-[11.5px] text-[#9B2C3A] dark:text-[#FFC9D1]">
            {followUpsState.error ?? "Follow-ups could not be loaded."}
          </p>
        ) : followUpsState.status === "loading" ? (
          <p className="px-3 py-6 text-center text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">Loading follow-ups…</p>
        ) : rows.length === 0 ? (
          <p className="px-3 py-8 text-center text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
            No follow-ups in this stage. Rows appear only once the clinical chain produces them.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left">
              <thead>
                <tr className="text-[10px] uppercase tracking-[0.08em] text-[#5B6B7C] dark:text-foreground-muted">
                  {["Patient", "Doctor", "Recommended", "Proposal", "Status", "Actions"].map((heading) => (
                    <th key={heading} className="whitespace-nowrap bg-[#F0FBF8] px-4 py-3.5 font-semibold first:rounded-tl-2xl last:rounded-tr-2xl dark:bg-surface-muted">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((followUp) => (
                  <tr key={followUp.id} className="border-b border-[#F1F6F5] text-[11.5px] last:border-0 dark:border-border">
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-1.5">
                        <Initials name={followUp.patientName} size={24} />
                        <span className="text-[#0F2D4A] dark:text-foreground">{followUp.patientName}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">{followUp.doctorName}</td>
                    <td className="px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">{followUp.interval} · {formatDate(followUp.dueDate)}</td>
                    <td className="px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">
                      {followUp.proposal ? `${formatDate(followUp.proposal.date)} ${followUp.proposal.time}` : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-[#F1F5F4] px-2 py-[3px] text-[10px] font-semibold text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary">
                        {followUp.stage}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {followUp.proposal?.status === "selected" ? (
                        <button type="button" onClick={() => { setBooking(followUp.id); setBookedId(null); setFailure(null); }}
                          className="text-[11px] font-semibold text-[#0A9189] hover:underline dark:text-[#C9E8B8]">
                          Book
                        </button>
                      ) : (
                        <span className="text-[10.5px] text-[#B9C6C3] dark:text-foreground-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        open={!!booking}
        onClose={() => setBooking(null)}
        title="Confirm Follow-up Booking"
        width={480}
        footer={bookedId ? (
          <PrimaryBtn onClick={() => { const id = bookedId; setBooking(null); onOpen(id); }}>View Appointment</PrimaryBtn>
        ) : (
          <><GhostBtn onClick={() => setBooking(null)}>Cancel</GhostBtn><PrimaryBtn disabled={busy} onClick={() => void confirmBooking()}>{busy ? "Booking…" : "Confirm Booking"}</PrimaryBtn></>
        )}
      >
        {target && (
          <>
            <dl className="divide-y divide-[#EDF4F2] rounded-xl border border-[#EDF4F2] px-3 dark:divide-border dark:border-border">
              {[
                ["Patient", target.patientName],
                ["Recommending doctor", target.doctorName],
                ["Recommendation", `${target.interval} · due ${formatDate(target.dueDate)}`],
                ["Patient proposal", target.proposal ? `${formatDate(target.proposal.date)} at ${target.proposal.time}` : "—"],
                ["Proposal expires", target.proposal ? formatDate(target.proposal.expiresAt) : "—"],
              ].map(([key, value]) => (
                <div key={key} className="flex justify-between gap-4 py-2 text-[11.5px]">
                  <dt className="text-[#5B6B7C] dark:text-foreground-secondary">{key}</dt>
                  <dd className="text-right font-medium text-[#0F2D4A] dark:text-foreground">{value}</dd>
                </div>
              ))}
            </dl>
            {failure && <p role="alert" className="mt-2 rounded-lg bg-[#FDECEF] px-2.5 py-2 text-[11px] text-[#9B2C3A] dark:bg-[#E5484D]/15 dark:text-[#FFC9D1]">{failure}</p>}
            {bookedId && <p className="mt-2 rounded-lg bg-[#E7FBF8] px-2.5 py-2 text-[11px] text-[#047857] dark:bg-[#9FE3B8]/15 dark:text-[#9FE3B8]">Follow-up booked. The slot was revalidated on the server.</p>}
            <p className="mt-2 text-[10px] text-[#8A99A8] dark:text-foreground-muted">
              A proposal is not a confirmed appointment — the backend revalidates availability on booking.
              {counts ? ` ${counts.readyToBook} in “Ready to Book”.` : ""}
            </p>
          </>
        )}
      </Modal>
    </>
  );
}

export { CalendarDays, Plus };
