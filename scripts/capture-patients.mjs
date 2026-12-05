/**
 * Screenshot evidence for the Receptionist Patients Management module.
 *
 * Uses the real UI only: the theme is switched by clicking the app's own
 * ThemeToggle and verified by reading `data-theme` back off <html> plus the
 * computed body background. Nothing is forced via setAttribute.
 *
 *   node scripts/capture-patients.mjs
 *
 * Output: docs/frontend-fix/patients/*.png
 */

import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const BASE = process.env.BASE ?? "http://localhost:3000";
const OUT = resolve("docs/frontend-fix/patients");
const PROFILE = resolve(".tmp-cdp-patients");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ chrome -- */

function findChrome() {
  const candidates = [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  ];
  const hit = candidates.find((p) => existsSync(p));
  if (!hit) throw new Error("No Chrome/Edge binary found");
  return hit;
}

function launch() {
  if (existsSync(PROFILE)) rmSync(PROFILE, { recursive: true, force: true, maxRetries: 3 });
  const proc = spawn(
    findChrome(),
    [
      "--headless=new",
      "--remote-debugging-port=9223",
      `--user-data-dir=${PROFILE}`,
      "--hide-scrollbars",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      "--force-device-scale-factor=1",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  return proc;
}

async function cdpTarget() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch("http://127.0.0.1:9223/json/list");
      const list = await res.json();
      const page = list.find((t) => t.type === "page");
      if (page) return page;
    } catch {
      /* not up yet */
    }
    await sleep(150);
  }
  throw new Error("CDP target never appeared");
}

class Client {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.onopen = () => res();
      this.ws.onerror = (e) => rej(e);
    });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: r, reject: j } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? j(new Error(JSON.stringify(msg.error))) : r(msg.result);
      }
    };
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

/* ------------------------------------------------------------------- shots -- */

const SHOTS = [];

