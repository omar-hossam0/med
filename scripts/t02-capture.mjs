#!/usr/bin/env node
/**
 * Task 02 — Doctor UX evidence capture.
 *
 *   node scripts/t02-capture.mjs before|after
 *
 * Signs in as the synthetic Doctor A against the disposable test database and
 * writes screenshots to docs/ux-evidence/task02/<label>/. No real patient data,
 * no cookies or tokens are written to disk (the storage state is kept in memory).
 */
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const label = process.argv[2] || "after";
const BASE = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000";
const OUT = path.join("docs", "ux-evidence", "task02", label);
fs.mkdirSync(OUT, { recursive: true });

const DOCTOR = {
  email: process.env.E2E_DOCTOR_EMAIL || "e2e.doctor@medora.test",
  password: process.env.E2E_DOCTOR_PASSWORD || "E2ePatient!2345",
};
const PATIENT_A = "aa3a1077-ec22-4e33-a870-13d368d808a3";
const APPT_ACTIVE = "e2e00000-0000-4000-8000-000000000203";
const APPT_WAITING = "e2e00000-0000-4000-8000-000000000202";

const PAGES = [
  { name: "dashboard", url: "/doctor/dashboard", wait: "Today's Schedule" },
  { name: "appointments", url: "/doctor/appointments", wait: "My Schedule" },
  { name: "waiting-queue", url: "/doctor/waiting-queue", wait: "Today's Queue" },
  { name: "patients", url: "/doctor/patients", wait: "under your care" },
  { name: "patient-workspace", url: `/doctor/patients/${PATIENT_A}`, wait: "Patient Information" },
  { name: "medical-ai", url: `/doctor/medical-ai?patient=${PATIENT_A}`, wait: "Ask AI" },
  { name: "consultation-list", url: "/doctor/consultation", wait: "Consultation Queues" },
  { name: "consultation-active", url: `/doctor/consultation/${APPT_ACTIVE}`, wait: "Consultation Recording" },
  { name: "consultation-waiting", url: `/doctor/consultation/${APPT_WAITING}`, wait: "Appointment" },
  { name: "availability", url: "/doctor/availability", wait: "Availability" },
];

async function signIn(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.locator("#login-email").fill(DOCTOR.email);
  await page.locator("#login-password").fill(DOCTOR.password);
  await page.getByRole("button", { name: /^Sign In$/i }).click();
  await page.waitForFunction(() => window.location.pathname.startsWith("/doctor"), null, { timeout: 60000 });
  const state = await context.storageState();
  await context.close();
  return state;
}

async function capture(browser, storageState, viewport, theme) {
  const context = await browser.newContext({ viewport, locale: "en-US", storageState });
  await context.addInitScript((value) => {
    try {
      window.localStorage.setItem("medora-theme", value);
    } catch {
      /* ignore */
    }
  }, theme);
  const page = await context.newPage();

  for (const item of PAGES) {
    const suffix = `${item.name}${theme === "dark" ? "-dark" : ""}${viewport.width < 600 ? "-390" : ""}`;
    try {
      await page.goto(`${BASE}${item.url}`, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
      await page.getByText(item.wait, { exact: false }).first().waitFor({ timeout: 12000 }).catch(() => {});
      // Let scroll-reveal animations finish before the full-page capture.
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(500);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(700);
      await page.screenshot({ path: path.join(OUT, `${suffix}.png`), fullPage: true });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      console.log(`${suffix.padEnd(34)} overflow=${overflow}px`);
    } catch (error) {
      console.log(`${suffix.padEnd(34)} FAILED ${error.message.split("\n")[0]}`);
    }
  }
  await context.close();
}

const browser = await chromium.launch();
try {
  const state = await signIn(browser);
  await capture(browser, state, { width: 1280, height: 800 }, "light");
  await capture(browser, state, { width: 1280, height: 800 }, "dark");
  await capture(browser, state, { width: 390, height: 844 }, "light");
} finally {
  await browser.close();
}
