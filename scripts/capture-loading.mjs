/**
 * Medora — one-off capture: session-checking screen + tablet viewports.
 *
 * Registers the delayed session mock, navigates to a guarded route and
 * screenshots the "Checking session…" state before the session resolves.
 *
 * Usage: node scripts/capture-loading.mjs
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const CHROME =
  process.env.CHROME_PATH ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL ?? "http://localhost:3111";
const OUT_DIR = process.env.OUT_DIR ?? path.join(process.cwd(), "docs", "frontend-fix", "final");
const PORT = Number(process.env.CDP_PORT ?? 9466);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "medora-loading-"));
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
    { stdio: "ignore" }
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
      }
    };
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
      const shot = await client.send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      fs.writeFileSync(path.join(OUT_DIR, file), Buffer.from(shot.data, "base64"));
    };

    // Bootstrap: register the SLOW mock and take control of the origin.
    await client.send("Page.navigate", { url: `${BASE}/login` });
    await sleep(2500);
    await evaluate(
      `(async()=>{await navigator.serviceWorker.register('/__audit-sw-slow.js');await navigator.serviceWorker.ready;return true})()`
    );

    for (const [w, h, label] of [
      [1440, 900, "1440"],
      [390, 844, "390"],
    ]) {
      await client.send("Emulation.setDeviceMetricsOverride", {
        width: w,
        height: h,
        deviceScaleFactor: 1,
        mobile: w < 700,
      });

      for (const theme of ["dark", "light"]) {
        await evaluate(
          `localStorage.setItem('medora-theme','${theme}');document.documentElement.setAttribute('data-theme','${theme}');true`
        );
        // Warm the route so the first compile does not eat the delay window.
        await client.send("Page.navigate", { url: `${BASE}/doctor/dashboard` });
        await sleep(4000);

        // Reload and capture while the session is still "checking".
        await client.send("Page.navigate", { url: `${BASE}/doctor/dashboard` });
        await sleep(1100);
        await snap(`${theme}-session-check-${label}.png`);
        console.log("captured", theme, label);
      }
    }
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
