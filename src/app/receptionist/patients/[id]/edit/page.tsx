"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { EditPatientDialog } from "@/components/receptionist/patients/EditPatientDialog";
import { PatientDetails } from "@/components/receptionist/patients/PatientDetails";
import { usePatient } from "@/lib/receptionist/hooks";

/**
 * Screen 07 — Edit Patient Information, reached directly by URL.
 *
 * Renders the patient record behind the prefilled modal so cancelling the edit
 * lands the receptionist back on a fully populated screen instead of an empty
 * page. The record comes from GET /api/staff/patients/:id, not a fixture.
 */
export default function ReceptionistEditPatientPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = typeof params.id === "string" ? params.id : "";

  const { data: patient, status } = usePatient(id);
  const [open, setOpen] = useState(true);

  // Reopen the dialog if the receptionist navigates to a different patient id.
  useEffect(() => {
    setOpen(true);
  }, [id]);

  const close = () => {
    setOpen(false);
    router.push(`/receptionist/patients/${id}`);
  };

  return (
    <>
      <PatientDetails id={id} />
      {open && patient && status === "ready" && (
        <EditPatientDialog
          open={open}
          patient={patient}
          onClose={close}
          onSave={close}
        />
      )}
    </>
  );
}
