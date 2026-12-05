/* TEMPORARY local visual-audit helper — not part of the application.
   Intercepts the read-only patient endpoints so protected routes can be
   rendered for layout and theme inspection without a running backend.
   Nothing in `src/` registers this file; it exists only for the screenshot
   harness in `scripts/`. Delete before any deployment. */

const SLOW_MS = Number(self.__MEDORA_AUDIT_SLOW_MS ?? 0);

const USER = {
  id: "audit-user",
  full_name: "Audit User",
  email: "audit@medora.local",
  status: "active",
  roles: ["patient", "doctor", "admin", "receptionist"],
  permissions: [],
  created_at: "2026-10-31T09:12:00.000Z",
};

const PROFILE = {
  id: "audit-user",
  full_name: "Audit User",
  email: "audit@medora.local",
  date_of_birth: "1994-03-15",
  phone: "+20 100 123 4567",
  gender: "male",
  profile_completed_at: "2026-11-02T10:00:00.000Z",
  completed: true,
};

const DASHBOARD = {
  patient: {
    id: "audit-user",
    firstName: "Audit",
    lastName: "User",
    fullName: "Audit User",
    role: "Patient",
    avatar: null,
  },
  today: "Mon, Nov 30, 2026",
  nextAppointment: null,
  recentAppointments: [],
  activePrescriptions: [],
  vitals: [],
  quickActions: [
    { key: "book", label: "Book Appointment", icon: "calendar-plus" },
    { key: "prescriptions", label: "View Prescriptions", icon: "pill" },
    { key: "labs", label: "View Lab Results", icon: "flask" },
    { key: "records", label: "Access Medical Records", icon: "folder" },
  ],
  medicalRecords: [],
  labResults: [],
  careTeam: [],
  patientMessages: [],
  unreadMessageCount: 0,
  notifications: { unreadCount: 0, recent: [] },
  followUps: { count: 0, pendingProposals: 0, items: [] },
  counts: {
    confirmedUpcomingAppointments: 0,
    pendingRequests: 0,
    completedVisits: 0,
    publishedReports: 0,
    activeMedications: 0,
    resultedLabs: 0,
    openFollowUps: 0,
    pendingProposals: 0,
    unreadNotifications: 0,
  },
  dashboardStats: [
    { key: "appointments", label: "Upcoming Appointments", value: 0, icon: "calendar", tone: "teal" },
    { key: "records", label: "Medical Records", value: 0, icon: "file", tone: "blue" },
    { key: "prescriptions", label: "Active Prescriptions", value: 0, icon: "pill", tone: "amber" },
    { key: "labs", label: "Lab Results", value: 0, icon: "flask", tone: "violet" },
  ],
};

const ROUTES = {
  "/api/auth/me": () => ({ authenticated: true, user: USER }),
  "/api/patient/profile": () => ({ success: true, profile: PROFILE }),
  "/api/patient/dashboard": () => ({ success: true, dashboard: DASHBOARD }),
  "/api/notifications": () => ({
    success: true,
    notifications: [],
    unreadCount: 0,
    pagination: { total: 0, limit: 10, offset: 0, returned: 0, hasMore: false },
  }),
  "/api/notifications/unread-count": () => ({ success: true, unreadCount: 0 }),
};

// Take control of open pages immediately so the very first navigation after
// registration is already mocked (this is an audit helper, not app code).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const handler = ROUTES[url.pathname];
  if (!handler) return;

  const body = JSON.stringify(handler());

  event.respondWith(
    (async () => {
      if (SLOW_MS > 0) {
        await new Promise((resolve) => setTimeout(resolve, SLOW_MS));
      }
      return new Response(body, {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    })(),
  );
});
