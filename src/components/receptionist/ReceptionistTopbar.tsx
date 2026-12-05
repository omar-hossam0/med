"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Menu, Search, Bell } from "lucide-react";
import { formatPersonName } from "@/lib/format";
import { useAuth } from "@/lib/auth-context";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { AccountMenu } from "@/components/ui/AccountMenu";
import { Popover } from "@/components/ui/Popover";
import { useComingSoon } from "@/components/patient/ComingSoon";

/**
 * Shared receptionist topbar. Deliberately searches patients, doctors and
 * appointments — not medical records, which a front-desk account has no access
 * to. The bell has no badge because no notification feed exists for this role
 * yet; it shows an honest empty state rather than invented items.
 */
export function ReceptionistTopbar({ onMenu }: { onMenu: () => void }) {
  const [query, setQuery] = useState("");
  const [bellOpen, setBellOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const { user, logout } = useAuth();
  const router = useRouter();
  const comingSoon = useComingSoon();

  const displayName = formatPersonName(user?.full_name) || "Front Desk";
  const roleLabel = "Receptionist";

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
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
        <ThemeToggle size="sm" />

        <button
          ref={bellRef}
          type="button"
          onClick={() => setBellOpen((value) => !value)}
          aria-label="Notifications"
          aria-haspopup="dialog"
          aria-expanded={bellOpen}
          className="relative grid h-9 w-9 place-items-center rounded-full text-ink-secondary transition hover:bg-surface-hover hover:text-foreground"
        >
          <Bell size={18} />
        </button>

        <Popover
          open={bellOpen}
          onClose={() => setBellOpen(false)}
          anchorRef={bellRef}
          align="end"
          role="dialog"
          ariaLabel="Notifications"
          width={300}
          estimatedHeight={180}
          className="p-1.5"
        >
          <div className="px-2 pb-1.5 pt-1">
            <p className="text-[13px] font-semibold text-foreground">Notifications</p>
          </div>
          <div aria-hidden className="mx-2 mb-1 h-px bg-[var(--menu-border)]" />
          <p className="px-3 py-6 text-center text-[12px] text-foreground-secondary">
            No notifications yet. Front-desk alerts will appear here once they are wired up.
          </p>
        </Popover>

        <AccountMenu
          name={displayName}
          subtitle={roleLabel}
          onProfile={() => comingSoon("Profile")}
          onSettings={() => comingSoon("Settings")}
          onSignOut={() => {
            void logout();
          }}
        />
      </div>
    </header>
  );
}
