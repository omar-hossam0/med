/**
 * `GET /api/patient/medical-records/:type/:id` → the existing detail view models.
 *
 * The backend serializers were written against these exact UI contracts
 * (`serializeVisit`, `serializePrescription`, `serializeReport`), so the mapping
 * is limited to normalising the API response for the detail views.
 */
import type {
  MedicalReport,
  Prescription,
  Visit,
} from "@/lib/mock/medicalRecords";
import { summarySections } from "../reportContent";

type Raw = Record<string, unknown>;

const str = (value: unknown) => (typeof value === "string" ? value : "");
const strArray = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

export function toUiVisit(record: Raw): Visit {
  const vitals = (record.vitals ?? {}) as Raw;
  const diagnosis = (record.diagnosis ?? {}) as Raw;
  const followUp = (record.followUp ?? {}) as Raw;

  return {
    id: str(record.id),
    title: str(record.title) || "Consultation",
    doctorId: str(record.doctorId),
    facility: str(record.facility),
    specialty: str(record.specialty),
    date: str(record.date),
    time: str(record.time),
    status: "Completed",
    summary: str(record.summary),
    vitals: {
      height: str(vitals.height),
      weight: str(vitals.weight),
      bloodPressure: str(vitals.bloodPressure),
      heartRate: str(vitals.heartRate),
      temperature: str(vitals.temperature),
    },
    diagnosis: {
      code: str(diagnosis.code),
      name: str(diagnosis.name),
      description: str(diagnosis.description),
      status: str(diagnosis.status),
    },
    medicationIds: strArray(record.medicationIds),
    labIds: strArray(record.labIds),
    imagingIds: strArray(record.imagingIds),
    fileIds: strArray(record.fileIds),
    followUp: {
      recommendation: str(followUp.recommendation),
      note: str(followUp.note),
    },
    reportId: typeof record.reportId === "string" ? record.reportId : undefined,
  };
}

export function toUiPrescription(record: Raw): Prescription {
  return {
    id: str(record.id),
    medication: str(record.medication) || "Medication",
    dosage: str(record.dosage),
    frequency: str(record.frequency),
    duration: str(record.duration),
    startDate: str(record.startDate),
    endDate: str(record.endDate),
    refills: str(record.refills) || "0",
    status: record.status === "Active" ? "Active" : "Completed",
    doctorId: str(record.doctorId),
    facility: str(record.facility),
    date: str(record.date),
    relatedVisitId:
      typeof record.relatedVisitId === "string" ? record.relatedVisitId : undefined,
    instructions: strArray(record.instructions),
    warning: str(record.warning),
  };
}

export function toUiReport(record: Raw): MedicalReport {
  return {
    id: str(record.id),
    title: str(record.title) || "Patient summary report",
    date: str(record.date),
    doctorId: str(record.doctorId),
    doctorName: str(record.doctorName) || null,
    specialty: str(record.specialty),
    facility: str(record.facility),
    description: str(record.description),
    status: record.status === "Draft" ? "Draft" : "Completed",
    relatedVisitId:
      typeof record.relatedVisitId === "string" ? record.relatedVisitId : undefined,
    sections: summarySections(record),
  };
}
