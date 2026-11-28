"use client";

import { useEffect, useRef, useState } from "react";
import { Menu, Search, Bell, ChevronDown } from "lucide-react";
import { patient } from "@/lib/mock/patient";
import { formatPersonName } from "@/lib/format";
import { useAuth } from "@/lib/auth-context";
import { Avatar } from "./ui";
import { useComingSoon } from "./ComingSoon";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { cn } from "@/lib/cn";

export function PatientTopbar({ onMenu }: { onMenu: () => void }) {
  const [query, setQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const { user, logout } = useAuth();
  const comingSoon = useComingSoon();

  const displayName = formatPersonName(user?.full_name) || patient.fullName;
  const roleLabel = user?.roles?.length
    ? user.roles[0].charAt(0).toUpperCase() + user.roles[0].slice(1)
    : patient.role;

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
          type="button"
          onClick={() => comingSoon("Notifications")}
          aria-label="Notifications"
          className="relative grid h-9 w-9 place-items-center rounded-full text-ink-secondary transition hover:bg-surface-hover hover:text-foreground"
        >
          <Bell size={18} />
          <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#E5484D] ring-2 ring-[var(--topbar-bg)]" />
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((value) => !value)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-1.5 transition hover:bg-surface-hover sm:pr-2"
          >
            <Avatar name={displayName} size={36} />
            <span className="hidden text-left leading-tight sm:block">
              <span className="block max-w-[150px] truncate text-[13.5px] font-semibold text-foreground">
                {displayName}
              </span>
              <span className="block text-[12.5px] text-ink-muted">{roleLabel}</span>
            </span>
            <ChevronDown
              size={15}
              className={cn("text-ink-muted transition-transform", menuOpen && "rotate-180")}
            />
          </button>

          {menuOpen && (
            <>
              <div
                className="fixed inset-0 z-10"
                onClick={() => setMenuOpen(false)}
                aria-hidden
              />
              <div
                role="menu"
                className="absolute right-0 z-20 mt-2 w-48 overflow-hidden rounded-xl border border-border bg-surface-elevated py-1 shadow-pop"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    comingSoon("Profile");
                  }}
                  className="block w-full px-4 py-2 text-left text-[13px] text-ink-secondary transition hover:bg-surface-hover hover:text-foreground"
                >
                  Profile
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    comingSoon("Settings");
                  }}
                  className="block w-full px-4 py-2 text-left text-[13px] text-ink-secondary transition hover:bg-surface-hover hover:text-foreground"
                >
                  Settings
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    void logout();
                  }}
                  className="block w-full border-t border-border px-4 py-2 text-left text-[13px] font-medium text-[#E5484D] dark:text-[#FFC9D1] transition hover:bg-[#FDECEF] dark:hover:bg-[#E5484D]/30 dark:bg-[#E5484D]/20 dark:text-[#FFC9D1] dark:hover:bg-[#FB7185]/15"
                >
                  Sign out
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
