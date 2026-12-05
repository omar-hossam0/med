import type { Metadata } from "next";
import { ReceptionistProfile } from "@/components/receptionist/profile/ReceptionistProfile";

export const metadata: Metadata = {
  title: "Profile — Medora Reception",
  description: "Your staff account details and front-desk responsibilities.",
};

export default function ReceptionistProfilePage() {
  return <ReceptionistProfile />;
}
