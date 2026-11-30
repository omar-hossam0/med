import type { Metadata } from "next";
import { SettingsModule } from "@/components/patient/settings/SettingsModule";

export const metadata: Metadata = {
  title: "Settings — Medora",
  description:
    "Manage your account, preferences, notifications, and security.",
};

export default function PatientSettingsPage() {
  return <SettingsModule />;
}
