"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Bell,
  CalendarDays,
  Check,
  ChevronRight,
  Loader2,
  Menu,
  RefreshCw,
  Search,
  Stethoscope,
  Users,
} from "lucide-react";
import { formatPersonName } from "@/lib/format";
import { useAuth } from "@/lib/auth-context";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { AccountMenu } from "@/components/ui/AccountMenu";
import { Popover } from "@/components/ui/Popover";
import { cn } from "@/lib/cn";
import { notificationApi, type PatientNotification } from "@/lib/api/patient";
import {
  staffApi,
  type ApiAppointment,
  type ApiDoctor,
  type ApiPatient,
} from "@/lib/api/staff";
import { useDebouncedValue } from "@/lib/receptionist/hooks";
import { formatRelative } from "@/lib/receptionist/types";

type SearchResults = {
  patients: ApiPatient[];
  doctors: ApiDoctor[];
  appointments: ApiAppointment[];
};

type SearchState =
  | { status: "idle"; results: null; error: null }
  | { status: "loading"; results: SearchResults | null; error: null }
  | { status: "ready"; results: SearchResults; error: string | null }
  | { status: "error"; results: SearchResults | null; error: string };

export function ReceptionistTopbar({ onMenu }: { onMenu: () => void }) {
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchNonce, setSearchNonce] = useState(0);
  const [searchState, setSearchState] = useState<SearchState>({
    status: "idle",
    results: null,
    error: null,
  });
  const [bellOpen, setBellOpen] = useState(false);
  const [notifications, setNotifications] = useState<PatientNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);
  const [markingId, setMarkingId] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const searchGeneration = useRef(0);

  const { user, logout } = useAuth();
  const router = useRouter();
  const debouncedQuery = useDebouncedValue(query, 300);

  const displayName = formatPersonName(user?.full_name) || "Front Desk";
  const roleLabel = "Receptionist";

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
        if (query.trim().length >= 2) setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [query]);

  const loadNotifications = useCallback(async (quiet = false) => {
    if (!quiet) setNotificationsLoading(true);
    setNotificationsError(null);
    try {
      const [count, list] = await Promise.all([
        notificationApi.unreadCount(),
        notificationApi.list({ unread: true, limit: 8 }),
      ]);
      setUnreadCount(count.unreadCount);
      setNotifications(list.notifications);
    } catch {
      setNotificationsError("Notifications could not be loaded.");
    } finally {
      if (!quiet) setNotificationsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
    const timer = window.setInterval(() => void loadNotifications(true), 30_000);
    const onFocus = () => void loadNotifications(true);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void loadNotifications(true);
    };
    const onChanged = () => void loadNotifications(true);

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("medora:appointments-changed", onChanged);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("medora:appointments-changed", onChanged);
    };
  }, [loadNotifications]);

  useEffect(() => {
    const term = debouncedQuery.trim();

    if (term.length < 2) {
      searchGeneration.current += 1;
      setSearchState({ status: "idle", results: null, error: null });
      setSearchOpen(false);
      return;
    }

    const generation = ++searchGeneration.current;
    setSearchState({ status: "loading", results: null, error: null });
    setSearchOpen(true);

    (async () => {
      const [patients, doctors, appointments] = await Promise.allSettled([
        staffApi.listPatients({ q: term, limit: 5 }),
        staffApi.listDoctors({ search: term }),
        staffApi.listAppointments({ patient: term, limit: 5 }),
      ]);

      if (generation !== searchGeneration.current) return;

      const failures = [patients, doctors, appointments].filter(
        (result) => result.status === "rejected",
      );
      if (failures.length === 3) {
        setSearchState({
          status: "error",
          results: null,
          error: "Search is unavailable right now. Try again.",
        });
        return;
      }

      const results: SearchResults = {
        patients: patients.status === "fulfilled" ? patients.value.patients : [],
        doctors:
          doctors.status === "fulfilled"
            ? doctors.value.doctors.slice(0, 5)
            : [],
        appointments:
          appointments.status === "fulfilled" ? appointments.value.appointments : [],
      };
      setSearchState({ status: "ready", results, error: failures.length ? "Some search results could not be loaded. Retry for the complete results." : null });
    })();
  }, [debouncedQuery, searchNonce]);

  const closeSearch = () => {
    setSearchOpen(false);
    setQuery("");
    setSearchState({ status: "idle", results: null, error: null });
  };

  const go = (href: string) => {
    closeSearch();
    router.push(href);
  };

  const openNotification = async (notification: PatientNotification) => {
    setMarkingId(notification.id);
    try {
      await notificationApi.markRead(notification.id);
      setNotifications((current) => current.filter((item) => item.id !== notification.id));
      setUnreadCount((current) => Math.max(0, current - 1));
    } catch {
      // Navigation is still useful even if the read receipt failed.
    } finally {
      setMarkingId(null);
    }

    if (notification.relatedEntityType === "appointment_scheduling_result" && notification.relatedEntityId) {
      setBellOpen(false);
      router.push(`/receptionist/appointments?tab=ai-scheduling&proposal=${encodeURIComponent(notification.relatedEntityId)}`);
    } else if (
      notification.relatedEntityType === "appointment" &&
      notification.relatedEntityId
    ) {
      setBellOpen(false);
      router.push(`/receptionist/appointments/${notification.relatedEntityId}`);
    }
  };

  const results = searchState.results;
  const totalResults = results
    ? results.patients.length + results.doctors.length + results.appointments.length
    : 0;

  return (
    <header className="sticky top-3 z-30 mx-3 mt-3 flex h-[58px] items-center gap-2 rounded-2xl border border-[#E6EFEE] bg-topbar px-3 shadow-[0_10px_30px_-24px_rgba(15,45,74,0.35)] dark:border-border dark:shadow-theme sm:gap-3 sm:px-4 lg:mx-4">
      <button
        type="button"
        onClick={onMenu}
        aria-label="Open menu"
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink-secondary transition hover:bg-surface-hover lg:hidden"
      >
        <Menu size={20} />
      </button>

      <div className="relative min-w-0 flex-1 xl:max-w-[560px]">
        <Search size={16} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted" />
        <input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onFocus={() => {
            if (query.trim().length >= 2) setSearchOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") closeSearch();
            if (event.key === "Enter" && results) {
              const firstPatient = results.patients[0];
              const firstAppointment = results.appointments[0];
              const firstDoctor = results.doctors[0];
              if (firstPatient) go(`/receptionist/patients/${firstPatient.id}`);
              else if (firstAppointment) go(`/receptionist/appointments/${firstAppointment.id}`);
              else if (firstDoctor) go(`/receptionist/appointments?doctor=${firstDoctor.id}`);
            }
          }}
          placeholder="Search for patients, doctors, or appointments..."
          aria-label="Search for patients, doctors, or appointments"
          className="h-10 w-full rounded-full border border-[#E8EFEF] bg-[#F7FAFA] pl-10 pr-12 text-[12px] text-foreground outline-none transition placeholder:text-[#9AA9B8] focus:border-primary/40 focus:bg-surface focus:ring-4 focus:ring-primary/10 dark:border-input-border dark:bg-input-background dark:text-foreground dark:placeholder:text-input-placeholder dark:focus:border-primary/60 dark:focus:bg-surface"
        />
        <kbd
          aria-hidden
          className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded-md border border-[#E5ECEC] bg-surface px-1.5 py-0.5 text-[11.5px] font-medium text-[#8A99A8] dark:border-border dark:text-foreground-muted sm:inline-flex"
        >
          ⌘ K
        </kbd>

        <Popover
          open={searchOpen && query.trim().length >= 2}
          onClose={() => setSearchOpen(false)}
          anchorRef={searchRef}
          align="start"
          role="dialog"
          ariaLabel="Search results"
          width={360}
          estimatedHeight={360}
          className="p-1.5"
        >
          <div className="flex items-center justify-between px-2 pb-1.5 pt-1">
            <p className="text-[12.5px] font-semibold text-foreground">Search results</p>
            <span className="text-[10px] text-foreground-muted">
              {searchState.status === "loading" ? "Searching…" : `${totalResults} found`}
            </span>
          </div>
          <div aria-hidden className="mx-2 mb-1 h-px bg-[var(--menu-border)]" />
          {searchState.status === "ready" && searchState.error && <div role="status" className="px-3 py-2 text-xs text-foreground-secondary">{searchState.error} <button type="button" className="font-semibold underline" onClick={() => setSearchNonce((value) => value + 1)}>Retry</button></div>}

          {searchState.status === "loading" ? (
            <div className="flex items-center justify-center gap-2 px-3 py-7 text-[11.5px] text-foreground-secondary">
              <Loader2 size={14} className="animate-spin" aria-hidden />
              Searching patients, doctors and appointments…
            </div>
          ) : searchState.status === "error" ? (
            <div className="px-3 py-4">
              <p className="flex items-start gap-2 text-[11.5px] text-[#A11D27] dark:text-[#FFD5DA]">
                <AlertCircle size={14} className="mt-[1px] shrink-0" aria-hidden />
                {searchState.error}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchState({ status: "idle", results: null, error: null });
                  setSearchNonce((value) => value + 1);
                }}
                className="mt-2 inline-flex h-7 items-center gap-1 rounded-full border border-border px-2.5 text-[10.5px] font-semibold text-foreground-secondary hover:bg-surface-hover"
              >
                <RefreshCw size={11} aria-hidden /> Retry
              </button>
            </div>
          ) : totalResults === 0 ? (
            <p className="px-3 py-7 text-center text-[11.5px] text-foreground-secondary">
              {searchState.error ? "No results from the available searches." : `No patients, doctors or appointments match “${query.trim()}”.`}
            </p>
          ) : (
            <div className="max-h-[330px] overflow-y-auto">
              {results && results.patients.length > 0 ? (
                <SearchGroup label="Patients" icon={Users}>
                  {results.patients.map((patient) => (
                    <SearchRow
                      key={patient.id}
                      title={patient.fullName}
                      subtitle={[patient.patientCode, patient.phone].filter(Boolean).join(" · ") || patient.email}
                      onClick={() => go(`/receptionist/patients/${patient.id}`)}
                    />
                  ))}
                </SearchGroup>
              ) : null}

              {results && results.doctors.length > 0 ? (
                <SearchGroup label="Doctors" icon={Stethoscope}>
                  {results.doctors.map((doctor) => (
                    <SearchRow
                      key={doctor.id}
                      title={doctor.name}
                      subtitle={[doctor.specialty, doctor.department].filter(Boolean).join(" · ")}
                      onClick={() => go(`/receptionist/appointments?doctor=${doctor.id}`)}
                    />
                  ))}
                </SearchGroup>
              ) : null}

              {results && results.appointments.length > 0 ? (
                <SearchGroup label="Appointments" icon={CalendarDays}>
                  {results.appointments.map((appointment) => (
                    <SearchRow
                      key={appointment.id}
                      title={appointment.patientName || appointment.reference}
                      subtitle={`${appointment.reference} · ${appointment.statusLabel}`}
                      onClick={() => go(`/receptionist/appointments/${appointment.id}`)}
                    />
                  ))}
                </SearchGroup>
              ) : null}
            </div>
          )}
        </Popover>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
        <ThemeToggle size="sm" />

        <button
          ref={bellRef}
          type="button"
          onClick={() => {
            setBellOpen((value) => !value);
            if (!bellOpen) void loadNotifications(true);
          }}
          aria-label={
            unreadCount > 0
              ? `Notifications, ${unreadCount} unread`
              : "Notifications"
          }
          aria-haspopup="dialog"
          aria-expanded={bellOpen}
          className="relative grid h-9 w-9 place-items-center rounded-full text-ink-secondary transition hover:bg-surface-hover hover:text-foreground"
        >
          <Bell size={18} />
          {unreadCount > 0 ? (
            <span className="absolute -right-0.5 -top-0.5 grid min-h-[16px] min-w-[16px] place-items-center rounded-full bg-[#E5484D] px-1 text-[9px] font-bold leading-none text-white">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          ) : null}
        </button>

        <Popover
          open={bellOpen}
          onClose={() => setBellOpen(false)}
          anchorRef={bellRef}
          align="end"
          role="dialog"
          ariaLabel="Notifications"
          width={340}
          estimatedHeight={260}
          className="p-1.5"
        >
          <div className="flex items-center justify-between px-2 pb-1.5 pt-1">
            <p className="text-[13px] font-semibold text-foreground">Notifications</p>
            {unreadCount > 0 ? (
              <span className="rounded-full bg-[#EAF6F3] px-2 py-0.5 text-[10px] font-semibold text-[#0F5B50] dark:bg-primary/15 dark:text-primary-dark">
                {unreadCount} unread
              </span>
            ) : null}
          </div>
          <div aria-hidden className="mx-2 mb-1 h-px bg-[var(--menu-border)]" />

          {notificationsLoading && notifications.length === 0 ? (
            <div className="flex items-center justify-center gap-2 px-3 py-7 text-[11.5px] text-foreground-secondary">
              <Loader2 size={14} className="animate-spin" aria-hidden />
              Loading notifications…
            </div>
          ) : notificationsError ? (
            <div className="px-3 py-4">
              <p className="flex items-start gap-2 text-[11.5px] text-[#A11D27] dark:text-[#FFD5DA]">
                <AlertCircle size={14} className="mt-[1px] shrink-0" aria-hidden />
                {notificationsError}
              </p>
              <button
                type="button"
                onClick={() => void loadNotifications()}
                className="mt-2 inline-flex h-7 items-center gap-1 rounded-full border border-border px-2.5 text-[10.5px] font-semibold text-foreground-secondary hover:bg-surface-hover"
              >
                <RefreshCw size={11} aria-hidden /> Retry
              </button>
            </div>
          ) : notifications.length === 0 ? (
            <div className="px-3 py-7 text-center">
              <Check size={18} className="mx-auto text-[#0A9189] dark:text-primary-dark" aria-hidden />
              <p className="mt-1.5 text-[11.5px] font-medium text-foreground">You&apos;re all caught up.</p>
              <p className="mt-0.5 text-[10.5px] text-foreground-secondary">
                New appointment requests and changes will appear here.
              </p>
            </div>
          ) : (
            <ul className="max-h-[320px] overflow-y-auto">
              {notifications.map((notification) => (
                <li key={notification.id}>
                  <button
                    type="button"
                    onClick={() => void openNotification(notification)}
                    disabled={markingId === notification.id}
                    className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-surface-hover disabled:opacity-60"
                  >
                    <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#EAF6F3] text-[#0A9189] dark:bg-primary/15 dark:text-primary-dark">
                      {notification.icon === "user" ? (
                        <Users size={13} aria-hidden />
                      ) : notification.icon === "file" ? (
                        <CalendarDays size={13} aria-hidden />
                      ) : (
                        <CalendarDays size={13} aria-hidden />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11.5px] font-semibold text-foreground">
                        {notification.title}
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-[10.5px] leading-snug text-foreground-secondary">
                        {notification.body}
                      </span>
                      <span className="mt-0.5 block text-[9.5px] text-foreground-muted">
                        {formatRelative(notification.createdAt ?? notification.time)}
                      </span>
                    </span>
                    {markingId === notification.id ? (
                      <Loader2 size={12} className="mt-1 animate-spin text-foreground-muted" aria-hidden />
                    ) : (
                      <ChevronRight size={12} className="mt-1 shrink-0 text-foreground-muted" aria-hidden />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Popover>

        <AccountMenu
          name={displayName}
          subtitle={roleLabel}
          hideIdentityOnMobile
          hideChevronOnMobile
          onProfile={() => router.push("/receptionist/profile")}
          onSettings={() => router.push("/receptionist/settings")}
          onSignOut={() => {
            void logout();
          }}
        />
      </div>
    </header>
  );
}

function SearchGroup({
  label,
  icon: Icon,
  children,
}: {
  label: string;
  icon: typeof Users;
  children: React.ReactNode;
}) {
  return (
    <section className="py-1">
      <p className="flex items-center gap-1.5 px-2 pb-1 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-foreground-muted">
        <Icon size={11} aria-hidden />
        {label}
      </p>
      {children}
    </section>
  );
}

function SearchRow({
  title,
  subtitle,
  onClick,
}: {
  title: string;
  subtitle: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition",
        "hover:bg-surface-hover",
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[11.5px] font-medium text-foreground">{title}</span>
        <span className="block truncate text-[10px] text-foreground-secondary">{subtitle}</span>
      </span>
      <ChevronRight size={12} className="shrink-0 text-foreground-muted" aria-hidden />
    </button>
  );
}
