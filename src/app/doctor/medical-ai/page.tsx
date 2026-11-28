import { Suspense } from "react";
import type { Metadata } from "next";
import { MedicalAIWorkspace } from "@/components/doctor/medical-ai/MedicalAIWorkspace";

export const metadata: Metadata = {
  title: "Medical AI Assistant — Medora",
  description: "Ask evidence-backed questions about a selected patient's records.",
};

export default function MedicalAIPage() {
  return (
    <Suspense fallback={null}>
      <MedicalAIWorkspace />
    </Suspense>
  );
}
