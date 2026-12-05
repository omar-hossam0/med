"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Eye, List, Plus, Search } from "lucide-react";
import { SelectField } from "@/components/ui/SelectField";
import { cn } from "@/lib/cn";
import {
  APPOINTMENTS,
  DOCTORS,
  FOLLOW_UPS,
  PATIENTS,
  TODAY,
  VISIT_TYPES,
  addPreviewPatient,
  doctorOf,
  formatDate,
  formatTime,
  iso,
  patientOf,
  type AppointmentStatus,
  type PreviewAppointment,
  type PreviewPatient,
} from "@/lib/receptionist/appointments-preview-data";
import { RegisterPatientWizard } from "@/components/receptionist/patients/RegisterPatientWizard";
import { BookingWizard } from "./BookingWizard";
import { ActionsMenu, CARD, EmptyState, GhostBtn, Initials, Modal, PrimaryBtn, Segmented, StatusPill } from "./ui";

type Tab = "all" | "today" | "upcoming" | "followups" | "pending" | "queue";
type View = "list" | "calendar";
type Range = "day" | "week" | "month";

const QUEUE_STATUSES: AppointmentStatus[] = ["Checked In", "Waiting", "In Consultation"];

export function AppointmentsModule({
  onOpen,
  initialPatientId,
  initialTab,
}: {
  onOpen: (id: string) => void;
  /** Resolved from `?patient=` — opens the wizard with this patient already selected. */
  initialPatientId?: string;
  /** Resolved from `?tab=` — deep links from the Overview quick actions. */
  initialTab?: Tab;
}) {
  const [tab, setTab] = useState<Tab>(initialTab ?? "all");
  const [view, setView] = useState<View>("list");
  const [query, setQuery] = useState("");
  const [doctor, setDoctor] = useState("");
  const [status, setStatus] = useState("");
  const [visitType, setVisitType] = useState("");
  const [wizard, setWizard] = useState(Boolean(initialPatientId));
  const [registerOpen, setRegisterOpen] = useState(false);
  const [newPatient, setNewPatient] = useState<PreviewPatient | null>(null);

  // Respect the receptionist's saved default view (Settings → Front Desk Defaults).
  useEffect(() => {
    try {
      if (window.localStorage.getItem("medora_reception_view") === "calendar") {
        setView("calendar");
      }
    } catch {
      // localStorage can be unavailable in private/embedded contexts.
    }
  }, []);

  const preselected = useMemo(() => {
    if (newPatient) return newPatient;
    if (!initialPatientId) return null;
    return patientOf(initialPatientId) ?? null;
  }, [initialPatientId, newPatient]);

  const counts = {
    all: APPOINTMENTS.length,
    today: APPOINTMENTS.filter((a) => a.date === TODAY).length,
    upcoming: APPOINTMENTS.filter((a) => a.date > TODAY).length,
    followups: FOLLOW_UPS.filter((f) => f.stage === "Ready to Book").length,
    pending: APPOINTMENTS.filter((a) => a.status === "Requested").length,
    queue: APPOINTMENTS.filter((a) => a.date === TODAY && QUEUE_STATUSES.includes(a.status)).length,
  };

  const rows = useMemo(() => {
    let list = [...APPOINTMENTS];
    if (tab === "today") list = list.filter((a) => a.date === TODAY);
    if (tab === "upcoming") list = list.filter((a) => a.date > TODAY);
    if (tab === "pending") list = list.filter((a) => a.status === "Requested");
    if (tab === "queue") {
      list = list.filter((a) => a.date === TODAY && QUEUE_STATUSES.includes(a.status));
    }
    if (doctor) list = list.filter((a) => a.doctorId === doctor);
    if (status) list = list.filter((a) => a.status === status);
    if (visitType) list = list.filter((a) => a.visitType === visitType);
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter((a) => {
        const p = patientOf(a.patientId);
        return `${p?.name} ${doctorOf(a.doctorId)?.name}`.toLowerCase().includes(q);
      });
    }
    return list.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  }, [tab, doctor, status, visitType, query]);

  const TABS: { id: Tab; label: string; count: number }[] = [
    { id: "all", label: "All Appointments", count: counts.all },
    { id: "today", label: "Today", count: counts.today },
    { id: "upcoming", label: "Upcoming", count: counts.upcoming },
    { id: "followups", label: "Follow-ups", count: counts.followups },
    { id: "pending", label: "Pending Requests", count: counts.pending },
    { id: "queue", label: "Waiting Queue", count: counts.queue },
  ];

  const rowActions = (a: PreviewAppointment) => {
    const items: { label: string; onClick: () => void; danger?: boolean }[] = [
      { label: "View Details", onClick: () => onOpen(a.id) },
    ];
    if (a.status === "Requested") items.push({ label: "Confirm Appointment", onClick: () => onOpen(a.id) });
    if (a.status === "Scheduled") items.push({ label: "Check In", onClick: () => onOpen(a.id) });
    if (["Scheduled", "Requested", "Rescheduled"].includes(a.status)) items.push({ label: "Reschedule", onClick: () => onOpen(a.id) });
    if (a.status === "Scheduled") items.push({ label: "Mark as No-show", onClick: () => onOpen(a.id), danger: true });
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
              ? "Today's checked-in patients and ongoing visits. Queue data is currently a preview."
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
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => { setTab(t.id); if (t.id === "followups") setView("list"); }}
              aria-pressed={tab === t.id}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-medium transition",
                tab === t.id
                  ? "bg-[#DBEAFE] text-[#1D4ED8] dark:bg-[#293F60] dark:text-[#BFDBFE]"
                  : "text-[#5B6B7C] hover:bg-surface-hover dark:text-foreground-secondary",
              )}
            >
              {t.label}
              <span className={cn("rounded-full px-1.5 text-[10px] font-semibold",
                tab === t.id ? "bg-white/70 text-[#1D4ED8] dark:bg-[#3A5673] dark:text-white" : "bg-[#F1F5F4] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-muted")}>
                {t.count}
              </span>
            </button>
          ))}
        </div>

        {tab !== "followups" && (
          <Segmented
            value={view}
            onChange={setView}
            options={[{ value: "list", label: "List" }, { value: "calendar", label: "Calendar" }]}
          />
        )}
      </div>

      {tab === "followups" ? (
        <FollowUpsView onOpen={onOpen} />
      ) : view === "calendar" ? (
        <CalendarView onOpen={onOpen} />
      ) : (
        <>
          <div className={cn(CARD, "mb-3 flex flex-wrap items-center gap-2 p-2.5")}>
            <div className="relative min-w-[180px] flex-1">
              <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8A99A8]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search patient or doctor"
                aria-label="Search appointments"
                className="h-9 w-full rounded-full border border-[#E8EFEF] bg-[#F7FAFA] pl-9 pr-3 text-[12px] outline-none focus:border-primary/40 focus:bg-surface dark:border-input-border dark:bg-input-background dark:text-foreground"
              />
            </div>
            <div className="w-[150px]">
              <SelectField id="f-doctor" label="" placeholder="All doctors" value={doctor} onChange={setDoctor}
                options={[{ value: "", label: "All doctors" }, ...DOCTORS.map((d) => ({ value: d.id, label: d.name }))]} />
            </div>
            <div className="w-[140px]">
              <SelectField id="f-status" label="" placeholder="All statuses" value={status} onChange={setStatus}
                options={[{ value: "", label: "All statuses" }, ...["Requested", "Scheduled", "Checked In", "Waiting", "In Consultation", "Completed", "No-show"].map((s) => ({ value: s, label: s }))]} />
            </div>
            <div className="w-[150px]">
              <SelectField id="f-visit" label="" placeholder="All visit types" value={visitType} onChange={setVisitType}
                options={[{ value: "", label: "All visit types" }, ...VISIT_TYPES.map((v) => ({ value: v, label: v }))]} />
            </div>
            <GhostBtn onClick={() => { setQuery(""); setDoctor(""); setStatus(""); setVisitType(""); }}>Reset</GhostBtn>
          </div>

          <section className={cn(CARD, "overflow-hidden")}>
            {rows.length === 0 ? (
              <EmptyState title="No appointments match these filters" body="Try clearing a filter or searching for a different patient." />
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[640px] border-collapse text-left">
                    <thead>
                      <tr className="text-[10px] uppercase tracking-[0.08em] text-[#5B6B7C] dark:text-foreground-muted">
                        {["Time", "Patient", "Doctor", "Visit Type", "Status", "Actions"].map((h) => (
                          <th
                            key={h}
                            className="whitespace-nowrap bg-[#F0FBF8] px-4 py-3.5 font-semibold first:rounded-tl-2xl last:rounded-tr-2xl dark:bg-surface-muted"
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((a) => {
                        const p = patientOf(a.patientId)!;
                        return (
                          <tr key={a.id} className="border-b border-[#F1F6F5] text-[11.5px] last:border-0 hover:bg-[#FAFEFD] dark:border-border dark:hover:bg-surface-hover">
                            <td className="whitespace-nowrap px-4 py-3 font-medium text-[#0F2D4A] dark:text-foreground">
                              {formatTime(a.start)}
                              <span className="ml-1 text-[9.5px] text-[#8A99A8] dark:text-foreground-muted">{formatDate(a.date)}</span>
                            </td>
                            <td className="px-4 py-3">
                              <span className="flex items-center gap-1.5">
                                <Initials name={p.name} size={24} />
                                <span className="truncate text-[#0F2D4A] dark:text-foreground">{p.name}</span>
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">{doctorOf(a.doctorId)?.name}</td>
                            <td className="whitespace-nowrap px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">{a.visitType}</td>
                            <td className="px-4 py-3"><StatusPill status={a.status} /></td>
                            <td className="px-4 py-3">
                              <span className="flex items-center gap-1">
                                <button type="button" onClick={() => onOpen(a.id)} aria-label={`View ${p.name}`}
                                  className="grid h-7 w-7 place-items-center rounded-lg text-[#5B6B7C] transition hover:bg-surface-hover dark:text-foreground-secondary">
                                  <Eye size={14} />
                                </button>
                                <ActionsMenu items={rowActions(a)} />
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <ul className="divide-y divide-[#F1F6F5] md:hidden dark:divide-border">
                  {rows.map((a) => {
                    const p = patientOf(a.patientId)!;
                    return (
                      <li key={a.id} className="p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <Initials name={p.name} size={30} />
                            <div className="min-w-0">
                              <p className="truncate text-[12px] font-medium text-[#0F2D4A] dark:text-foreground">{p.name}</p>
                              <p className="truncate text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                                {formatTime(a.start)} · {doctorOf(a.doctorId)?.name}
                              </p>
                            </div>
                          </div>
                          <StatusPill status={a.status} />
                        </div>
                        <div className="mt-2 flex items-center justify-between">
                          <span className="text-[10.5px] text-[#8A99A8] dark:text-foreground-muted">{a.visitType} · {formatDate(a.date)}</span>
                          <button type="button" onClick={() => onOpen(a.id)} className="text-[11px] font-medium text-[#0A9189] dark:text-[#C9E8B8]">
                            View details
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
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

      {/* Screen 04 reused from the Patients module — returns to the booking
          flow with the newly registered patient already selected. */}
      <RegisterPatientWizard
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        mode="booking"
        onCancel={() => setRegisterOpen(false)}
        onComplete={(p) => {
          const mapped: PreviewPatient = {
            id: p.id,
            name: p.name,
            phone: p.phone,
            email: p.email,
            age: new Date().getFullYear() - Number(p.dateOfBirth.slice(0, 4)),
            gender: p.gender,
          };
          setNewPatient(mapped);
          addPreviewPatient(mapped);
          setRegisterOpen(false);
          setWizard(true);
        }}
      />
    </div>
  );
}

/* --------------------------------------------------------------- calendar -- */

const HOURS = Array.from({ length: 9 }, (_, i) => 9 + i);
/** One hour of the grid. 88px keeps a 30-minute event tall enough for two lines. */
const HOUR_H = 88;
const DAY_START = 9 * 60;
const toMin = (t: string) => Number(t.split(":")[0]) * 60 + Number(t.split(":")[1]);

/** Event colour carries the appointment state; the doctor is a text label. */
const EVENT_SKIN: Record<string, string> = {
  // Light: pastel surfaces with dark ink and a coloured left edge. Dark: stronger pastels with dark ink.
  Scheduled: "bg-[#A9CBF5] text-[#1E3A8A] border-l-[3px] border-[#2563EB] hover:bg-[#93BCF2] dark:bg-[#3B6EF6]/25 dark:text-[#BFDBFE] dark:border-[#60A5FA]/60 dark:hover:bg-[#3B6EF6]/35",
  Requested: "bg-[#F6D477] text-[#78350F] border-l-[3px] border-[#B45309] hover:bg-[#F2C95C] dark:bg-[#F59E0B]/20 dark:text-[#FCD34D] dark:border-[#F59E0B]/60 dark:hover:bg-[#F59E0B]/30",
  "Checked In": "bg-[#9FE5C8] text-[#064E3B] border-l-[3px] border-[#059669] hover:bg-[#85DDB8] dark:bg-[#9FE3B8]/15 dark:text-[#9FE3B8] dark:border-[#9FE3B8]/60 dark:hover:bg-[#9FE3B8]/25",
  Waiting: "bg-[#F6D477] text-[#78350F] border-l-[3px] border-[#B45309] hover:bg-[#F2C95C] dark:bg-[#F59E0B]/20 dark:text-[#FCD34D] dark:border-[#F59E0B]/60 dark:hover:bg-[#F59E0B]/30",
  "In Consultation": "bg-[#A9CBF5] text-[#1E3A8A] border-l-[3px] border-[#2563EB] hover:bg-[#93BCF2] dark:bg-[#3B6EF6]/25 dark:text-[#BFDBFE] dark:border-[#60A5FA]/60 dark:hover:bg-[#3B6EF6]/35",
  Completed: "bg-[#DCC1F4] text-[#581C87] border-l-[3px] border-[#9333EA] hover:bg-[#D0AEF1] dark:bg-[#A855F7]/20 dark:text-[#DDD6FE] dark:border-[#A855F7]/60 dark:hover:bg-[#A855F7]/30",
  Cancelled: "bg-[#F4B8C4] text-[#881337] border-l-[3px] border-[#E11D48] hover:bg-[#F0A3B3] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1] dark:border-[#FB7185]/60 dark:hover:bg-[#E5484D]/30",
  "No-show": "bg-[#F4B8C4] text-[#881337] border-l-[3px] border-[#E11D48] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1] dark:border-[#FB7185]/60",
  Rescheduled: "bg-[#CBD5E1] text-[#334155] border-l-[3px] border-[#64748B] dark:bg-[#64748B]/25 dark:text-[#E2E8F0] dark:border-[#94A3B8]/60",
};

function CalendarView({ onOpen }: { onOpen: (id: string) => void }) {
  const [range, setRange] = useState<Range>("week");
  const [anchor, setAnchor] = useState(new Date());
  const [doctor, setDoctor] = useState("");

  const list = doctor ? APPOINTMENTS.filter((a) => a.doctorId === doctor) : APPOINTMENTS;

  const startOfWeek = new Date(anchor);
  startOfWeek.setDate(anchor.getDate() - anchor.getDay());
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(startOfWeek);
    d.setDate(startOfWeek.getDate() + i);
    return d;
  });

  const shift = (n: number) => {
    const d = new Date(anchor);
    if (range === "day") d.setDate(d.getDate() + n);
    else if (range === "week") d.setDate(d.getDate() + n * 7);
    else d.setMonth(d.getMonth() + n);
    setAnchor(d);
  };

  const label =
    range === "day"
      ? anchor.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })
      : range === "week"
        ? `${week[0].toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${week[6].toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`
        : anchor.toLocaleDateString("en-US", { month: "long", year: "numeric" });

  return (
    <section className={cn(CARD, "overflow-hidden")}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF3F3] p-3 dark:border-border">
        <div>
          <h2 className="text-[14px] font-semibold text-[#0F2D4A] dark:text-foreground">Schedule</h2>
          <p className="text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">View and manage doctors&rsquo; schedules and appointments.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={range} onChange={setRange} options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }, { value: "month", label: "Month" }]} />
          <div className="w-[150px]">
            <SelectField id="cal-doctor" label="" placeholder="All doctors" value={doctor} onChange={setDoctor}
              options={[{ value: "", label: "All doctors" }, ...DOCTORS.map((d) => ({ value: d.id, label: d.name }))]} />
          </div>
        </div>
      </header>

      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <p className="text-[12px] font-medium text-[#0F2D4A] dark:text-foreground">{label}</p>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => shift(-1)} aria-label="Previous" className="grid h-7 w-7 place-items-center rounded-lg text-[#5B6B7C] hover:bg-surface-hover dark:text-foreground-secondary"><ChevronLeft size={15} /></button>
          <button type="button" onClick={() => setAnchor(new Date())} className="rounded-lg px-2 py-1 text-[11px] font-medium text-[#0A9189] hover:bg-[#F0FBF8] dark:hover:bg-surface-hover dark:text-[#C9E8B8]">Today</button>
          <button type="button" onClick={() => shift(1)} aria-label="Next" className="grid h-7 w-7 place-items-center rounded-lg text-[#5B6B7C] hover:bg-surface-hover dark:text-foreground-secondary"><ChevronRight size={15} /></button>
        </div>
      </div>

      {range === "month" ? (
        <MonthGrid anchor={anchor} list={list} onOpen={onOpen} />
      ) : range === "week" ? (
        <div className="max-h-[520px] overflow-auto">
          <div className="min-w-[720px]">
            <div className="sticky top-0 z-10 grid grid-cols-[56px_repeat(7,1fr)] border-b border-[#EDF3F3] bg-surface dark:border-border dark:bg-surface">
              <span />
              {week.map((d) => {
                const key = iso(d);
                const isToday = key === TODAY;
                return (
                  <div key={key} className={cn("px-1 py-1.5 text-center text-[10.5px]", isToday ? "text-[#0A9189] dark:text-[#C9E8B8]" : "text-[#5B6B7C] dark:text-foreground-secondary")}>
                    <span className="block font-semibold">{d.toLocaleDateString("en-US", { weekday: "short" })}</span>
                    <span className={cn("mt-0.5 inline-grid h-5 w-5 place-items-center rounded-full", isToday && "bg-[#0A9189] text-white dark:bg-primary dark:text-primary-foreground")}>
                      {d.getDate()}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="relative grid grid-cols-[56px_repeat(7,1fr)]">
              <div>
                {HOURS.map((h) => (
                  <div key={h} className="h-[88px] border-b border-[#F1F6F5] pr-1 text-right text-[10px] text-[#8A99A8] dark:border-border dark:text-foreground-muted">
                    {h > 12 ? h - 12 : h}{h >= 12 ? "pm" : "am"}
                  </div>
                ))}
              </div>
              {week.map((d) => {
                const key = iso(d);
                const dayItems = list.filter((a) => a.date === key);
                return (
                  <div key={key} className="relative border-l border-[#F4F8F7] dark:border-border">
                    {HOURS.map((h) => <div key={h} className="h-[88px] border-b border-[#F1F6F5] dark:border-border" />)}
                    {dayItems.map((a) => {
                      const top = ((toMin(a.start) - DAY_START) / 60) * HOUR_H;
                      const height = ((toMin(a.end) - toMin(a.start)) / 60) * HOUR_H - 3;
                      const compact = height < 46;
                      const skin = EVENT_SKIN[a.status] ?? EVENT_SKIN.Scheduled;
                      return (
                        <button key={a.id} type="button" onClick={() => onOpen(a.id)}
                          title={`${formatTime(a.start)} ${patientOf(a.patientId)?.name} · ${doctorOf(a.doctorId)?.name}`}
                          className={cn("absolute left-1 right-1 overflow-hidden rounded-[6px] px-1.5 py-0.5 text-left transition", skin)}
                          style={{ top: `${top}px`, height: `${height}px` }}>
                          {compact ? (
                            <span className="flex h-full items-center gap-1 truncate text-[10px] font-medium leading-none">
                              {formatTime(a.start).replace(" ", "")}
                              <span className="truncate">{patientOf(a.patientId)?.name}</span>
                            </span>
                          ) : (
                            <span className="flex h-full flex-col justify-center gap-0.5">
                              <span className="truncate text-[9.5px] font-semibold leading-none opacity-90">{formatTime(a.start)}</span>
                              <span className="truncate text-[11px] font-semibold leading-tight">{patientOf(a.patientId)?.name}</span>
                              {height > 70 && (
                                <span className="truncate text-[9.5px] leading-none opacity-80">{doctorOf(a.doctorId)?.name}</span>
                              )}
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
          {list.filter((a) => a.date === iso(anchor)).length === 0 ? (
            <li><EmptyState title="Nothing scheduled" body="No appointments on this day." /></li>
          ) : (
            list.filter((a) => a.date === iso(anchor)).map((a) => (
              <li key={a.id}>
                <button type="button" onClick={() => onOpen(a.id)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-[#FAFEFD] dark:hover:bg-surface-hover">
                  <span className="w-[64px] shrink-0 text-[11px] font-medium text-[#0F2D4A] dark:text-foreground">{formatTime(a.start)}</span>
                  <span className="min-w-0 flex-1 truncate text-[11.5px] text-[#0F2D4A] dark:text-foreground">{patientOf(a.patientId)?.name}</span>
                  <span className="hidden truncate text-[10.5px] text-[#5B6B7C] sm:block dark:text-foreground-secondary">{doctorOf(a.doctorId)?.name}</span>
                  <StatusPill status={a.status} />
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </section>
  );
}

function MonthGrid({ anchor, list, onOpen }: { anchor: Date; list: PreviewAppointment[]; onOpen: (id: string) => void }) {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = new Date(first);
  start.setDate(1 - first.getDay());
  const days = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });

  return (
    <div className="grid grid-cols-7 border-t border-[#EDF3F3] text-[10px] dark:border-border">
      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
        <div key={d} className="border-b border-[#EDF3F3] px-1 py-1 text-center font-semibold text-[#8A99A8] dark:border-border dark:text-foreground-muted">{d}</div>
      ))}
      {days.map((d) => {
        const key = iso(d);
        const items = list.filter((a) => a.date === key);
        const outside = d.getMonth() !== first.getMonth();
        return (
          <div key={key} className={cn("min-h-[74px] border-b border-r border-[#F4F8F7] p-1 dark:border-border", outside && "bg-[#FBFDFC] dark:bg-surface-subtle/40")}>
            <span className={cn("text-[10px]", key === TODAY ? "font-bold text-[#0A9189] dark:text-[#C9E8B8]" : "text-[#8A99A8] dark:text-foreground-muted")}>
              {d.getDate()}
            </span>
            <div className="mt-0.5 space-y-0.5">
              {items.slice(0, 2).map((a) => (
                <button key={a.id} type="button" onClick={() => onOpen(a.id)}
                  className="block w-full truncate rounded bg-[#E7FBF8] px-1 py-[1px] text-left text-[9px] text-[#0A9189] hover:bg-[#D8F5EC] dark:hover:bg-primary/30 dark:bg-primary/25 dark:text-[#C9E8B8]">
                  {formatTime(a.start)} {patientOf(a.patientId)?.name.split(" ")[0]}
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

/* -------------------------------------------------------------- follow-ups -- */

const STAGES = ["Recommended", "Awaiting Selection", "Ready to Book", "Booked", "Completed"] as const;

function FollowUpsView({ onOpen }: { onOpen: (id: string) => void }) {
  const [stage, setStage] = useState<(typeof STAGES)[number] | "all">("all");
  const [booking, setBooking] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const rows = FOLLOW_UPS.filter((f) => (stage === "all" ? true : f.stage === stage));
  const target = FOLLOW_UPS.find((f) => f.id === booking);

  return (
    <>
      <section className={cn(CARD, "overflow-hidden")}>
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF3F3] p-3 dark:border-border">
          <div>
            <h2 className="text-[14px] font-semibold text-[#0F2D4A] dark:text-foreground">Follow-ups</h2>
            <p className="text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">Review recommendations and book the next visit.</p>
          </div>
        </header>

        <div className="-mx-0 flex gap-1 overflow-x-auto px-3 py-2">
          {(["all", ...STAGES] as const).map((s) => (
            <button key={s} type="button" onClick={() => setStage(s)} aria-pressed={stage === s}
              className={cn("shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium transition",
                stage === s ? "bg-[#DBEAFE] text-[#1D4ED8] dark:bg-[#293F60] dark:text-[#BFDBFE]"
                  : "text-[#5B6B7C] hover:bg-surface-hover dark:text-foreground-secondary")}>
              {s === "all" ? "All" : s}
            </button>
          ))}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[640px] border-collapse text-left">
            <thead>
              <tr className="text-[10px] uppercase tracking-[0.08em] text-[#5B6B7C] dark:text-foreground-muted">
                {["Patient", "Doctor", "Recommended", "Proposal", "Status", "Actions"].map((h) => (
                  <th
                    key={h}
                    className="whitespace-nowrap bg-[#F0FBF8] px-4 py-3.5 font-semibold first:rounded-tl-2xl last:rounded-tr-2xl dark:bg-surface-muted"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => (
                <tr key={f.id} className="border-b border-[#F1F6F5] text-[11.5px] last:border-0 dark:border-border">
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-1.5">
                      <Initials name={patientOf(f.patientId)?.name ?? ""} size={24} />
                      <span className="text-[#0F2D4A] dark:text-foreground">{patientOf(f.patientId)?.name}</span>
                    </span>
                  </td>
                  <td className="px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">{doctorOf(f.doctorId)?.name}</td>
                  <td className="px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">{f.interval} · {formatDate(f.dueDate)}</td>
                  <td className="px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">
                    {f.proposal ? `${formatDate(f.proposal.date)} ${f.proposal.time}` : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-[#F1F5F4] px-2 py-[3px] text-[10px] font-semibold text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary">{f.stage}</span>
                  </td>
                  <td className="px-4 py-3">
                    {f.stage === "Ready to Book" ? (
                      <button type="button" onClick={() => { setBooking(f.id); setDone(false); }} className="text-[11px] font-semibold text-[#0A9189] hover:underline dark:text-[#C9E8B8]">Book</button>
                    ) : (
                      <span className="text-[10.5px] text-[#B9C6C3] dark:text-foreground-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ul className="divide-y divide-[#F1F6F5] md:hidden dark:divide-border">
          {rows.map((f) => (
            <li key={f.id} className="p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <Initials name={patientOf(f.patientId)?.name ?? ""} size={28} />
                  <span className="text-[12px] font-medium text-[#0F2D4A] dark:text-foreground">{patientOf(f.patientId)?.name}</span>
                </span>
                <span className="text-[10px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary">{f.stage}</span>
              </div>
              <p className="mt-1 text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                {doctorOf(f.doctorId)?.name} · {f.interval}
              </p>
              {f.stage === "Ready to Book" && (
                <button type="button" onClick={() => { setBooking(f.id); setDone(false); }} className="mt-1 text-[11px] font-semibold text-[#0A9189] dark:text-[#C9E8B8]">Book follow-up</button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <Modal open={!!booking} onClose={() => setBooking(null)} title="Confirm Follow-up Booking" width={480}
        footer={done ? <PrimaryBtn onClick={() => { setBooking(null); onOpen("a1"); }}>View Appointment</PrimaryBtn> :
          <><GhostBtn onClick={() => setBooking(null)}>Cancel</GhostBtn><PrimaryBtn onClick={() => setDone(true)}>Confirm Booking</PrimaryBtn></>}>
        {target && (
          <>
            <dl className="divide-y divide-[#EDF4F2] rounded-xl border border-[#EDF4F2] px-3 dark:divide-border dark:border-border">
              {[
                ["Patient", patientOf(target.patientId)?.name ?? "—"],
                ["Recommending doctor", doctorOf(target.doctorId)?.name ?? "—"],
                ["Recommendation", `${target.interval} · due ${formatDate(target.dueDate)}`],
                ["Patient proposal", target.proposal ? `${formatDate(target.proposal.date)} at ${target.proposal.time}` : "—"],
                ["Proposal expires", target.proposal ? formatDate(target.proposal.expiresAt) : "—"],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 py-2 text-[11.5px]">
                  <dt className="text-[#5B6B7C] dark:text-foreground-secondary">{k}</dt>
                  <dd className="text-right font-medium text-[#0F2D4A] dark:text-foreground">{v}</dd>
                </div>
              ))}
            </dl>
            {done && <p className="mt-2 rounded-lg bg-[#E7FBF8] px-2.5 py-2 text-[11px] text-[#047857] dark:bg-[#9FE3B8]/15 dark:text-[#9FE3B8]">Follow-up booked (preview only).</p>}
            <p className="mt-2 text-[10px] text-[#8A99A8] dark:text-foreground-muted">
              A proposal is not a confirmed appointment — the backend revalidates availability on booking.
            </p>
          </>
        )}
      </Modal>
    </>
  );
}

export { CalendarDays, List };