async function main() {
  await mkdir(OUT, { recursive: true });
  const proc = launch();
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

  const evaluate = async (expression) => {
    const res = await client.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? "evaluate failed");
    return res.result.value;
  };

  const goto = async (url) => {
    await client.send("Page.navigate", { url });
    for (let i = 0; i < 160; i += 1) {
      try {
        if ((await evaluate("document.readyState")) === "complete") break;
      } catch {
        /* navigating */
      }
      await sleep(120);
    }
    await sleep(900);
  };

  // Register the audit service worker on /login so protected receptionist
  // routes render. We keep the cookie too because /admin/* middleware still
  // requires it before the client-side guard even loads.
  await goto(`${BASE}/login`);
  await evaluate(
    `(async()=>{localStorage.setItem('medora-theme','light');await navigator.serviceWorker.register('/__audit-sw.js');await navigator.serviceWorker.ready;return true})()`
  );
  await goto(`${BASE}/login`);
  const setViewport = (width, height) =>
    client.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 700,
    });

  /** Switches theme through the real toggle and proves it took effect. */
  const applyTheme = async (theme) => {
    // ThemeToggle renders a disabled "Theme toggle" placeholder until the
    // ThemeProvider has mounted; wait for the real, clickable one.
    for (let i = 0; i < 40; i += 1) {
      const ready = await evaluate(
        `!!document.querySelector('button[aria-label="Switch to Dark Mode"], button[aria-label="Switch to Light Mode"]')`,
      );
      if (ready) break;
      await sleep(200);
    }

    const current = await evaluate(`document.documentElement.getAttribute('data-theme') || 'light'`);
    if (current !== theme) {
      const label = theme === "dark" ? "Switch to Dark Mode" : "Switch to Light Mode";
      const clicked = await evaluate(`(()=>{const b=document.querySelector('button[aria-label="${label}"]');if(!b)return false;b.click();return true})()`);
      if (!clicked) throw new Error(`ThemeToggle "${label}" not found on ${await evaluate("location.pathname")}`);
      await sleep(450);
    }
    const state = await evaluate(
      `({theme: document.documentElement.getAttribute('data-theme'), body: getComputedStyle(document.body).backgroundColor})`,
    );
    if (state.theme !== theme) throw new Error(`theme mismatch: wanted ${theme}, got ${state.theme}`);
    return state;
  };

  // Robust React-controlled input filler: set native value, then dispatch
  // both input and change events so the component state updates.
  const fillInput = async (sel, value) => {
    await evaluate(`(()=>{
      const el = ${sel};
      if (!el) return false;
      const proto = window.HTMLInputElement || window.HTMLTextAreaElement;
      const descriptor = Object.getOwnPropertyDescriptor(proto.prototype, 'value');
      if (descriptor && descriptor.set) descriptor.set.call(el, ${JSON.stringify(value)});
      else el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
  };

  const selectOption = async (labelRe) => {
    await evaluate(`(()=>{
      const o=[...document.querySelectorAll('[role="option"]')].find(x=>${labelRe}.test(x.textContent));
      if(o){ o.click(); return true; }
      return false;
    })()`);
  };

  const clickBtnByText = async (re) => {
    await evaluate(`(()=>{
      const b=[...document.querySelectorAll('button')].find(x=>${re}.test(x.textContent.trim()));
      if(b){ b.click(); return true; }
      return false;
    })()`);
  };

  const shot = async (name) => {
    const { data } = await client.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
    await writeFile(resolve(OUT, `${name}.png`), Buffer.from(data, "base64"));
    SHOTS.push(name);
    process.stdout.write(`  ✓ ${name}\n`);
  };

  const closeAnyModal = async () => {
    await evaluate(`(()=>{const b=document.querySelector('button[aria-label="Close"]');if(b)b.click();return true})()`);
    await sleep(300);
  };

  const themeState = {};

  /* ---- 1. Patients Directory ------------------------------------------- */
  await setViewport(1440, 960);
  await goto(`${BASE}/receptionist/patients`);
  themeState.light = await applyTheme("light");
  await shot("01-directory-light-1440");

  themeState.dark = await applyTheme("dark");
  await shot("02-directory-dark-1440");

  /* ---- 2. Register Patient wizard, step 1 ------------------------------ */
  await applyTheme("light");
  await goto(`${BASE}/receptionist/patients`);
  await clickBtnByText(/^Register Patient/);
  await sleep(500);
  await shot("03-register-step1-light");

  // Fill step 1 and advance so the remaining steps are evidenced too.
  await fillInput(`document.querySelector('input[placeholder="Enter full name"]')`, "Hana Ibrahim");
  await fillInput(`document.querySelector('input[type="date"]')`, "1994-09-12");
  await evaluate(`(()=>{const b=document.querySelector('#register-gender'); if(b)b.click(); return true;})()`);
  await sleep(350);
  await selectOption(/Female/);
  await sleep(300);
  await clickBtnByText(/^Next/);
  await sleep(400);
  await shot("04-register-step2-light");

  await fillInput(`document.querySelector('input[placeholder="Enter phone number"]')`, "0111 555 8899");
  await fillInput(`document.querySelector('input[placeholder="Enter email address"]')`, "hana.ibrahim@email.com");
  await sleep(200);
  await clickBtnByText(/^Next/);
  await sleep(400);
  await shot("05-register-step3-review-light");

  await clickBtnByText(/Confirm Registration/);
  await sleep(1200);
  await shot("06-register-result-light");

  await applyTheme("dark");
  await shot("07-register-result-dark");
  await closeAnyModal();

  /* ---- 3. Patient details, both tabs ---------------------------------- */
  await closeAnyModal();
  await setViewport(1440, 960);
  await goto(`${BASE}/receptionist/patients/p1`);
  await applyTheme("light");
  await shot("08-details-info-light");

  await applyTheme("dark");
  await shot("09-details-info-dark");

  await applyTheme("light");
  await goto(`${BASE}/receptionist/patients/p1?tab=appointments`);
  await shot("10-details-appointments-light");

  await applyTheme("dark");
  await shot("11-details-appointments-dark");

  /* ---- 4. Edit Patient Information ------------------------------------ */
  await applyTheme("light");
  await goto(`${BASE}/receptionist/patients/p1`);
  await clickBtnByText(/Edit Information/);
  await sleep(500);
  await shot("12-edit-modal-light");

  await applyTheme("dark");
  await shot("13-edit-modal-dark");
  await closeAnyModal();

  /* ---- 5. Booking wizard with a preselected patient ------------------- */
  await setViewport(1440, 960);
  await closeAnyModal();
  await goto(`${BASE}/receptionist/appointments?patient=p1`);
  await applyTheme("light");
  await sleep(600);
  await shot("14-booking-preselected-light");

  await applyTheme("dark");
  await shot("15-booking-preselected-dark");
  await closeAnyModal();

  /* ---- 6. Responsive sweep on the directory --------------------------- */
  await setViewport(1440, 960);
  await goto(`${BASE}/receptionist/patients`);
  await applyTheme("light");

  for (const [name, w, h] of [
    ["320", 320, 760],
    ["390", 390, 844],
    ["768", 768, 900],
    ["1024", 1024, 780],
    ["2560", 2560, 1200],
  ]) {
    await setViewport(w, h);
    await sleep(450);
    await shot(`16-directory-responsive-${name}`);
  }

  /* ---- 7. Overview entry points --------------------------------------- */
  await setViewport(1440, 960);
  await goto(`${BASE}/receptionist/overview`);
  await applyTheme("dark");
  await shot("17-overview-dark");
  await applyTheme("light");
  await shot("18-overview-light");

  /* ---- 8. Details at mobile width ------------------------------------- */
  await setViewport(390, 844);
  await goto(`${BASE}/receptionist/patients/p1`);
  await applyTheme("dark");
  await shot("19-details-mobile-dark");
  await applyTheme("light");
  await shot("20-details-mobile-light");

  await writeFile(
    resolve(OUT, "theme-proof.json"),
    JSON.stringify({ capturedAt: new Date().toISOString(), themeState, shots: SHOTS }, null, 2),
  );

  console.log(`\n${SHOTS.length} screenshots written to ${OUT}`);
  console.log("theme proof:", JSON.stringify(themeState));

  client.ws.close();
  proc.kill();
}

main().catch((err) => {
  console.error("capture failed:", err);
  process.exit(1);
});
