/**
 * SYNTHETIC preview data for the Receptionist Patients Management module.
 *
 * Not read from PostgreSQL, never written to it. Contains only administrative
 * patient information appropriate for a front-desk role — no clinical records.
 */

import { APPOINTMENTS, type PreviewAppointment } from "./appointments-preview-data";

export type PatientStatus = "Active" | "Inactive" | "Pending Activation";

export type Gender = "Female" | "Male" | "Non-binary" | "Prefer not to say";

export type ReceptionistPatient = {
  id: string;
  patientId: string;
  name: string;
  phone: string;
  email: string;
  dateOfBirth: string; // yyyy-mm-dd
  gender: Gender;
  status: PatientStatus;
  address?: string;
  registeredAt: string; // yyyy-mm-dd
  avatarTone: AvatarTone;
};

export type AvatarTone = "blue" | "lavender" | "slate" | "rose";

const pad = (n: number) => String(n).padStart(2, "0");
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function calculateAge(dateOfBirth: string) {
  const [y, m, d] = dateOfBirth.split("-").map(Number);
  const birth = new Date(y, m - 1, d);
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age -= 1;
  }
  return age;
}

export function formatDate(value: string) {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function formatDateLong(value: string) {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

export function formatDateTime(value: string, time: string) {
  return `${formatDate(value)} · ${time}`;
}

export const AVATAR_TONE: Record<AvatarTone, { bg: string; fg: string }> = {
  blue: { bg: "bg-[#DBEAFE] dark:bg-[#293F60]", fg: "text-[#1D4ED8] dark:text-[#BFDBFE]" },
  lavender: { bg: "bg-[#EDE9FE] dark:bg-[#443E62]", fg: "text-[#6D28D9] dark:text-[#DDD6FE]" },
  slate: { bg: "bg-[#E2E8F0] dark:bg-[#3A4658]", fg: "text-[#475569] dark:text-[#E2E8F0]" },
  rose: { bg: "bg-[#FFE4E6] dark:bg-[#513542]", fg: "text-[#BE123C] dark:text-[#FDA4AF]" },
};

export const PATIENT_STATUS_TONE: Record<PatientStatus, { bg: string; fg: string; dot: string }> = {
  Active: {
    bg: "bg-[#DCFCE7] dark:bg-[#9FE3B8]/15",
    fg: "text-[#166534] dark:text-[#9FE3B8]",
    dot: "bg-[#166534] dark:bg-[#9FE3B8]",
  },
  Inactive: {
    bg: "bg-[#E2E8F0] dark:bg-[#64748B]/25",
    fg: "text-[#475569] dark:text-[#CBD5E1]",
    dot: "bg-[#475569] dark:bg-[#CBD5E1]",
  },
  "Pending Activation": {
    bg: "bg-[#FEF3C7] dark:bg-[#F59E0B]/20",
    fg: "text-[#92400E] dark:text-[#FCD34D]",
    dot: "bg-[#92400E] dark:bg-[#FCD34D]",
  },
};

export const GENDERS: Gender[] = ["Female", "Male", "Non-binary", "Prefer not to say"];

export const PATIENT_STATUSES: PatientStatus[] = ["Active", "Inactive", "Pending Activation"];

export const RECEPTIONIST_PATIENTS: ReceptionistPatient[] = [
  {
    id: "p1",
    patientId: "P-10284",
    name: "Amina Saleh",
    phone: "0101 234 5678",
    email: "amina.saleh@email.com",
    dateOfBirth: "1996-03-15",
    gender: "Female",
    status: "Active",
    address: "Cairo, Egypt",
    registeredAt: "2023-06-12",
    avatarTone: "blue",
  },
  {
    id: "p2",
    patientId: "P-10283",
    name: "Mostafa Hany",
    phone: "0100 765 4321",
    email: "mostafa.hany@email.com",
    dateOfBirth: "1992-07-20",
    gender: "Male",
    status: "Active",
    address: "Giza, Egypt",
    registeredAt: "2023-08-05",
    avatarTone: "slate",
  },
  {
    id: "p3",
    patientId: "P-10282",
    name: "Nour Saad",
    phone: "0112 345 6789",
    email: "nour.saad@email.com",
    dateOfBirth: "1988-02-10",
    gender: "Female",
    status: "Active",
    address: "Alexandria, Egypt",
    registeredAt: "2022-11-30",
    avatarTone: "lavender",
  },
  {
    id: "p4",
    patientId: "P-10281",
    name: "Youssef Amer",
    phone: "0109 876 5432",
    email: "youssef.amer@email.com",
    dateOfBirth: "1990-11-05",
    gender: "Male",
    status: "Inactive",
    registeredAt: "2023-01-18",
    avatarTone: "slate",
  },
  {
    id: "p5",
    patientId: "P-10280",
    name: "Layla Mohamed",
    phone: "0111 234 9876",
    email: "layla.mohamed@email.com",
    dateOfBirth: "1995-04-28",
    gender: "Female",
    status: "Active",
    address: "Cairo, Egypt",
    registeredAt: "2024-02-20",
    avatarTone: "rose",
  },
];

export function patientById(id: string) {
  return RECEPTIONIST_PATIENTS.find((p) => p.id === id || p.patientId === id);
}

export function patientAppointments(patientId: string): PreviewAppointment[] {
  return APPOINTMENTS.filter((a) => a.patientId === patientId).sort(
    (a, b) => (a.date + a.start).localeCompare(b.date + b.start),
  );
}

export function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function nextPatientId() {
  const nums = RECEPTIONIST_PATIENTS.map((p) => Number(p.patientId.split("-")[1]));
  const next = Math.max(...nums) + 1;
  return `P-${next}`;
}
