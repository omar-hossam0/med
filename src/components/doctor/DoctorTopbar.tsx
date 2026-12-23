"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, CalendarDays, Check, FileText, Loader2, Menu, Search, UserRound } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { formatPersonName } from "@/lib/format";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { ProfilePictureDialog } from "@/components/ui/ProfilePictureDialog";
import { AccountMenu } from "@/components/ui/AccountMenu";
import { useDoctorWorkspace } from "@/components/doctor/DoctorWorkspace";
import { doctorApi, messageFor } from "@/lib/api/doctor";
import { notificationApi, type PatientNotification } from "@/lib/api/patient";
import { useVisibleInterval } from "@/lib/hooks/useVisibleInterval";
import { cn } from "@/lib/cn";

type SearchResult = {
  id: string;
  name: string;
  reference: string;
  age: number | null;
  gender: string | null;
};

/** Where a notification points, when the linked record is one the doctor owns. */
function notificationHref(item: PatientNotification): string | null {
  if (item.relatedEntityType === "appointment_scheduling_result" && item.relatedEntityId) return `/doctor/appointments?review=${encodeURIComponent(item.relatedEntityId)}`;
  if (item.relatedEntityType === "appointment") return "/doctor/appointments";
  if (item.category === "report_ready") return "/doctor/consultation?tab=pending-review";
  return null;
}

