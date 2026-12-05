import type { Metadata } from "next";
import { WaitingQueue } from "@/components/doctor/waiting-queue/WaitingQueue";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Waiting Queue — Medora",
  description: "Track today's checked-in patients and start the next consultation.",
};

export default function WaitingQueuePage() {
  return <WaitingQueue />;
}
