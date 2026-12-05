/**
 * Medora — Dark/Light theme contrast audit (developer tool).
 *
 * Launches a headless Chrome/Edge instance, renders every implemented route in
 * both themes at a desktop viewport, measures computed text contrast, flags any
 * dark-on-dark foreground, and writes screenshots + a JSON report.
 *
 * Usage:  node scripts/audit-theme.mjs
 * Requires the Next dev server on http://localhost:3000.
 *
 * The `/api/auth/me` session is mocked by `public/__audit-sw.js` (temporary
 * audit helper) so protected routes can be inspected without a backend.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const CHROME =
  process.env.CHROME_PATH ??
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const OUT_DIR =
  process.env.OUT_DIR ?? path.join(process.cwd(), ".test-artifacts", "emerald-night");
const PORT = 9333;

const ROUTES = [
  ["landing", "/"],
  ["login", "/login"],
  ["signup", "/signup"],
  ["activate", "/activate"],
  ["workspace", "/workspace"],
  ["doctor-dashboard", "/doctor/dashboard"],
  ["doctor-appointments", "/doctor/appointments"],
  ["doctor-patients", "/doctor/patients"],
  ["doctor-patient-profile", "/doctor/patients/pt-omar"],
  ["doctor-consultation", "/doctor/consultation"],
  ["doctor-consultation-run", "/doctor/consultation/apt-03"],
  ["doctor-medical-ai", "/doctor/medical-ai"],
  ["admin-dashboard", "/admin/dashboard"],
  ["admin-users", "/admin/users"],
  ["admin-users-new", "/admin/users/new"],
  ["admin-doctors-staff", "/admin/doctors-staff"],
  ["admin-departments", "/admin/departments"],
  ["admin-ai-monitoring", "/admin/ai-monitoring"],
  ["patient-dashboard", "/patient/dashboard"],
  ["patient-appointments", "/patient/appointments"],
  ["patient-my-doctors", "/patient/my-doctors"],
  ["patient-medical-records", "/patient/medical-records"],
  ["patient-lab-results", "/patient/lab-results"],
  ["patient-lab-result-detail", "/patient/lab-results/lab-cbc"],
  ["patient-prescriptions", "/patient/prescriptions"],
  ["patient-prescription-detail", "/patient/prescriptions/rx-vitd"],
];

const AUDIT = String.raw`(() => {
  const parse=(c)=>{const m=c.match(/rgba?\(([^)]+)\)/);if(!m)return null;const p=m[1].split(',').map(Number);return {r:p[0],g:p[1],b:p[2],a:p.length>3?p[3]:1};};
  const lum=(c)=>{const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b);};
  const contrast=(a,b)=>{const l1=lum(a),l2=lum(b);return (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);};
  const blend=(fg,bg)=>({r:fg.r*fg.a+bg.r*(1-fg.a),g:fg.g*fg.a+bg.g*(1-fg.a),b:fg.b*fg.a+bg.b*(1-fg.a),a:1});
  const bodyBg=parse(getComputedStyle(document.body).backgroundColor)||{r:255,g:255,b:255,a:1};
  const base={r:bodyBg.r,g:bodyBg.g,b:bodyBg.b,a:1};
  function bgOf(el){let node=el,layers=[];while(node&&node!==document.documentElement){const s=getComputedStyle(node);const c=parse(s.backgroundColor);if(c&&c.a>0){layers.push(c);if(c.a>=0.999)break;}node=node.parentElement;}let b=base;for(let i=layers.length-1;i>=0;i--)b=blend(layers[i],b);return b;}
  const out=[];const els=document.querySelectorAll('body *');
  for(const el of els){
    const hasText=[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim().length>0);
    if(!hasText)continue;
    const s=getComputedStyle(el);
    if(s.display==='none'||s.visibility==='hidden')continue;
    const rect=el.getBoundingClientRect();if(rect.width<2||rect.height<2)continue;
    if(parseFloat(s.opacity)<0.2)continue;
    const fg=parse(s.color);if(!fg||fg.a===0)continue;
    const bg=bgOf(el);const fgc=fg.a<1?blend(fg,bg):fg;
    const ratio=contrast(fgc,bg);const fs=parseFloat(s.fontSize);const fw=parseInt(s.fontWeight)||400;
    const large=fs>=24||(fs>=18.66&&fw>=700);const need=large?3:4.5;const dark=lum(fgc)<0.18;
    if(ratio<need||dark){out.push({tag:el.tagName.toLowerCase(),cls:(el.className||'').toString().slice(0,110),text:(el.textContent||'').trim().replace(/\s+/g,' ').slice(0,60),color:s.color,bg:'rgb('+Math.round(bg.r)+','+Math.round(bg.g)+','+Math.round(bg.b)+')',ratio:Math.round(ratio*100)/100,fs,fw,dark});}
  }
  const seen=new Set();const uniq=[];for(const o of out){const k=o.color+'|'+o.bg+'|'+o.text.slice(0,18);if(seen.has(k))continue;seen.add(k);uniq.push(o);}
  return JSON.stringify({count:out.length,unique:uniq.length,items:uniq.slice(0,40)});
})()`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "medora-audit-"));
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
      "--window-size=1440,960",
      "about:blank",
    ],
    { stdio: "ignore" }
  );
  return { proc, profile };
}

async function cdpTarget() {
  for (let i = 0; i < 60; i++) {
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
    this.events = new Map();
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
      } else if (data.method && this.events.has(data.method)) {
        for (const fn of this.events.get(data.method)) fn(data.params);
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
  on(method, fn) {
    if (!this.events.has(method)) this.events.set(method, []);
    this.events.get(method).push(fn);
  }
  once(method, timeout = 20000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout ${method}`)), timeout);
      const fn = (params) => {
        clearTimeout(timer);
        const arr = this.events.get(method);
        arr.splice(arr.indexOf(fn), 1);
        resolve(params);
      };
      this.on(method, fn);
    });
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { proc, profile } = launch();
  const report = { generatedAt: new Date().toISOString(), routes: {} };
  try {
    const target = await cdpTarget();
    const client = new Client(target.webSocketDebuggerUrl);
    await client.ready;
    await client.send("Page.enable");
    await client.send("Runtime.enable");
    await client.send("Network.enable");
    await client.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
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
      if (res.exceptionDetails) {
        throw new Error(res.exceptionDetails.exception?.description ?? "evaluate failed");
      }
      return res.result.value;
    };

    const goto = async (url) => {
      const loaded = client.once("Page.loadEventFired");
      await client.send("Page.navigate", { url });
      await loaded;
      await sleep(1400);
    };

    // Bootstrap: origin, service worker mock, theme storage.
    await goto(`${BASE}/login`);
    await evaluate(`(async()=>{localStorage.setItem('medora-theme','dark');await navigator.serviceWorker.register('/__audit-sw.js');await navigator.serviceWorker.ready;return true})()`);
    await goto(`${BASE}/login`);

    for (const [name, route] of ROUTES) {
      report.routes[name] = {};
      for (const theme of ["dark", "light"]) {
        await evaluate(`localStorage.setItem('medora-theme','${theme}');document.documentElement.setAttribute('data-theme','${theme}');true`);
        await goto(`${BASE}${route}`);
        const themeNow = await evaluate(`document.documentElement.getAttribute('data-theme')`);
        const result = JSON.parse(await evaluate(AUDIT));
        report.routes[name][theme] = { themeNow, ...result };
        const shot = await client.send("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: false,
        });
        fs.writeFileSync(
          path.join(OUT_DIR, `${theme}-${name}.png`),
          Buffer.from(shot.data, "base64")
        );
        const failing = result.items.filter((i) => i.dark || i.ratio < (i.fs >= 24 || (i.fs >= 18.66 && i.fw >= 700) ? 3 : 4.5));
        console.log(
          `${theme.padEnd(5)} ${name.padEnd(30)} fails=${String(result.count).padStart(2)}` +
            (failing.length ? "  " + failing.slice(0, 3).map((f) => `"${f.text}" ${f.ratio}`).join(" | ") : "")
        );
      }
    }
    fs.writeFileSync(
      path.join(OUT_DIR, "contrast-report.json"),
      JSON.stringify(report, null, 2)
    );
  } finally {
    proc.kill();
    await sleep(500);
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
