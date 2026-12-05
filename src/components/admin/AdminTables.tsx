"use client";

import { MoreHorizontal } from "lucide-react";
import { useAdminOverviewData } from "./AdminOverviewProvider";
import { Avatar, StatusPill } from "./ui";
import { useComingSoon } from "./ComingSoon";

export function RecentAppointmentsTable() {
  const comingSoon = useComingSoon();
  const { recentAppointments } = useAdminOverviewData();
  return (
    <div className="min-w-0 rounded-2xl border border-line bg-white dark:bg-surface p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">Recent Appointments</h3>
        <button
          type="button"
          onClick={() => comingSoon("All appointments")}
          className="text-[12.5px] font-semibold text-[#0A9189] dark:text-[#F4F8F5] hover:underline"
        >
          See All
        </button>
      </div>

      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[430px] text-left">
          <thead>
            <tr className="border-b border-line">
              {["Patient", "Doctor", "Time", "Type", "Status"].map((h) => (
                <th
                  key={h}
                  className="px-3 pb-2.5 text-[11.5px] font-semibold uppercase tracking-wide text-[#9AA9B8] dark:text-foreground-muted"
                >
                  {h}
                </th>
              ))}
              <th className="px-3 pb-2.5" aria-label="Actions" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line/70">
            {recentAppointments.length === 0 && (
              <tr>
                <td colSpan={6} className="py-8 text-center text-[12px] text-[#7A8B9C] dark:text-foreground-muted">
                  No appointments have been recorded yet.
                </td>
              </tr>
            )}
            {recentAppointments.map((a) => (
              <tr key={a.id} className="text-[12px]">
                <td className="px-3 py-2.5">
                  <div className="flex items-center gap-1.5">
                    <Avatar name={a.patient} size={22} />
                    <span className="whitespace-nowrap font-medium text-[#0F2D4A] dark:text-foreground">
                      {a.patient}
                    </span>
                  </div>
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-[#5B6B7C] dark:text-foreground-secondary">{a.doctor}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-[#5B6B7C] dark:text-foreground-secondary">{a.time}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-[#5B6B7C] dark:text-foreground-secondary">{a.type}</td>
                <td className="px-3 py-2.5">
                  <StatusPill status={a.status} />
                </td>
                <td className="px-3 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => comingSoon("Row actions")}
                    aria-label={`Actions for ${a.patient}`}
                    className="grid h-6 w-6 place-items-center rounded-md text-ink-muted transition hover:bg-surface-subtle hover:text-navy dark:hover:text-foreground"
                  >
                    <MoreHorizontal size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function RecentUsersTable() {
  const comingSoon = useComingSoon();
  const { recentUsers } = useAdminOverviewData();
  return (
    <div className="min-w-0 rounded-2xl border border-line bg-white dark:bg-surface p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">Recent Users</h3>
        <button
          type="button"
          onClick={() => comingSoon("User directory")}
          className="text-[12.5px] font-semibold text-[#0A9189] dark:text-[#F4F8F5] hover:underline"
        >
          See All
        </button>
      </div>

      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[360px] text-left">
          <thead>
            <tr className="border-b border-line">
              {["Name", "Role", "Created At", "Status"].map((h) => (
                <th
                  key={h}
                  className="px-3 pb-2.5 text-[11.5px] font-semibold uppercase tracking-wide text-[#9AA9B8] dark:text-foreground-muted"
                >
                  {h}
                </th>
              ))}
              <th className="px-3 pb-2.5" aria-label="Actions" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line/70">
            {recentUsers.length === 0 && (
              <tr>
                <td colSpan={5} className="py-8 text-center text-[12px] text-[#7A8B9C] dark:text-foreground-muted">
                  No doctor or staff accounts have been created yet.
                </td>
              </tr>
            )}
            {recentUsers.map((u) => (
              <tr key={u.id} className="text-[12px]">
                <td className="px-3 py-2.5">
                  <div className="flex items-center gap-1.5">
                    <Avatar name={u.name} size={22} />
                    <span className="whitespace-nowrap font-medium text-[#0F2D4A] dark:text-foreground">{u.name}</span>
                  </div>
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-[#5B6B7C] dark:text-foreground-secondary">{u.role}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-[#5B6B7C] dark:text-foreground-secondary">{u.created}</td>
                <td className="px-3 py-2.5">
                  <StatusPill status={u.status} />
                </td>
                <td className="px-3 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => comingSoon("Row actions")}
                    aria-label={`Actions for ${u.name}`}
                    className="grid h-6 w-6 place-items-center rounded-md text-ink-muted transition hover:bg-surface-subtle hover:text-navy dark:hover:text-foreground"
                  >
                    <MoreHorizontal size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
