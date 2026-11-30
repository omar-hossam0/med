/**
 * Screenshot harness for the two new patient pages.
 *
 * Intercepts only the read-only patient API routes at the network layer
 * (CDP `Fetch` domain) so the pages render without a live backend session.
 * No service worker, no app-side mocking.
 *
 * This verifies LAYOUT AND THEME only — it is not a live-backend check.
 *
 * Usage: node scripts/capture-profile-settings.mjs
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const CHROME =
  process.env.CHROME_PATH ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL ?? "http://localhost:3111";
const OUT_DIR =
  process.env.OUT_DIR ?? path.join(process.cwd(), "docs", "patient-profile-settings");
const PORT = Number(process.env.CDP_PORT ?? 9533);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const USER = {
  id: "audit-user",
  full_name: "Audit User",
  email: "audit@medora.local",
  status: "active",
  roles: ["patient"],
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
  "/api/auth/me": { authenticated: true, user: USER },
  "/api/patient/profile": { success: true, profile: PROFILE },
  "/api/patient/dashboard": { success: true, dashboard: DASHBOARD },
  "/api/notifications": {
    success: true,
    notifications: [],
    unreadCount: 0,
    pagination: { total: 0, limit: 10, offset: 0, returned: 0, hasMore: false },
  },
  "/api/notifications/unread-count": { success: true, unreadCount: 0 },
  "/api/auth/security": {
    success: true,
    security: {
      email: "audit@medora.local",
      emailVerified: false,
      emailVerifiedAt: null,
      hasPassword: true,
      activeSessions: 2,
      mfa: { available: false, enabled: false },
      emailChange: { available: false },
      passwordChange: { available: true },
    },
  },
  "/api/auth/sessions": {
    success: true,
    sessions: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        current: true,
        createdAt: "2026-11-30T11:37:37.373Z",
        expiresAt: "2026-12-07T11:37:37.372Z",
        device: null,
        lastActiveAt: null,
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        current: false,
        createdAt: "2026-11-25T08:38:46.856Z",
        expiresAt: "2026-12-02T08:38:46.855Z",
        device: null,
        lastActiveAt: null,
      },
    ],
  },
};

function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "medora-ps-"));
  const proc = spawn(
    CHROME,
    [
      "--headless=new",
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      "--hide-scrollbars",
      "--window-size=1440,900",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  return { proc, profile };
}

async function cdpTarget() {
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === "page");
      if (page) return page;
    } catch {
      /* not up yet */
    }
    await sleep(250);
  }
  throw new Error("Chrome DevTools endpoint did not start");
}

