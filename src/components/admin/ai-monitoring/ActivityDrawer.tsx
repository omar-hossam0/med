"use client";

import { LockKeyhole } from "lucide-react";
import type { OperationalActivity } from "@/lib/admin/aiMonitoring";
import { SideDrawer } from "./SideDrawer";
import { ActivityRows } from "./MonitoringPanels";
import { LiveChip } from "./ui";

export function ActivityDrawer({
  open,
  onClose,
  activities,
}: {
  open: boolean;
  onClose: () => void;
  activities: OperationalActivity[];
}) {
  return (
    <SideDrawer
      open={open}
      onClose={onClose}
      title="Operational Activity"
      subtitle="Nonclinical workflow events from the audit log"
      width={420}
      footer={
        <p className="flex items-start gap-1.5 text-[12px] leading-relaxed text-[#7A8B9C] dark:text-foreground-muted">
          <LockKeyhole size={12} className="mt-px shrink-0" aria-hidden />
          Administrative event feed. Report content, diagnoses, and patient identity are
          intentionally excluded.
        </p>
      }
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-[12px] text-[#7A8B9C] dark:text-foreground-muted">
          {activities.length} recent workflow events
        </p>
        <LiveChip label="Live feed" />
      </div>
      {activities.length === 0 ? (
        <p className="py-8 text-center text-[12px] text-[#7A8B9C] dark:text-foreground-muted">
          No operational activity recorded yet.
        </p>
      ) : (
        <ActivityRows activities={activities} />
      )}
    </SideDrawer>
  );
}
