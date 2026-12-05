"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { EditPatientDialog } from "@/components/receptionist/patients/EditPatientDialog";
import { PatientDetails } from "@/components/receptionist/patients/PatientDetails";
import { patientById, type ReceptionistPatient } from "@/lib/receptionist/patients-preview-data";

/**
 * Screen 07 — Edit Patient Information, reached directly by URL.
 *
 * Renders the patient record behind the prefilled modal so cancelling the
 * edit lands the receptionist back on a fully populated screen instead of
 * an empty page.
 */
export default function ReceptionistEditPatientPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = typeof params.id === "string" ? params.id : "";

  const [patient, setPatient] = useState<ReceptionistPatient | undefined>(() => patientById(id));
  const [open, setOpen] = useState(true);

  useEffect(() => {
    setPatient(patientById(id));
    setOpen(true);
  }, [id]);

  return (
    <>
      <PatientDetails id={id} />
      {patient && (
        <EditPatientDialog
          open={open}
          patient={patient}
          onClose={() => {
            setOpen(false);
            router.push(`/receptionist/patients/${id}`);
          }}
          onSave={setPatient}
        />
      )}
    </>
  );
}