export function DoctorTopbar({ onMenu }: { onMenu: () => void }) {
  const router = useRouter();
  const searchRef = useRef<HTMLInputElement>(null);
  const { user, logout } = useAuth();
  const { doctor } = useDoctorWorkspace();
  const [profileOpen, setProfileOpen] = useState(false);

  const displayName = formatPersonName(user?.full_name) || "Doctor";
  // Real specialty from the doctor's profile; never a hard-coded placeholder.
  const subtitle = doctor?.specialty || "Doctor";

  /* ------------------------- patient quick search ------------------------ */
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchSeq = useRef(0);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "Escape") setSearchOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setResults(null);
      setSearchError(null);
      setSearching(false);
      return;
    }
    const seq = (searchSeq.current += 1);
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const payload = await doctorApi.listPatients({ q: term, limit: 6 });
        if (searchSeq.current !== seq) return;
        setResults(
          payload.patients.map((row) => ({
            id: row.id,
            name: row.name,
            reference: row.reference,
            age: row.age,
            gender: row.gender,
          })),
        );
        setSearchError(null);
      } catch (error) {
        if (searchSeq.current !== seq) return;
        setResults([]);
        setSearchError(messageFor(error, "Your patients could not be searched right now."));
      } finally {
        if (searchSeq.current === seq) setSearching(false);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const openPatient = (id: string) => {
    setSearchOpen(false);
    setQuery("");
    setResults(null);
    router.push(`/doctor/patients/${id}`);
  };

  /* ----------------------------- notifications --------------------------- */
  const [unread, setUnread] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<PatientNotification[] | null>(null);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifError, setNotifError] = useState<string | null>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  const loadUnread = useCallback(async () => {
    try {
      const payload = await notificationApi.unreadCount();
      setUnread(payload.unreadCount ?? 0);
    } catch {
      // The bell is supplementary; a failed count leaves the last known value.
    }
  }, []);

  useEffect(() => {
    void loadUnread();
    const focus = () => { if (document.visibilityState === "visible") void loadUnread(); };
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [loadUnread]);
  useVisibleInterval(loadUnread, 30_000);

  const openNotifications = async () => {
    const next = !notifOpen;
    setNotifOpen(next);
    if (!next) return;
    setNotifLoading(true);
    setNotifError(null);
    try {
      const payload = await notificationApi.list({ limit: 8 });
      setNotifications(payload.notifications);
      setUnread(payload.unreadCount ?? 0);
    } catch (error) {
      setNotifications([]);
      setNotifError(messageFor(error, "Notifications could not be loaded."));
    } finally {
      setNotifLoading(false);
    }
  };

  useEffect(() => {
    if (!notifOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) setNotifOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [notifOpen]);

  const openNotification = async (item: PatientNotification) => {
    setNotifOpen(false);
    if (item.status !== "read") {
      try {
        await notificationApi.markRead(item.id);
        setUnread((current) => Math.max(0, current - 1));
        setNotifications((current) =>
          current ? current.map((row) => (row.id === item.id ? { ...row, status: "read" } : row)) : current,
        );
      } catch {
        // Reading a notification is not a clinical action; a failure is silent
        // and the next fetch restores the true state.
      }
    }
    const href = notificationHref(item);
    if (href) router.push(href);
  };

  return (
    <header className="sticky top-3 z-30 mx-3 mt-3 flex h-[58px] items-center gap-2 rounded-2xl border border-[#E6EFEE] dark:border-border bg-topbar px-3 shadow-[0_10px_30px_-24px_rgba(15,45,74,0.35)] dark:border-border dark:shadow-theme sm:gap-3 sm:px-4 lg:mx-4">
      <button
        type="button"
        onClick={onMenu}
        aria-label="Open menu"
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-foreground-secondary transition hover:bg-surface-hover lg:hidden"
      >
        <Menu size={20} />
      </button>

      <div className="relative min-w-0 flex-1 xl:max-w-[560px]">
        <Search
          size={16}
          aria-hidden
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-foreground-muted"
        />
        <input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSearchOpen(true);
          }}
          onFocus={() => setSearchOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && results && results.length > 0) {
              event.preventDefault();
              openPatient(results[0].id);
            }
          }}
          placeholder="Find a patient by name or patient ID…"
          aria-label="Find one of your patients by name or patient ID"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={searchOpen && query.trim().length >= 2}
          aria-controls="doctor-patient-search-results"
          className="h-10 w-full rounded-full border border-[#E8EFEF] dark:border-border bg-[#F7FAFA] dark:bg-surface-muted pl-10 pr-12 text-[12px] text-foreground outline-none transition placeholder:text-[#9AA9B8] dark:placeholder:text-input-placeholder dark:text-foreground-muted focus:border-primary/40 focus:bg-surface focus:ring-4 focus:ring-primary/10 dark:border-input-border dark:bg-input-background dark:placeholder:text-input-placeholder dark:focus:border-primary/60 dark:focus:bg-surface"
        />
        <kbd
          aria-hidden
          className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded-md border border-[#E5ECEC] dark:border-border bg-surface px-1.5 py-0.5 text-[11.5px] font-medium text-[#8A99A8] dark:text-foreground-muted dark:border-border dark:text-foreground-muted sm:inline-flex"
        >
          ⌘ K
        </kbd>

        {searchOpen && query.trim().length >= 2 ? (
          <div
            id="doctor-patient-search-results"
            role="listbox"
            aria-label="Patient search results"
            className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 overflow-hidden rounded-xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-1 shadow-[0_20px_44px_-24px_rgba(15,45,74,0.45)]"
          >
            {searching ? (
              <p className="flex items-center gap-2 px-2.5 py-2 text-[12px] text-foreground-muted">
                <Loader2 size={12} className="animate-spin" aria-hidden /> Searching your patients…
              </p>
            ) : searchError ? (
              <p className="px-2.5 py-2 text-[12px] text-[#9B2C3A] dark:text-[#FFC9D1]">{searchError}</p>
            ) : results && results.length === 0 ? (
              <p className="px-2.5 py-2 text-[12px] text-foreground-muted">
                No patient of yours matches “{query.trim()}”.
              </p>
            ) : results ? (
              <>
                <ul>
                  {results.map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={false}
                        onClick={() => openPatient(row.id)}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-[#F5FAFA] dark:hover:bg-surface-hover"
                      >
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#EAFBF7] text-[#0A9189] dark:bg-primary/20 dark:text-primary-dark">
                          <UserRound size={13} aria-hidden />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12.5px] font-semibold text-foreground">{row.name}</span>
                          <span className="block truncate text-[11.5px] text-foreground-muted">
                            {row.reference}
                            {row.age !== null ? ` · ${row.age} y` : ""}
                            {row.gender ? ` · ${row.gender}` : ""}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <Link
                  href={`/doctor/patients?q=${encodeURIComponent(query.trim())}`}
                  onClick={() => {
                    setSearchOpen(false);
                    setQuery("");
                  }}
                  className="mt-0.5 block rounded-lg px-2.5 py-2 text-[12px] font-semibold text-[#0A9189] transition hover:bg-[#F5FAFA] dark:text-primary-dark dark:hover:bg-surface-hover"
                >
                  Open full patient list
                </Link>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
        <ThemeToggle size="sm" />
        <div ref={notifRef} className="relative">
          <button
            type="button"
            onClick={() => void openNotifications()}
            aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
            aria-haspopup="dialog"
            aria-expanded={notifOpen}
            className="relative grid h-9 w-9 place-items-center rounded-full text-foreground-secondary transition hover:bg-surface-hover hover:text-foreground"
          >
            <Bell size={18} />
            {unread > 0 ? (
              <span className="absolute right-1 top-1 grid h-[15px] min-w-[15px] place-items-center rounded-full bg-[#E5484D] px-1 text-[9px] font-bold leading-none text-white ring-2 ring-[var(--topbar-bg)]">
                {unread > 9 ? "9+" : unread}
              </span>
            ) : null}
          </button>

          {notifOpen ? (
            <div
              role="dialog"
              aria-label="Notifications"
              className="absolute right-0 top-[calc(100%+8px)] z-40 w-[300px] overflow-hidden rounded-xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface shadow-[0_20px_44px_-24px_rgba(15,45,74,0.45)]"
            >
              <div className="flex items-center justify-between border-b border-[#EDF3F3] px-3 py-2 dark:border-border">
                <p className="text-[12.5px] font-semibold text-foreground">Notifications</p>
                <span className="text-[11.5px] text-foreground-muted">{unread} unread</span>
              </div>
              <div className="max-h-[320px] overflow-y-auto">
                {notifLoading ? (
                  <p className="flex items-center gap-2 px-3 py-3 text-[12px] text-foreground-muted">
                    <Loader2 size={12} className="animate-spin" aria-hidden /> Loading…
                  </p>
                ) : notifError ? (
                  <p className="px-3 py-3 text-[12px] text-[#9B2C3A] dark:text-[#FFC9D1]">{notifError}</p>
                ) : notifications && notifications.length === 0 ? (
                  <p className="px-3 py-4 text-center text-[12px] text-foreground-muted">
                    You have no notifications.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#F2F7F7] dark:divide-border">
                    {(notifications ?? []).map((item) => {
                      const href = notificationHref(item);
                      const Icon =
                        item.category === "appointment"
                          ? CalendarDays
                          : item.category === "report_ready"
                            ? FileText
                            : Bell;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => void openNotification(item)}
                            className={cn(
                              "flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition hover:bg-[#F8FCFB] dark:hover:bg-surface-hover",
                              item.status !== "read" && "bg-[#F4FCFA] dark:bg-primary/10",
                            )}
                          >
                            <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#EAFBF7] text-[#0A9189] dark:bg-primary/20 dark:text-primary-dark">
                              <Icon size={13} aria-hidden />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[12px] font-semibold text-foreground">{item.title}</span>
                              <span className="mt-0.5 block text-[11.5px] leading-relaxed text-foreground-secondary">
                                {item.body}
                              </span>
                              <span className="mt-1 block text-[10.5px] text-foreground-muted">
                                {href ? "Open the related list" : "No linked record"}
                                {item.status === "read" ? " · read" : ""}
                              </span>
                            </span>
                            {item.status !== "read" ? (
                              <Check size={12} aria-hidden className="mt-1 shrink-0 text-[#0A9189] dark:text-primary-dark" />
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          ) : null}
        </div>

        <AccountMenu
          name={displayName}
          subtitle={subtitle}
          avatarSize={32}
          hideChevronOnMobile
          nameClassName="text-[12px]"
          subtitleClassName="text-[12px]"
          onProfile={() => setProfileOpen(true)}
          onSignOut={() => {
            void logout();
          }}
        />
      </div>

      <ProfilePictureDialog
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        name={displayName}
      />
    </header>
  );
}
