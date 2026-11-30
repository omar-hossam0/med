"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Menu, Search, Bell } from "lucide-react";
import { formatPersonName } from "@/lib/format";
import { useAuth } from "@/lib/auth-context";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { AccountMenu } from "@/components/ui/AccountMenu";
import { Popover } from "@/components/ui/Popover";
import { usePatientData } from "@/lib/patient/PatientDataProvider";
import { notificationApi } from "@/lib/api/patient";

export function PatientTopbar({ onMenu }: { onMenu: () => void }) {
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const { user, logout } = useAuth();
  const router = useRouter();

  const displayName = formatPersonName(user?.full_name) || "Patient";
  const roleLabel = user?.roles?.length
    ? user.roles[0].charAt(0).toUpperCase() + user.roles[0].slice(1)
    : "Patient";

  // Real notifications from the shared endpoint.
  const {
    notifications,
    unreadCount,
    applyNotificationRead,
    refreshNotifications,
  } = usePatientData();
  const [bellOpen, setBellOpen] = useState(false);
  const bellRef = useRef<HTMLButtonElement>(null);

  const openNotification = async (id: string, isUnread: boolean) => {
    setBellOpen(false);
    if (!isUnread) return;
    try {
      await notificationApi.markRead(id);
      applyNotificationRead(id);
    } catch {
      refreshNotifications();
    }
  };

  // Make the ⌘K hint in the search field functional.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header className="sticky top-3 z-30 mx-3 mt-3 flex h-[58px] items-center gap-2 rounded-2xl border border-[#E6EFEE] dark:border-border bg-topbar px-3 shadow-[0_10px_30px_-24px_rgba(15,45,74,0.35)] dark:border-border dark:shadow-theme sm:gap-3 sm:px-4 lg:mx-4">
      <button
        type="button"
        onClick={onMenu}
        aria-label="Open menu"
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink-secondary transition hover:bg-surface-hover lg:hidden"
      >
        <Menu size={20} />
      </button>

      <div className="relative min-w-0 flex-1 xl:max-w-[560px]">
        <Search
          size={16}
          aria-hidden
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted"
        />
        <input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search for doctors, specialties, services, or anything..."
          aria-label="Search for doctors, specialties, services, or anything"
          className="h-10 w-full rounded-full border border-[#E8EFEF] dark:border-border bg-[#F7FAFA] dark:bg-surface-muted pl-10 pr-12 text-[12px] text-foreground outline-none transition placeholder:text-[#9AA9B8] dark:placeholder:text-input-placeholder dark:text-foreground-muted focus:border-primary/40 focus:bg-surface focus:ring-4 focus:ring-primary/10 dark:border-input-border dark:bg-input-background dark:placeholder:text-input-placeholder dark:focus:border-primary/60 dark:focus:bg-surface"
        />
        <kbd
          aria-hidden
          className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded-md border border-[#E5ECEC] dark:border-border bg-surface px-1.5 py-0.5 text-[11.5px] font-medium text-[#8A99A8] dark:text-foreground-muted dark:border-border dark:text-foreground-muted sm:inline-flex"
        >
          ⌘ K
        </kbd>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
        <ThemeToggle size="sm" />
        <button
          ref={bellRef}
          type="button"
          onClick={() => setBellOpen((value) => !value)}
          aria-label={
            unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"
          }
          aria-haspopup="dialog"
          aria-expanded={bellOpen}
          className="relative grid h-9 w-9 place-items-center rounded-full text-ink-secondary transition hover:bg-surface-hover hover:text-foreground"
        >
          <Bell size={18} />
          {/* The badge only exists when the backend reports unread items. */}
          {unreadCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#E5484D] px-1 text-[9px] font-bold leading-none text-white ring-2 ring-[var(--topbar-bg)]">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>

        <Popover
          open={bellOpen}
          onClose={() => setBellOpen(false)}
          anchorRef={bellRef}
          align="end"
          role="dialog"
          ariaLabel="Notifications"
          width={320}
          estimatedHeight={340}
          className="p-1.5"
        >
          <div className="flex items-center justify-between px-2 pb-1.5 pt-1">
            <p className="text-[13px] font-semibold text-foreground">Notifications</p>
            {unreadCount > 0 && (
              <span className="rounded-full bg-[#FDECEF] px-2 py-[1px] text-[10.5px] font-semibold text-[#C0353B] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1]">
                {unreadCount} new
              </span>
            )}
          </div>
          <div aria-hidden className="mx-2 mb-1 h-px bg-[var(--menu-border)]" />

          {notifications.length === 0 ? (
            <p className="px-3 py-6 text-center text-[12px] text-foreground-secondary">
              You have no notifications yet.
            </p>
          ) : (
            <ul className="max-h-[300px] overflow-y-auto">
              {notifications.map((notification) => {
                const isUnread = notification.status !== "read";
                const href =
                  notification.relatedEntityType === "appointment" &&
                  notification.relatedEntityId
                    ? `/patient/appointments?appointment=${encodeURIComponent(notification.relatedEntityId)}`
                    : notification.relatedEntityType === "medical_report" &&
                        notification.relatedEntityId
                      ? `/patient/medical-records?report=${encodeURIComponent(notification.relatedEntityId)}`
                      : null;
                const inner = (
                  <>
                    <span
                      className={
                        isUnread
                          ? "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#3B6EF6]"
                          : "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-transparent"
                      }
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span
                        className={
                          isUnread
                            ? "block text-[12.5px] font-semibold text-foreground"
                            : "block text-[12.5px] font-medium text-foreground"
                        }
                      >
                        {notification.title}
                      </span>
                      <span className="mt-0.5 block text-[11.5px] leading-snug text-foreground-secondary">
                        {notification.body}
                      </span>
                      <span className="mt-0.5 block text-[10.5px] text-foreground-muted">
                        {notification.createdAt
                          ? new Date(notification.createdAt).toLocaleString("en-US", {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : ""}
                      </span>
                    </span>
                  </>
                );
                return (
                  <li key={notification.id}>
                    {href ? (
                      <Link
                        href={href}
                        onClick={() => void openNotification(notification.id, isUnread)}
                        className="flex w-full items-start gap-2 rounded-[10px] px-2.5 py-2 text-left transition hover:bg-[var(--menu-hover)]"
                      >
                        {inner}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void openNotification(notification.id, isUnread)}
                        className="flex w-full items-start gap-2 rounded-[10px] px-2.5 py-2 text-left transition hover:bg-[var(--menu-hover)]"
                      >
                        {inner}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Popover>

        <AccountMenu
          name={displayName}
          subtitle={roleLabel}
          onProfile={() => router.push("/patient/profile")}
          onSettings={() => router.push("/patient/settings")}
          onSignOut={() => {
            void logout();
          }}
        />
      </div>
    </header>
  );
}
