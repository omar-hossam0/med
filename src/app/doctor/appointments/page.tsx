import { Suspense } from "react";
import type { Metadata } from "next";
import { DoctorSchedule } from "@/components/doctor/schedule/DoctorSchedule";
import { SchedulingReviewPanel } from "@/components/doctor/schedule/SchedulingReviewPanel";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "My Schedule — Medora",
  description: "Doctor appointment schedule and follow-ups.",
};

export default function DoctorAppointmentsPage() {
  return (
    <Suspense fallback={null}>
      <SchedulingReviewPanel />
      <DoctorSchedule />
    </Suspense>
  );
}
