export function patientNotificationHref(type: string | null, id: string | null): string | null {
  if (!id) return null;
  const encoded = encodeURIComponent(id);
  switch (type) {
    case "appointment": return `/patient/appointments?appointment=${encoded}`;
    case "medical_report": return `/patient/medical-records?report=${encoded}`;
    case "patient_document": return `/patient/medical-records?tab=documents&document=${encoded}`;
    case "consultation": return `/patient/medical-records?visit=${encoded}`;
    case "follow_up": return `/patient/dashboard?followUp=${encoded}#follow-up-plan`;
    case "appointment_proposal": return `/patient/dashboard?proposal=${encoded}#follow-up-plan`;
    default: return null;
  }
}