class Client {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });
    this.ws.onmessage = (msg) => {
      const data = JSON.parse(msg.data);
      if (data.id && this.pending.has(data.id)) {
        const { resolve, reject } = this.pending.get(data.id);
        this.pending.delete(data.id);
        if (data.error) reject(new Error(data.error.message));
        else resolve(data.result);
        return;
      }
      if (data.method) {
        const handler = this.listeners.get(data.method);
        if (handler) handler(data.params);
      }
    };
  }
  on(method, handler) {
    this.listeners.set(method, handler);
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { proc, profile } = launch();
  try {
    const target = await cdpTarget();
    const client = new Client(target.webSocketDebuggerUrl);
    await client.ready;
    await client.send("Page.enable");
    await client.send("Runtime.enable");
    await client.send("Network.enable");
    await client.send("Network.setCacheDisabled", { cacheDisabled: true });
    await client.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await client.send("Network.setCookie", {
      name: "medora_session",
      value: "audit",
      domain: "localhost",
      path: "/",
    });

    // Intercept only the patient read endpoints.
    client.on("Fetch.requestPaused", async (params) => {
      const url = new URL(params.request.url);
      const body = ROUTES[url.pathname];
      try {
        if (body) {
          await client.send("Fetch.fulfillRequest", {
            requestId: params.requestId,
            responseCode: 200,
            responseHeaders: [
              { name: "Content-Type", value: "application/json" },
              { name: "Cache-Control", value: "no-store" },
            ],
            body: Buffer.from(JSON.stringify(body)).toString("base64"),
          });
        } else {
          await client.send("Fetch.continueRequest", { requestId: params.requestId });
        }
      } catch {
        /* request already resolved */
      }
    });
    await client.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/*" }] });

    const evaluate = async (expression) => {
      const res = await client.send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (res.exceptionDetails) throw new Error("evaluate failed");
      return res.result.value;
    };

    const snap = async (file) => {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const shot = await client.send("Page.captureScreenshot", {
            format: "png",
            captureBeyondViewport: false,
          });
          fs.writeFileSync(path.join(OUT_DIR, file), Buffer.from(shot.data, "base64"));
          return;
        } catch (err) {
          if (attempt === 2) throw err;
          await sleep(700);
        }
      }
    };

    const goto = async (url) => {
      await client.send("Page.navigate", { url });
      for (let i = 0; i < 80; i += 1) {
        await sleep(250);
        try {
          if ((await evaluate("document.readyState")) === "complete") break;
        } catch {
          /* context swapping during navigation */
        }
      }
      await sleep(1200);
    };

    const viewport = (width, height) =>
      client.send("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: width < 700,
      });

    // Warm-up so the first capture is not a compile screen.
    await goto(`${BASE}/patient/profile`);
    await goto(`${BASE}/patient/settings`);

    const targets = [
      { name: "profile", url: `${BASE}/patient/profile` },
      { name: "settings", url: `${BASE}/patient/settings` },
    ];

    // --- responsive overflow sweep -------------------------------------
    const sweep = [];
    for (const width of [360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
      await viewport(width, width < 700 ? 844 : 1000);
      for (const theme of ["light", "dark"]) {
        await evaluate(
          `localStorage.setItem('medora-theme','${theme}');document.documentElement.setAttribute('data-theme','${theme}');true`,
        );
        for (const t of targets) {
          await goto(t.url);
          const overflow = await evaluate(
            `(()=>{const d=document.documentElement;return d.scrollWidth-d.clientWidth})()`,
          );
          sweep.push({ page: t.name, theme, width, overflow });
        }
      }
    }
    const bad = sweep.filter((row) => row.overflow > 0);
    console.log(
      `overflow sweep: ${sweep.length} renders, ${bad.length} with horizontal overflow`,
    );
    for (const row of bad) {
      console.log(`  OVERFLOW ${row.page} ${row.theme} ${row.width}px = +${row.overflow}px`);
    }

    for (const [width, height, tag] of [
      [1440, 1000, "1440"],
      [390, 844, "390"],
    ]) {
      await viewport(width, height);
      for (const theme of ["light", "dark"]) {
        await evaluate(
          `localStorage.setItem('medora-theme','${theme}');document.documentElement.setAttribute('data-theme','${theme}');true`,
        );
        for (const t of targets) {
          await goto(t.url);
          await snap(`${t.name}-${theme}-${tag}.png`);
          console.log("captured", t.name, theme, tag);
        }
      }
    }
    // --- edit mode ----------------------------------------------------
    await viewport(1440, 1000);
    await evaluate(
      `localStorage.setItem('medora-theme','light');document.documentElement.setAttribute('data-theme','light');true`,
    );
    await goto(`${BASE}/patient/profile`);
    const clicked = await evaluate(
      `(()=>{const b=[...document.querySelectorAll('button')].find(el=>el.textContent.trim()==='Edit Profile');if(!b)return false;b.click();return true})()`,
    );
    console.log("edit mode clicked:", clicked);
    await sleep(900);
    await snap("profile-edit-light-1440.png");
    console.log("captured profile edit mode");

    // Password dialog
    await goto(`${BASE}/patient/settings`);
    const opened = await evaluate(
      `(()=>{const b=[...document.querySelectorAll('button')].find(el=>el.textContent.trim()==='Change');if(!b)return false;b.click();return true})()`,
    );
    await sleep(700);
    await snap("settings-password-dialog-light-1440.png");
    console.log("password dialog opened:", opened);

    // Sessions dialog
    await goto(`${BASE}/patient/settings`);
    const openedSessions = await evaluate(
      `(()=>{const b=[...document.querySelectorAll('button')].find(el=>el.textContent.trim()==='Manage');if(!b)return false;b.click();return true})()`,
    );
    await sleep(700);
    await snap("settings-sessions-dialog-light-1440.png");
    console.log("sessions dialog opened:", openedSessions);
  } finally {
    proc.kill();
    await sleep(400);
    try {
      fs.rmSync(profile, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
