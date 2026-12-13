import { redirect } from "next/navigation";

/**
 * Prescriptions and Lab Results are sections of the unified Medical Records
 * workspace. This route is kept so old links, notifications and bookmarks keep
 * working: it redirects into the matching tab instead of 404-ing.
 *
 * The detail routes (`/prescriptions/[id]`) are unchanged.
 */
export default function LegacyRedirect() {
  redirect("/patient/medical-records?tab=prescriptions");
}
