"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, LogOut, Settings, User, type LucideIcon } from "lucide-react";
import { Avatar } from "@/components/patient/ui";
import { Popover } from "@/components/ui/Popover";
import { cn } from "@/lib/cn";

/**
 * Shared account menu for every role's topbar.
 *
 * Before this component existed each dashboard (doctor / patient / admin) had
 * its own copy of the profile dropdown. All three shared the same defects:
 *
 *  - Sign Out carried a permanent `dark:bg-[#E5484D]/20`, which composites
 *    over the dark green panel into a large muddy brown block that reads as a
 *    disabled row instead of a destructive action.
 *  - The panel was `bg-surface-elevated` with no header, no dividers and no
 *    icons, so the three items had no hierarchy.
 *  - No Escape, no arrow keys, no outside-click on the patient variant, no
 *    viewport clamping, and `absolute right-0` clipped at the topbar edge.
 *
 * This one is portal-based (via the existing `Popover` positioning system),
 * opaque, keyboard operable and viewport-clamped. All three topbars use it, so
 * the roles can never drift apart again.
 */

type MenuItem = {
  key: string;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
};

export type AccountMenuProps = {
  name: string;
  /** Secondary line under the name (role, specialty, email…). */
  subtitle?: string;
  /** Shown in the menu header only. */
  email?: string;
  /** Omit to hide the entry — a menu must never offer a dead destination. */
  onProfile?: () => void;
  onSettings?: () => void;
  onSignOut: () => void;
  avatarSize?: number;
  /** Hide the name/role block on narrow screens (topbar space). */
  hideIdentityOnMobile?: boolean;
  /** Hide the chevron below `sm` (doctor topbar). */
  hideChevronOnMobile?: boolean;
  nameClassName?: string;
  subtitleClassName?: string;
  triggerClassName?: string;
};

export function AccountMenu({
  name,
  subtitle,
  email,
  onProfile,
  onSettings,
  onSignOut,
  avatarSize = 36,
  hideIdentityOnMobile = false,
  hideChevronOnMobile = false,
  nameClassName,
  subtitleClassName,
  triggerClassName,
}: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  /**
   * The picture is fetched here, once, rather than threaded through four
   * topbars: the endpoint is session-scoped, so this component needs no props
   * and cannot be pointed at someone else's account. The uploader dispatches
   * `medora:avatar-updated` so the menu refreshes without a page reload.
   */
  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const response = await fetch("/api/avatars/me", { credentials: "include" });
        if (!response.ok) return;
        const body = await response.json().catch(() => null);
        if (!cancelled) setAvatarUrl(typeof body?.avatar === "string" ? body.avatar : null);
      } catch {
        // A failed fetch simply leaves the initials in place.
      }
    };

    void load();
    window.addEventListener("medora:avatar-updated", load);
    return () => {
      cancelled = true;
      window.removeEventListener("medora:avatar-updated", load);
    };
  }, []);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const items: MenuItem[] = [
    ...(onProfile ? [{ key: "profile", label: "Profile", icon: User, onSelect: onProfile }] : []),
    ...(onSettings ? [{ key: "settings", label: "Settings", icon: Settings, onSelect: onSettings }] : []),
  ];

  // Focus the first item when the menu opens; return focus to the trigger
  // when it closes so keyboard users never lose their place.
  useEffect(() => {
    if (open) {
      setActive(0);
      const frame = requestAnimationFrame(() => itemRefs.current[0]?.focus());
      return () => cancelAnimationFrame(frame);
    }
    return undefined;
  }, [open]);

  const handleClose = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const select = (item: MenuItem) => {
    setOpen(false);
    item.onSelect();
  };

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const total = items.length + 1; // + sign out

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = (active + 1) % total;
      setActive(next);
      itemRefs.current[next]?.focus();
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      const next = (active - 1 + total) % total;
      setActive(next);
      itemRefs.current[next]?.focus();
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      setActive(0);
      itemRefs.current[0]?.focus();
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      setActive(total - 1);
      itemRefs.current[total - 1]?.focus();
      return;
    }
    if (event.key === "Tab") {
      // Do not trap focus in a non-modal menu.
      setOpen(false);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${name} — account menu`}
        className={cn(
          "flex items-center gap-2.5 rounded-full py-1 pl-1 pr-1.5 transition hover:bg-surface-hover sm:pr-2",
          triggerClassName,
        )}
      >
        <Avatar name={name} size={avatarSize} src={avatarUrl} />
        <span
          className={cn(
            "min-w-0 text-left leading-tight",
            hideIdentityOnMobile ? "hidden sm:block" : "block",
          )}
        >
          <span
            className={cn(
              "block max-w-[150px] truncate text-[13px] font-semibold text-foreground",
              nameClassName,
            )}
          >
            {name}
          </span>
          {subtitle ? (
            <span
              className={cn(
                "block text-[12px] text-foreground-secondary",
                subtitleClassName,
              )}
            >
              {subtitle}
            </span>
          ) : null}
        </span>
        <ChevronDown
          size={15}
          aria-hidden
          className={cn(
            "shrink-0 text-foreground-muted transition-transform duration-200",
            hideChevronOnMobile && "hidden sm:block",
            open && "rotate-180",
          )}
        />
      </button>

      <Popover
        open={open}
        onClose={handleClose}
        anchorRef={triggerRef}
        align="end"
        role="menu"
        ariaLabel="Account menu"
        width={232}
        estimatedHeight={email ? 236 : 200}
        className="p-1.5"
      >
        <div onKeyDown={onMenuKeyDown} role="none">
          {/* Identity header — keeps the panel anchored to a person instead of
              opening as three anonymous rows. */}
          <div className="px-3 pb-2 pt-1.5">
            <p className="truncate text-[13px] font-semibold text-foreground">{name}</p>
            {email ? (
              <p className="truncate text-[12px] text-foreground-muted">{email}</p>
            ) : subtitle ? (
              <p className="truncate text-[12px] text-foreground-muted">{subtitle}</p>
            ) : null}
          </div>
          <div aria-hidden className="mx-2 mb-1 h-px bg-[var(--menu-border)]" />

          {items.map((item, index) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                ref={(node) => {
                  itemRefs.current[index] = node;
                }}
                type="button"
                role="menuitem"
                tabIndex={-1}
                data-highlighted={active === index}
                onMouseEnter={() => setActive(index)}
                onClick={() => select(item)}
                className="menu-item h-[42px]"
              >
                <Icon size={17} aria-hidden className="shrink-0 opacity-90" />
                {item.label}
              </button>
            );
          })}

          <div aria-hidden className="mx-2 my-1 h-px bg-[var(--menu-border)]" />

          <button
            ref={(node) => {
              itemRefs.current[items.length] = node;
            }}
            type="button"
            role="menuitem"
            tabIndex={-1}
            data-highlighted={active === items.length}
            onMouseEnter={() => setActive(items.length)}
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
            className="menu-item menu-item-danger h-[42px]"
          >
            <LogOut size={17} aria-hidden className="shrink-0 opacity-90" />
            Sign out
          </button>
        </div>
      </Popover>
    </>
  );
}
