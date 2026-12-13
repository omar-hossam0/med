"use client";

import { useState } from "react";
import { Menu, Search, Bell, PanelLeft } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useComingSoon } from "./ComingSoon";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { ProfilePictureDialog } from "@/components/ui/ProfilePictureDialog";
import { AccountMenu } from "@/components/ui/AccountMenu";
import { cn } from "@/lib/cn";

export function AdminTopbar({
  onMenu,
  collapsed,
  onToggleCollapse,
}: {
  onMenu: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}) {
  const [query, setQuery] = useState("");
  const [profileOpen, setProfileOpen] = useState(false);
  const comingSoon = useComingSoon();
  const { user, logout } = useAuth();

  const displayName = user?.full_name?.trim() || "Administrator";
  const displayEmail = user?.email || "";
  const isAdmin = user?.roles?.includes("admin");
  const roleLabel = isAdmin ? "Administrator" : user?.roles?.[0] || "Administrator";

  return (
    <header className="sticky top-3 z-30 flex h-[52px] items-center gap-2 rounded-2xl border border-line bg-topbar px-3 shadow-soft dark:border-border dark:shadow-theme sm:gap-3 sm:px-4">
      {/* Mobile drawer trigger */}
      <button
        type="button"
        onClick={onMenu}
        aria-label="Open menu"
        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-ink-secondary hover:bg-surface-hover lg:hidden"
      >
        <Menu size={18} />
      </button>

      {/* Desktop collapse toggle */}
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        aria-pressed={collapsed}
        className="hidden h-8 w-8 shrink-0 place-items-center rounded-lg text-ink-secondary transition hover:bg-surface-hover lg:grid"
      >
        <PanelLeft
          size={17}
          className={cn("transition-transform duration-250 ease-out", collapsed && "rotate-180")}
        />
      </button>

      <div className="relative w-full max-w-[520px]">
        <Search
          size={15}
          aria-hidden
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search for patients, doctors, appointments, or anything..."
          aria-label="Search"
          className="h-9 w-full rounded-xl border border-input-border bg-surface-subtle/70 pl-9 pr-14 text-[13.5px] text-foreground outline-none transition placeholder:text-input-placeholder focus:border-primary focus:bg-surface focus:ring-4 focus:ring-primary/10 dark:bg-input-background"
        />
        <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded-md border border-line bg-surface px-1.5 py-0.5 text-[12px] font-medium text-ink-muted sm:block">
          ⌘ K
        </kbd>
      </div>

      <div className="ml-auto flex items-center gap-1.5 sm:gap-2.5">
        <ThemeToggle size="sm" />
        <button
          type="button"
          aria-label="Notifications"
          onClick={() => comingSoon("Notifications")}
          className="relative grid h-9 w-9 place-items-center rounded-full text-ink-secondary transition hover:bg-surface-hover hover:text-foreground"
        >
          <Bell size={17} />
          <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-[#E5484D] ring-2 ring-[var(--topbar-bg)]" />
        </button>

        <AccountMenu
          name={displayName}
          subtitle={roleLabel}
          email={displayEmail || undefined}
          avatarSize={30}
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
