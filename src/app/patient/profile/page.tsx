import type { Metadata } from "next";
import { ProfileModule } from "@/components/patient/profile/ProfileModule";

export const metadata: Metadata = {
  title: "My Profile — Medora",
  description:
    "View and manage your personal information, account details, and healthcare preferences.",
};

export default function PatientProfilePage() {
  return <ProfileModule />;
}
