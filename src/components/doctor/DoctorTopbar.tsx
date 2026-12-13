"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, Menu, Search } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { formatPersonName } from "@/lib/format";
import { useComingSoon } from "@/components/patient/ComingSoon";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { ProfilePictureDialog } from "@/components/ui/ProfilePictureDialog";
import { AccountMenu } from "@/components/ui/AccountMenu";

/** Specialty is not part of the auth session yet; this is the fixture default. */
const DEFAULT_SPECIALTY = "Cardiology";

export function DoctorTopbar({ onMenu }: { onMenu: () => void }) {
  const [query, setQuery] = useState("");
  const [profileOpen, setProfileOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const { user, logout } = useAuth();
  const comingSoon = useComingSoon();

  const displayName = formatPersonName(user?.full_name) || "Dr. Sarah Ahmed";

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
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search for patients, medical records, prescriptions, or anything..."
          aria-label="Search for patients, medical records, prescriptions, or anything"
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
          type="button"
          onClick={() => comingSoon("Notifications")}
          aria-label="Notifications"
          className="relative grid h-9 w-9 place-items-center rounded-full text-foreground-secondary transition hover:bg-surface-hover hover:text-foreground"
        >
          <Bell size={18} />
          <span className="absolute right-2 top-2 h-[6px] w-[6px] rounded-full bg-[#E5484D] ring-2 ring-[var(--topbar-bg)]" />
        </button>

        <AccountMenu
          name={displayName}
          subtitle={DEFAULT_SPECIALTY}
          avatarSize={32}
          hideChevronOnMobile
          nameClassName="text-[12px]"
          subtitleClassName="text-[12px]"
          onProfile={() => setProfileOpen(true)}
          onSettings={() => comingSoon("Settings")}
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
