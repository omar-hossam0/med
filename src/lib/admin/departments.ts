/**
 * Types and presentation config for the Admin Departments surface.
 *
 * No fixture data: the demo seed lives in `@/lib/mock/departments`, which
 * re-exports everything below.
 */

export type DepartmentStatus = "active" | "inactive";

export type DepartmentActivity = {
  id: string;
  action: string;
  timestamp: string;
  actor: string;
  type: "updated" | "doctor_assigned" | "doctor_removed" | "status_changed" | "created";
};

export type DepartmentStats = {
  assignedDoctors: number;
  totalAppointments: number;
  completedAppointments: number;
  cancelledAppointments: number;
};

export type Department = {
  id: string;
  name: string;
  slug: string;
  description: string;
  icon: DepartmentIconKey;
  status: DepartmentStatus;
  displayOrder: number;
  assignedDoctorIds: string[];
  services: string[];
  /** Honest empty: no editor or source of truth exists for this field. */
  headOfDepartment?: string;
  /** Honest empty until a clinic-location editor exists. */
  location: string;
  locationBadge?: "Primary";
  locationAddress: string;
  createdAt: string;
  updatedAt: string;
  stats: DepartmentStats;
  recentActivity: DepartmentActivity[];
};

export type DepartmentIconKey =
  | "heart"
  | "skin"
  | "baby"
  | "bone"
  | "venus"
  | "ear"
  | "eye"
  | "brain"
  | "stethoscope"
  | "psychiatry"
  | "radiology"
  | "ribbon"
  | "activity"
  | "pill"
  | "microscope"
  | "syringe"
  | "dna"
  | "shield";

export type IconStyleConfig = {
  label: string;
  bg: string;
  color: string;
  darkColor?: string;
  border?: string;
};

export const DEPARTMENT_ICON_CONFIGS: Record<DepartmentIconKey, IconStyleConfig> = {
  heart: {
    label: "Heart (Cardiology)",
    bg: "bg-[#FDECEF] dark:bg-[#EF4444]/15",
    color: "#EF4444",
    darkColor: "#FDA4AF",
  },
  skin: {
    label: "Skin & Hair (Dermatology)",
    bg: "bg-[#FFF4ED] dark:bg-[#F97316]/15",
    color: "#F97316",
    darkColor: "#FDBA74",
  },
  baby: {
    label: "Pediatrics",
    bg: "bg-[#EFF6FF] dark:bg-[#3B82F6]/15",
    color: "#3B82F6",
    darkColor: "#93C5FD",
  },
  bone: {
    label: "Orthopedics",
    bg: "bg-[#E0F2FE] dark:bg-[#0EA5E9]/15",
    color: "#0284C7",
    darkColor: "#9FE3B8",
  },
  venus: {
    label: "Gynecology",
    bg: "bg-[#FDF2F8] dark:bg-[#EC4899]/15",
    color: "#EC4899",
    darkColor: "#F9A8D4",
  },
  ear: {
    label: "ENT",
    bg: "bg-[#FFF1F2] dark:bg-[#F43F5E]/15",
    color: "#F43F5E",
    darkColor: "#FDA4AF",
  },
  eye: {
    label: "Ophthalmology",
    bg: "bg-[#EEF2FF] dark:bg-[#4F46E5]/15",
    color: "#4F46E5",
    darkColor: "#C4B5FD",
  },
  brain: {
    label: "Neurology",
    bg: "bg-[#FAF5FF] dark:bg-[#A855F7]/15",
    color: "#A855F7",
    darkColor: "#C4B5FD",
  },
  stethoscope: {
    label: "General Medicine",
    bg: "bg-[#F0FDFA] dark:bg-[#0D9488]/15",
    color: "#0D9488",
    darkColor: "#2DD4BF",
  },
  psychiatry: {
    label: "Psychiatry",
    bg: "bg-[#F3E8FF] dark:bg-[#9333EA]/15",
    color: "#9333EA",
    darkColor: "#C4B5FD",
  },
  radiology: {
    label: "Radiology",
    bg: "bg-[#E0F2FE] dark:bg-[#0EA5E9]/15",
    color: "#0284C7",
    darkColor: "#9FE3B8",
  },
  ribbon: {
    label: "Oncology",
    bg: "bg-[#FEE2E2] dark:bg-[#EF4444]/15",
    color: "#EF4444",
    darkColor: "#FDA4AF",
  },
  activity: {
    label: "Emergency / Activity",
    bg: "bg-[#FEF3C7] dark:bg-[#D97706]/15",
    color: "#D97706",
    darkColor: "#FCD34D",
  },
  pill: {
    label: "Pharmacy",
    bg: "bg-[#ECFDF5] dark:bg-[#059669]/15",
    color: "#059669",
    darkColor: "#C9E8B8",
  },
  microscope: {
    label: "Laboratory",
    bg: "bg-[#F5F3FF] dark:bg-[#7C3AED]/15",
    color: "#7C3AED",
    darkColor: "#C4B5FD",
  },
  syringe: {
    label: "Anesthesiology",
    bg: "bg-[#EFF6FF] dark:bg-[#3B82F6]/15",
    color: "#2563EB",
  },
  dna: {
    label: "Genetics",
    bg: "bg-[#FDF4FF] dark:bg-[#C026D3]/15",
    color: "#C026D3",
    darkColor: "#F0ABFC",
  },
  shield: {
    label: "Preventive Medicine",
    bg: "bg-[#ECFEFF] dark:bg-[#15803D]/15",
    color: "#15803D",
    darkColor: "#9FE3B8",
  },
};

/**
 * Global summary metrics. Doctor ids are de-duplicated so a doctor counted in
 * two departments is not double-counted.
 */
export function calculateDepartmentsGlobalStats(departments: Department[]) {
  const allDoctorIds = new Set<string>();
  let active = 0;
  let inactive = 0;
  let totalAppointments = 0;

  for (const department of departments) {
    if (department.status === "active") active++;
    else inactive++;

    totalAppointments += department.stats.totalAppointments;

    for (const doctorId of department.assignedDoctorIds) {
      allDoctorIds.add(doctorId);
    }
  }

  return {
    totalDepartments: departments.length,
    assignedDoctors: allDoctorIds.size,
    activeDepartments: active,
    inactiveDepartments: inactive,
    totalAppointments,
  };
}

/** True when `icon` is a key the UI can render. */
export function isDepartmentIconKey(value: string): value is DepartmentIconKey {
  return Object.prototype.hasOwnProperty.call(DEPARTMENT_ICON_CONFIGS, value);
}
