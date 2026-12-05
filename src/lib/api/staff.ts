/**
 * Staff (reception) API client.
 *
 * Mirrors the doctor client: session cookie, CSRF echo for mutations, and the
 * backend error envelope translated into `ApiError`.
 */

import { ApiError, request } from "./admin";

export { ApiError };

export type ApiStaffProfile = {
  id: string;
  fullName: string;
  email: string;
  accountStatus: string;
  jobTitle: string | null;
  department: string | null;
  employmentId: string | null;
  phone: string | null;
  workShift: string | null;
  primaryLocationId: string | null;
  locationName: string | null;
  joinedAt: string | null;
};

export const staffApi = {
  getMe: () => request<{ profile: ApiStaffProfile }>("/api/staff/me"),
};
