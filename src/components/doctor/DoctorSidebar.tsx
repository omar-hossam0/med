"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  CalendarDays,
  Clock,
  Users,
  ListOrdered,
  Stethoscope,
  Brain,
  X,
  type LucideIcon,
} from "lucide-react";
import { MedoraLogo } from "@/components/ui/MedoraLogo";
import { cn } from "@/lib/cn";

type NavItem = {
  label: string;
  icon: LucideIcon;
  href: string;
  /** Extra path prefixes that belong to this destination (nested routes). */
  match?: string[];
  iconClass: string;
};

type NavGroup = {
  label: string;
  items: NavItem[];
};

/**
 * Doctor Portal navigation — grouped by the clinical job the doctor is doing:
 * the daily workspace, the clinical work itself, and schedule management.
 *
 * Every entry is a real, working destination. Placeholder entries that only
 * opened a "coming soon" notice were removed so nothing in the sidebar is
 * decorative.
 */
const NAV_GROUPS: NavGroup[] = [
  {
    label: "Workspace",
    items: [
      {
        label: "Overview",
        icon: LayoutDashboard,
        href: "/doctor/dashboard",
        iconClass: "text-[#0A9189] dark:text-[#F4F8F5]",
      },
      {
        label: "Appointments",
        icon: CalendarDays,
        href: "/doctor/appointments",
        iconClass: "text-[#5B6B7C] dark:text-foreground-muted",
      },
      {
        label: "Waiting Queue",
        icon: ListOrdered,
        href: "/doctor/waiting-queue",
        iconClass: "text-[#D98A0B] dark:text-[#FCD34D]",
      },
    ],
  },
  {
    label: "Clinical",
    items: [
      {
        label: "My Patients",
        icon: Users,
        href: "/doctor/patients",
        iconClass: "text-[#3B6EF6] dark:text-[#BFDBFE]",
      },
      {
        label: "Consultations",
        icon: Stethoscope,
        href: "/doctor/consultation",
        match: ["/doctor/consultation"],
        iconClass: "text-[#8B5CF6] dark:text-[#DDD6FE]",
      },
      {
        label: "Medical AI",
        icon: Brain,
        href: "/doctor/medical-ai",
        iconClass: "text-[#0A9189] dark:text-[#F4F8F5]",
      },
    ],
  },
  {
    label: "Management",
    items: [
      {
        label: "My Availability",
        icon: Clock,
        href: "/doctor/availability",
        iconClass: "text-[#0A9189] dark:text-[#C9E8B8]",
      },
    ],
  },
];

function isActive(pathname: string, item: NavItem): boolean {
  const prefixes = item.match ?? [item.href];
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function DoctorSidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[228px] p-3 lg:block">
        <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#E6EFEE] dark:border-border bg-sidebar shadow-[0_14px_40px_-26px_rgba(15,45,74,0.28)] dark:border-border dark:shadow-theme">
          <SidebarBody onNavigate={onClose} />
        </div>
      </aside>

      <div
        className={cn(
          "fixed inset-0 z-50 lg:hidden",
          open ? "pointer-events-auto" : "pointer-events-none",
        )}
        aria-hidden={!open}
      >
        <div
          onClick={onClose}
          className={cn(
            "absolute inset-0 bg-[#0F172A]/40 transition-opacity duration-200 dark:bg-[rgba(6,30,32,0.7)]",
            open ? "opacity-100" : "opacity-0",
          )}
        />
        <div
          className={cn(
            "absolute inset-y-0 left-0 w-[280px] p-3 transition-transform duration-200",
            open ? "translate-x-0" : "-translate-x-full",
          )}
        >
          <div className="relative flex h-full flex-col overflow-hidden rounded-2xl border border-[#E6EFEE] dark:border-border bg-sidebar shadow-pop dark:border-border">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close menu"
              className="absolute right-3 top-4 z-10 grid h-8 w-8 place-items-center rounded-full text-foreground-secondary transition hover:bg-surface-hover focus-visible:outline-none"
            >
              <X size={18} />
            </button>
            <SidebarBody onNavigate={onClose} />
          </div>
        </div>
      </div>
    </>
  );
}

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname() ?? "";

  return (
    <>
      <div className="px-4 pb-3 pt-5">
        <Link
          href="/doctor/dashboard"
          aria-label="Medora Doctor Portal"
          onClick={onNavigate}
          className="inline-block"
        >
          <MedoraLogo variant="primary" height={29} priority />
        </Link>
      </div>

      <nav aria-label="Doctor navigation" className="flex-1 overflow-y-auto px-2.5 pb-3">
        {NAV_GROUPS.map((group, index) => (
          <div
            key={group.label}
            className={cn(index > 0 && "mt-3 border-t border-[#EDF3F3] pt-3 dark:border-border")}
          >
            <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#9AA9B8] dark:text-foreground-muted">
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <NavRow
                  key={item.label}
                  item={item}
                  active={isActive(pathname, item)}
                  onNavigate={onNavigate}
                />
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </>
  );
}

function NavRow({
  item,
  active,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  return (
    <li>
      <Link
        href={item.href}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
          active
            ? "bg-[#EAFBF8] text-[#0F2D4A] dark:bg-primary/20 dark:text-foreground"
            : "text-[#5B6B7C] hover:bg-[#F5FAFA] dark:text-foreground-secondary dark:hover:bg-surface-hover",
        )}
      >
        <Icon
          size={16}
          aria-hidden
          className={cn("shrink-0", item.iconClass, active && "opacity-100")}
        />
        <span className="truncate">{item.label}</span>
        {active ? (
          <span
            aria-hidden
            className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-[#0A9189] dark:bg-primary"
          />
        ) : null}
      </Link>
    </li>
  );
}
