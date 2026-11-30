/**
 * Capture the landing intro + the care-flow section.
 *
 * Usage: node scripts/capture-landing-motion.mjs
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const CHROME =
  process.env.CHROME_PATH ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL ?? "http://localhost:3111";
const OUT_DIR =
  process.env.OUT_DIR ?? path.join(process.cwd(), "docs", "landing-motion");
const PORT = Number(process.env.CDP_PORT ?? 9566);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "medora-motion-"));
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
      "--window-size=1440,1000",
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

    const viewport = (width, height) =>
      client.send("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: width < 700,
      });

    const setTheme = (theme) =>
      evaluate(
        `localStorage.setItem('medora-theme','${theme}');document.documentElement.setAttribute('data-theme','${theme}');true`,
      );

    /* ---------------- intro (first visit of the session) ---------------- */
    await viewport(1440, 1000);
    // Fresh browser profile → sessionStorage is empty and the theme defaults to
    // Light, so the first load plays the splash exactly as a new visitor sees it.
    await client.send("Page.navigate", { url: `${BASE}/` });
    await sleep(700);
    await snap("intro-1-burst.png");
    await sleep(1500);
    await snap("intro-2-trace.png");
    await sleep(1400);
    await snap("intro-3-wordmark.png");
    await sleep(2200);
    await snap("intro-4-after.png");

    // Design-review frame: replay the intro and freeze it before the exit so
    // the panel can be inspected at full opacity. Test-time override only —
    // the application itself is untouched.
    await evaluate(
      "sessionStorage.removeItem('medora-intro');document.documentElement.removeAttribute('data-intro');true",
    );
    await client.send("Page.navigate", { url: `${BASE}/` });
    await sleep(180);
    await evaluate(
      `(()=>{const s=document.createElement('style');s.id='freeze-intro';
        s.textContent='html[data-intro="skip"] .medora-intro{display:grid!important}.medora-intro{animation:none!important;opacity:1!important;visibility:visible!important}';
        document.head.appendChild(s);return true})()`,
    );
    await sleep(500);
    await snap("intro-frozen-light.png");

    // Same frame in Dark Mode.
    await evaluate(
      "localStorage.setItem('medora-theme','dark');document.documentElement.setAttribute('data-theme','dark');true",
    );
    await sleep(250);
    await snap("intro-frozen-dark.png");
    console.log("frozen splash captured");
    console.log("intro frames captured");

    // Second navigation in the same session must NOT show it.
    await client.send("Page.navigate", { url: `${BASE}/` });
    await sleep(500);
    const repeat = await evaluate(
      `(()=>{const el=document.querySelector('.medora-intro');
        return {inDom: Boolean(el),
                display: el ? getComputedStyle(el).display : 'none',
                scrollLocked: document.documentElement.classList.contains('intro-lock'),
                scrollable: document.documentElement.scrollHeight > window.innerHeight};})()`,
    );
    console.log("repeat visit:", JSON.stringify(repeat));

    /* ---------------- care flow ---------------- */
    const shotFlow = async (tag) => {
      await evaluate(
        `document.getElementById('care-flow').scrollIntoView({block:'center'});true`,
      );
      await sleep(1200);
      await snap(`care-flow-${tag}.png`);
    };

    await viewport(1440, 1000);
    for (const theme of ["light", "dark"]) {
      await setTheme(theme);
      await client.send("Page.navigate", { url: `${BASE}/` });
      await sleep(2200);
      await shotFlow(`${theme}-1440`);
      console.log("captured care flow", theme, 1440);
    }

    await viewport(390, 844);
    for (const theme of ["light", "dark"]) {
      await setTheme(theme);
      await client.send("Page.navigate", { url: `${BASE}/` });
      await sleep(2200);
      await shotFlow(`${theme}-390`);
      console.log("captured care flow", theme, 390);
    }

    /* ---------------- overflow check ---------------- */
    for (const width of [360, 390, 768, 1024, 1440, 1920]) {
      await viewport(width, width < 700 ? 844 : 1000);
      await client.send("Page.navigate", { url: `${BASE}/` });
      await sleep(1600);
      const overflow = await evaluate(
        "(()=>{const d=document.documentElement;return d.scrollWidth-d.clientWidth})()",
      );
      console.log(`overflow @${width}px =`, overflow);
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
