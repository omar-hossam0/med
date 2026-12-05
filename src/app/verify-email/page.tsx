import type { Metadata } from "next";
import { VerifyEmailView } from "@/components/auth/VerifyEmailView";

export const metadata: Metadata = {
  title: "Verify your email — Medora",
  description: "Confirm your email address to activate your Medora patient account.",
};

export default function VerifyEmailPage({
  searchParams,
}: {
  searchParams?: { email?: string; token?: string };
}) {
  const email = typeof searchParams?.email === "string" ? searchParams.email : "";
  const token = typeof searchParams?.token === "string" ? searchParams.token : "";

  return <VerifyEmailView initialEmail={email} token={token} />;
}
