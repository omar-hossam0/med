"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { ReceptionistSidebar } from "@/components/receptionist/ReceptionistSidebar";
import { ReceptionistTopbar } from "@/components/receptionist/ReceptionistTopbar";
import { ComingSoonProvider } from "@/components/patient/ComingSoon";
import { RouteGuard } from "@/components/auth/RouteGuard";

/**
 * Receptionist shell. Mirrors the patient and doctor shells exactly — same
 * sidebar geometry, same floating topbar, same page-entry animation — so the
 * four workspaces read as one product rather than four dashboards.
 */
export default function ReceptionistLayout({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  return (
    <RouteGuard allow={["receptionist"]}>
      <ComingSoonProvider>
        <div className="min-h-screen bg-[#F6FAFA] text-[#0F2D4A] dark:bg-transparent dark:text-foreground">
          <ReceptionistSidebar open={open} onClose={() => setOpen(false)} />
          <div className="lg:pl-[228px]">
            <ReceptionistTopbar onMenu={() => setOpen(true)} />
            <main className="px-3 pb-7 pt-4 sm:px-4 lg:pb-8">
              <div key={pathname} className="page-enter">
                {children}
              </div>
            </main>
          </div>
        </div>
      </ComingSoonProvider>
    </RouteGuard>
  );
}
