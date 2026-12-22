"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { DoctorSidebar } from "@/components/doctor/DoctorSidebar";
import { DoctorTopbar } from "@/components/doctor/DoctorTopbar";
import { DoctorWorkspaceProvider } from "@/components/doctor/DoctorWorkspace";
import { ConsultationWorkflowProvider } from "@/components/doctor/consultation/ConsultationWorkflowProvider";
import { UnsavedWorkProvider } from "@/components/doctor/UnsavedWorkGuard";
import { ComingSoonProvider } from "@/components/patient/ComingSoon";
import { RouteGuard } from "@/components/auth/RouteGuard";

/**
 * Doctor Portal shell.
 *
 * Sidebar and topbar stay mounted across navigation; only the page content
 * animates, using the same `.page-enter` convention as the Patient shell.
 *
 * The portal is now behind the real session: RouteGuard resolves `/api/auth/me`
 * and only renders for the `doctor` role. The backend remains the authorization
 * boundary — every /api/doctor call is independently role-checked.
 */
export default function DoctorLayout({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  return (
    <RouteGuard allow={["doctor"]}>
      <ComingSoonProvider>
        <DoctorWorkspaceProvider>
          <ConsultationWorkflowProvider>
            <UnsavedWorkProvider>
              <div className="min-h-screen bg-[#F4F9F8] dark:bg-transparent text-[#0F2D4A] dark:text-foreground">
                <DoctorSidebar open={open} onClose={() => setOpen(false)} />
                <div className="lg:pl-[228px]">
                  <DoctorTopbar onMenu={() => setOpen(true)} />
                  <main className="px-3 pb-7 pt-4 sm:px-4 lg:pb-8">
                    <div key={pathname} className="page-enter">
                      {children}
                    </div>
                  </main>
                </div>
              </div>
            </UnsavedWorkProvider>
          </ConsultationWorkflowProvider>
        </DoctorWorkspaceProvider>
      </ComingSoonProvider>
    </RouteGuard>
  );
}
