"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  House,
  CalendarDays,
  FileText,
  Pill,
  FlaskConical,
  Users,
  MessageSquare,
  CreditCard,
  User,
  Settings,
  Headset,
  ChevronRight,
  X,
  type LucideIcon,
} from "lucide-react";
import { MedoraLogo } from "@/components/ui/MedoraLogo";
import { useComingSoon } from "./ComingSoon";
import { cn } from "@/lib/cn";

type NavItem = {
  label: string;
  icon: LucideIcon;
  href?: string;
  badge?: number;
  iconClass: string;
};

const PRIMARY_NAV: NavItem[] = [
  { label: "Home", icon: House, href: "/patient/dashboard", iconClass: "text-[#0A9189] dark:text-[#F4F8F5]" },
  { label: "Appointments", icon: CalendarDays, href: "/patient/appointments", iconClass: "text-[#5B6B7C] dark:text-foreground-muted" },
  { label: "My Doctors", icon: Users, href: "/patient/my-doctors", iconClass: "text-[#3B6EF6] dark:text-[#BFDBFE]" },
  { label: "Medical Records", icon: FileText, href: "/patient/medical-records", iconClass: "text-[#3B6EF6] dark:text-[#BFDBFE]" },
  { label: "Prescriptions", icon: Pill, href: "/patient/prescriptions", iconClass: "text-[#0A9189] dark:text-[#F4F8F5]" },
  { label: "Lab Results", icon: FlaskConical, href: "/patient/lab-results", iconClass: "text-[#8B5CF6] dark:text-[#DDD6FE]" },
  // Messaging has no backend table yet, so it carries no badge and opens an
  // honest "not available" notice instead of a fabricated conversation list.
  {
    label: "Messages",
    icon: MessageSquare,
    iconClass: "text-[#5B6B7C] dark:text-foreground-muted",
  },
  { label: "Billing & Payments", icon: CreditCard, iconClass: "text-[#5B6B7C] dark:text-foreground-muted" },
];

const ACCOUNT_NAV: NavItem[] = [
  {
    label: "Profile",
    icon: User,
    href: "/patient/profile",
    iconClass: "text-[#5B6B7C] dark:text-foreground-muted",
  },
  {
    label: "Settings",
    icon: Settings,
    href: "/patient/settings",
    iconClass: "text-[#5B6B7C] dark:text-foreground-muted",
  },
];

export function PatientSidebar({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <>
      {/* Desktop rail */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[228px] p-3 lg:block">
        <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#E6EFEE] dark:border-border bg-sidebar shadow-[0_14px_40px_-26px_rgba(15,45,74,0.28)] dark:border-border dark:shadow-theme">
          <SidebarBody onNavigate={onClose} />
        </div>
      </aside>

      {/* Mobile drawer */}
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
            "absolute inset-0 bg-navy/40 transition-opacity duration-200 dark:bg-[rgba(6,30,32,0.7)]",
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
              className="absolute right-3 top-4 z-10 grid h-8 w-8 place-items-center rounded-full text-ink-secondary transition hover:bg-surface-hover"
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
  const comingSoon = useComingSoon();
  const pathname = usePathname();

  const isActive = (item: NavItem) =>
    Boolean(item.href) &&
    (pathname === item.href || pathname.startsWith(`${item.href}/`));

  const renderItems = (items: NavItem[]) =>
    items.map((item) => (
      <NavRow
        key={item.label}
        item={item}
        active={isActive(item)}
        onNavigate={onNavigate}
        onComingSoon={comingSoon}
      />
    ));

  return (
    <>
      <div className="px-4 pb-4 pt-5">
        <Link
          href="/patient/dashboard"
          aria-label="Medora Patient Dashboard"
          onClick={onNavigate}
          className="inline-block"
        >
          <MedoraLogo variant="primary" height={29} priority />
        </Link>
      </div>

      <nav
        aria-label="Patient navigation"
        className="flex-1 overflow-y-auto px-2.5 pb-3"
      >
        <ul className="space-y-0.5">{renderItems(PRIMARY_NAV)}</ul>

        <div className="mt-2 border-t border-[#EDF3F3] dark:border-border pt-2 dark:border-border">
          <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#9AA9B8] dark:text-foreground-muted">
            Account
          </p>
          <ul className="space-y-0.5">{renderItems(ACCOUNT_NAV)}</ul>
        </div>
      </nav>

      <div className="px-2.5 pb-3">
        <button
          type="button"
          onClick={() => comingSoon("Contact Support")}
          className="flex w-full items-center gap-2.5 rounded-xl bg-[#EAFBF8] dark:bg-primary/20 p-2.5 text-left transition hover:bg-[#DDF7F2] dark:hover:bg-[#0A9189]/30 dark:bg-primary-50 dark:hover:bg-primary-100"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface text-[#0A9189] dark:text-[#F4F8F5]">
            <Headset size={17} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[12.5px] font-semibold text-foreground">Need Help?</span>
            <span className="block whitespace-nowrap text-[12.5px] text-[#5B6B7C] dark:text-foreground-secondary">Contact Support</span>
          </span>
          <ChevronRight size={15} className="shrink-0 text-[#5B6B7C] dark:text-foreground-muted" />
        </button>
      </div>
    </>
  );
}

function NavRow({
  item,
  active,
  onNavigate,
  onComingSoon,
}: {
  item: NavItem;
  active: boolean;
  onNavigate?: () => void;
  onComingSoon: (label: string) => void;
}) {
  const Icon = item.icon;
  const cls = cn(
    "group relative flex h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-[13.5px] transition-colors",
    active
      ? "bg-[#E7FBF8] dark:bg-primary/20 font-semibold text-[#0A9189] dark:text-white"
      : "text-[#5B6B7C] dark:text-foreground-secondary hover:bg-[#F5FAFA] hover:text-[#0F2D4A] dark:hover:bg-surface-hover dark:hover:text-foreground",
  );

  const inner = (
    <>
      {active && (
        <span className="absolute -left-2.5 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#0A9189] dark:bg-primary" />
      )}
      <Icon
        size={17}
        className={cn(
          "shrink-0",
          active ? "text-[#0A9189] dark:text-[#F4F8F5]" : item.iconClass,
        )}
      />
      <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
      {item.badge ? (
        <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#D92B33] px-1 text-[12.5px] font-semibold text-white">
          {item.badge}
        </span>
      ) : null}
    </>
  );

  return (
    <li>
      {item.href ? (
        <Link
          href={item.href}
          aria-current={active ? "page" : undefined}
          onClick={onNavigate}
          className={cls}
        >
          {inner}
        </Link>
      ) : (
        <button
          type="button"
          onClick={() => onComingSoon(item.label)}
          title="Coming soon"
          className={cls}
        >
          {inner}
        </button>
      )}
    </li>
  );
}
