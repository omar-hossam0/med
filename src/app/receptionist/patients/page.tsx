"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PatientsDirectory } from "@/components/receptionist/patients/PatientsDirectory";
import { RegisterPatientWizard } from "@/components/receptionist/patients/RegisterPatientWizard";

export default function ReceptionistPatientsPage() {
  const search = useSearchParams();
  const [registerOpen, setRegisterOpen] = useState(false);
  const initialQuery = search.get("q") ?? "";

  // Deep link from the Overview quick actions (`?register=1`).
  useEffect(() => {
    if (search.get("register") === "1") setRegisterOpen(true);
  }, [search]);

  return (
    <>
      <PatientsDirectory onRegister={() => setRegisterOpen(true)} initialQuery={initialQuery} />
      <RegisterPatientWizard open={registerOpen} onClose={() => setRegisterOpen(false)} mode="standalone" />
    </>
  );
}
