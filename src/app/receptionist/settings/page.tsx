import type { Metadata } from "next";
import { ReceptionistSettings } from "@/components/receptionist/settings/ReceptionistSettings";

export const metadata: Metadata = {
  title: "Settings — Medora Reception",
  description: "Manage your workspace appearance, front-desk defaults, and account session.",
};

export default function ReceptionistSettingsPage() {
  return <ReceptionistSettings />;
}
