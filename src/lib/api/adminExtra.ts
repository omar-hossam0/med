/**
 * Client for the Admin operational extensions:
 * `GET /dashboard`, the seven `/ai/*` endpoints and `/departments` CRUD.
 *
 * Reuses `request`/`ApiError` from `admin.ts` so the session cookie, the
 * `medora_csrf` double-submit header and the error envelope behave exactly like
 * the rest of the admin surface.
 */
import { request } from "./admin";
import type { AdminOverview } from "@/lib/admin/overview";
import type {
  AiRangeKey,
  AiReport,
  AiServiceHealth,
  AiSummary,
  DailyPoint,
  DoctorRanking,
  OperationalActivity,
  ReportEvent,
} from "@/lib/admin/aiMonitoring";
import type { Department } from "@/lib/admin/departments";
import type { Pagination } from "./admin";

export type Envelope = { success: boolean };

/* ------------------------------- overview ------------------------------- */

export type DashboardResponse = Envelope & AdminOverview;

/* ----------------------------- AI monitoring ---------------------------- */

export type AiReportsResponse = Envelope & {
  reports: AiReport[];
  range: AiRangeKey;
  pagination: Pagination;
};

export type AiSummaryResponse = Envelope & {
  summary: AiSummary;
  previous: AiSummary;
  range: AiRangeKey;
};

export type AiDailySeriesResponse = Envelope & {
  series: DailyPoint[];
  range: AiRangeKey;
};

export type AiDoctorRankingResponse = Envelope & {
  ranking: DoctorRanking[];
  range: AiRangeKey;
};

export type AiHealthResponse = Envelope & {
  health: AiServiceHealth;
  range: AiRangeKey;
  dailyTotals: { status: string; day: string; total: number }[];
};

export type AiActivitiesResponse = Envelope & {
  activities: OperationalActivity[];
};

export type AiReportEventsResponse = Envelope & {
  events: ReportEvent[];
};

/* ------------------------------ departments ----------------------------- */

export type DepartmentsResponse = Envelope & { departments: Department[] };
export type DepartmentResponse = Envelope & { department: Department };
export type DepartmentDoctorsResponse = Envelope & {
  department: Department;
  assigned: number;
  removed: number;
};

/** Fields the backend accepts. Unsupported UI fields are never sent. */
export type DepartmentPayload = {
  name?: string;
  slug?: string;
  description?: string;
  icon?: string;
  display_order?: number;
  status?: "active" | "inactive";
  services?: string[];
};

export type DepartmentCreatePayload = DepartmentPayload & { name: string };

function query(params: Record<string, string | number | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "") continue;
    search.set(key, String(value));
  }
  const suffix = search.toString();
  return suffix ? `?${suffix}` : "";
}

export const adminExtraApi = {
  getDashboard(): Promise<DashboardResponse> {
    return request<DashboardResponse>("/api/admin/dashboard");
  },

  listAiReports(params: {
    range: AiRangeKey;
    limit?: number;
    offset?: number;
    workflowStatus?: string;
    processingStatus?: string;
    doctorId?: string;
    search?: string;
  }): Promise<AiReportsResponse> {
    return request<AiReportsResponse>(`/api/admin/ai/reports${query(params)}`);
  },

  getAiSummary(range: AiRangeKey): Promise<AiSummaryResponse> {
    return request<AiSummaryResponse>(`/api/admin/ai/summary${query({ range })}`);
  },

  getAiDailySeries(range: AiRangeKey): Promise<AiDailySeriesResponse> {
    return request<AiDailySeriesResponse>(
      `/api/admin/ai/daily-series${query({ range })}`,
    );
  },

  getAiDoctorRanking(range: AiRangeKey): Promise<AiDoctorRankingResponse> {
    return request<AiDoctorRankingResponse>(
      `/api/admin/ai/doctors/ranking${query({ range })}`,
    );
  },

  getAiHealth(range: AiRangeKey): Promise<AiHealthResponse> {
    return request<AiHealthResponse>(`/api/admin/ai/health${query({ range })}`);
  },

  getAiActivities(limit = 50): Promise<AiActivitiesResponse> {
    return request<AiActivitiesResponse>(
      `/api/admin/ai/activities${query({ limit })}`,
    );
  },

  getAiReportEvents(id: string): Promise<AiReportEventsResponse> {
    return request<AiReportEventsResponse>(
      `/api/admin/ai/reports/${encodeURIComponent(id)}/events`,
    );
  },

  listDepartments(): Promise<DepartmentsResponse> {
    return request<DepartmentsResponse>("/api/admin/departments");
  },

  createDepartment(payload: DepartmentCreatePayload): Promise<DepartmentResponse> {
    return request<DepartmentResponse>("/api/admin/departments", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateDepartment(
    id: string,
    payload: DepartmentPayload,
  ): Promise<DepartmentResponse> {
    return request<DepartmentResponse>(
      `/api/admin/departments/${encodeURIComponent(id)}`,
      { method: "PATCH", body: JSON.stringify(payload) },
    );
  },

  setDepartmentDoctors(
    id: string,
    payload: { doctorIds: string[] } | { removeDoctorIds: string[] },
  ): Promise<DepartmentDoctorsResponse> {
    return request<DepartmentDoctorsResponse>(
      `/api/admin/departments/${encodeURIComponent(id)}/doctors`,
      { method: "PUT", body: JSON.stringify(payload) },
    );
  },

  setDepartmentServices(
    id: string,
    services: string[],
  ): Promise<DepartmentResponse> {
    return request<DepartmentResponse>(
      `/api/admin/departments/${encodeURIComponent(id)}/services`,
      { method: "PUT", body: JSON.stringify({ services }) },
    );
  },
};
