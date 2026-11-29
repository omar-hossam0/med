/**
 * Types for the Admin overview payload (`GET /api/admin/dashboard`).
 *
 * Presentation-only module: no fixture data lives here, so pages can import
 * these types and helpers without pulling the demo dataset into the bundle.
 */

export type KpiTone = "teal" | "blue" | "violet" | "amber" | "rose";
export type KpiIcon = "users" | "stethoscope" | "calendar" | "file" | "alert";
export type Direction = "up" | "down";
export type NotifIcon = "calendar" | "alert" | "user" | "check";
export type QuickIcon = "stethoscope" | "users" | "calendar" | "file";
export type ApptStatus = "Completed" | "In Progress" | "Upcoming" | "Cancelled";
export type UserStatus = "Active" | "Pending" | "Suspended" | "Inactive" | "Unknown";

export type OverviewKpi = {
  key: string;
  label: string;
  value: string;
  icon: KpiIcon;
  tone: KpiTone;
  change?: { value: string; direction: Direction; label: string };
  note?: string;
};

export type OverviewTrendSeries = {
  key: string;
  label: string;
  color: string;
  data: number[];
};

export type OverviewDepartmentSlice = {
  label: string;
  percent: number;
  color: string;
};

export type OverviewNotification = {
  id: string;
  icon: NotifIcon;
  tone: KpiTone;
  text: string;
  /** Display-ready label, e.g. "Today, 10:24 AM". */
  time: string;
  occurredAt: string | null;
};

export type OverviewQuickAction = {
  key: string;
  label: string;
  icon: QuickIcon;
};

export type OverviewHealthItem = {
  key: string;
  label: string;
  value: string;
  trend: number[];
};

export type OverviewAppointment = {
  id: string;
  patient: string;
  doctor: string;
  /** Display-ready time, e.g. "09:00 AM". */
  time: string;
  startsAt: string | null;
  type: "In-person" | "Online";
  status: ApptStatus;
};

export type OverviewUser = {
  id: string;
  name: string;
  role: "Doctor" | "Staff";
  /** Display-ready date, e.g. "Nov 27, 2026". */
  created: string;
  createdAt: string | null;
  status: UserStatus;
};

export type AdminOverview = {
  kpis: OverviewKpi[];
  trendDays: string[];
  trendSeries: OverviewTrendSeries[];
  departments: OverviewDepartmentSlice[];
  departmentTotal: number;
  notifications: OverviewNotification[];
  quickActions: OverviewQuickAction[];
  systemHealth: OverviewHealthItem[];
  recentAppointments: OverviewAppointment[];
  recentUsers: OverviewUser[];
  adminUser: { name: string; role: string; fullName: string };
  today: string;
  quote: string;
  todayKey: string;
};

/** Short sublabel under each System Health value. */
export const HEALTH_SUBLABELS: Record<string, string> = {
  app: "Uptime",
  db: "Latency",
  ai: "Success",
  files: "Indexed",
};

/**
 * Y-axis ceiling for the appointments trend. Rounds up to a readable step so a
 * quiet week still uses the full height instead of hugging the baseline.
 */
export function trendCeiling(series: OverviewTrendSeries[]): number {
  const max = series.reduce(
    (current, item) => Math.max(current, ...item.data),
    0,
  );
  if (max <= 10) return 10;
  const step = max <= 50 ? 10 : max <= 200 ? 20 : 50;
  return Math.ceil(max / step) * step;
}
