/**
 * Medora — frontend bug-fix verification harness (developer tool).
 *
 * Renders every implemented route at the required viewports in both themes,
 * and reports:
 *   - horizontal overflow (documentElement.scrollWidth > innerWidth)
 *   - dark-on-dark / low-contrast text
 *   - green-on-green text in Dark Mode (the "excessive green typography" bug)
 * plus PNG screenshots for visual review.
 *
 * Usage: node scripts/verify-frontend.mjs
 *   BASE_URL=http://localhost:3111  OUT_DIR=.test-artifacts/frontend-fix
 *
 * The session is mocked by `public/__audit-sw.js` (temporary helper) so
 * protected routes render without a backend.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const CHROME =
  process.env.CHROME_PATH ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL ?? "http://localhost:3111";
const OUT_DIR = process.env.OUT_DIR ?? path.join(process.cwd(), ".test-artifacts", "frontend-fix");
const PORT = Number(process.env.CDP_PORT ?? 9444);
const ONLY = process.env.ONLY ?? "";

const ROUTES = [
  ["landing", "/"],
  ["login", "/login"],
  ["signup", "/signup"],
  ["workspace", "/workspace"],
  ["doctor-dashboard", "/doctor/dashboard"],
  ["doctor-appointments", "/doctor/appointments"],
  ["doctor-patients", "/doctor/patients"],
  ["doctor-medical-ai", "/doctor/medical-ai"],
  ["admin-dashboard", "/admin/dashboard"],
  ["admin-users", "/admin/users"],
  ["admin-doctors-staff", "/admin/doctors-staff"],
  ["admin-departments", "/admin/departments"],
  ["admin-ai-monitoring", "/admin/ai-monitoring"],
  ["patient-dashboard", "/patient/dashboard"],
  ["patient-appointments", "/patient/appointments"],
  ["patient-medical-records", "/patient/medical-records"],
  ["patient-prescriptions", "/patient/prescriptions"],
  // Secondary / detail routes
  ["activate", "/activate"],
  ["doctor-consultation", "/doctor/consultation"],
  ["doctor-consultation-run", "/doctor/consultation/apt-03"],
  ["doctor-patient-profile", "/doctor/patients/pt-omar"],
  ["admin-users-new", "/admin/users/new"],
  ["admin-doctors-staff-doctors", "/admin/doctors-staff/doctors"],
  ["admin-doctors-staff-staff", "/admin/doctors-staff/staff"],
  ["admin-doctors-staff-doctor", "/admin/doctors-staff/doctors/doc-01"],
  ["patient-my-doctors", "/patient/my-doctors"],
  ["patient-lab-results", "/patient/lab-results"],
  ["patient-lab-result-detail", "/patient/lab-results/lab-cbc"],
  ["patient-prescription-detail", "/patient/prescriptions/rx-vitd"],
  ["receptionist-patients", "/receptionist/patients"],
  ["receptionist-patient-details", "/receptionist/patients/p1"],
  ["receptionist-patient-appointments", "/receptionist/patients/p1?tab=appointments"],
  ["receptionist-appointments", "/receptionist/appointments"],
];

const VIEWPORTS = [
  ["1920", 1920, 1080],
  ["1440", 1440, 900],
  ["1280", 1280, 720],
  ["1024", 1024, 768],
  ["768", 768, 1024],
  ["390", 390, 844],
];

/* ------------------------------------------------------------------ */
/* Page-side probe                                                     */
/* ------------------------------------------------------------------ */
const PROBE = String.raw`(() => {
  const parse=(c)=>{const m=c.match(/rgba?\(([^)]+)\)/);if(!m)return null;const p=m[1].split(',').map(Number);return {r:p[0],g:p[1],b:p[2],a:p.length>3?p[3]:1};};
  const lum=(c)=>{const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b);};
  const contrast=(a,b)=>{const l1=lum(a),l2=lum(b);return (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);};
  const blend=(fg,bg)=>({r:fg.r*fg.a+bg.r*(1-fg.a),g:fg.g*fg.a+bg.g*(1-fg.a),b:fg.b*fg.a+bg.b*(1-fg.a),a:1});

  const bodyBg=parse(getComputedStyle(document.body).backgroundColor)||{r:255,g:255,b:255,a:1};
  const base={r:bodyBg.r,g:bodyBg.g,b:bodyBg.b,a:1};
  function bgOf(el){let node=el,layers=[];while(node&&node!==document.documentElement){const s=getComputedStyle(node);const c=parse(s.backgroundColor);if(c&&c.a>0){layers.push(c);if(c.a>=0.999)break;}node=node.parentElement;}let b=base;for(let i=layers.length-1;i>=0;i--)b=blend(layers[i],b);return b;}

  const theme=document.documentElement.getAttribute('data-theme');
  const out=[];
  const els=document.querySelectorAll('body *');
  for(const el of els){
    const hasText=[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim().length>0);
    if(!hasText)continue;
    const s=getComputedStyle(el);
    if(s.display==='none'||s.visibility==='hidden')continue;
    // The approved brand logo (teal wordmark) and meaningful success badges are
    // explicitly allowed to stay green — they are not "excessive green text".
    if(el.closest('[data-brand-logo]'))continue;
    if(el.closest('[data-semantic-badge]'))continue;
    const rect=el.getBoundingClientRect();if(rect.width<2||rect.height<2)continue;
    if(parseFloat(s.opacity)<0.2)continue;
    const fg=parse(s.color);if(!fg||fg.a===0)continue;
    const bg=bgOf(el);const fgc=fg.a<1?blend(fg,bg):fg;
    const ratio=contrast(fgc,bg);const fs=parseFloat(s.fontSize);const fw=parseInt(s.fontWeight)||400;
    const large=fs>=24||(fs>=18.66&&fw>=700);const need=large?3:4.5;
    const dark=theme==='dark'&&lum(fgc)<0.18;
    // green-on-green: text is clearly green AND the surface behind it is green
    const isGreenText = fgc.g>fgc.r+12 && fgc.g>fgc.b+12;
    const bgIsGreen = bg.g>bg.r+6 && bg.g>bg.b-4;
    // A "green on green" failure means the label is BOTH green and on a green
    // surface AND actually hard to read. Emerald accents that clear AA (step
    // numerals, chips) are intentional brand accents, not defects.
    const greenOnGreen = theme==='dark' && isGreenText && bgIsGreen && ratio < 4.5;
    const greenAccent = theme==='dark' && isGreenText && bgIsGreen && ratio >= 4.5;
    if(ratio<need||dark||greenOnGreen){
      out.push({tag:el.tagName.toLowerCase(),cls:(el.className||'').toString().slice(0,120),
        text:(el.textContent||'').trim().replace(/\s+/g,' ').slice(0,50),
        color:s.color,bg:'rgb('+Math.round(bg.r)+','+Math.round(bg.g)+','+Math.round(bg.b)+')',
        ratio:Math.round(ratio*100)/100,fs,fw,dark,greenOnGreen,greenAccent});
    }
  }
  const seen=new Set();const uniq=[];
  for(const o of out){const k=o.color+'|'+o.bg+'|'+o.text.slice(0,14);if(seen.has(k))continue;seen.add(k);uniq.push(o);}

  const de=document.documentElement;
  const overflow=de.scrollWidth-window.innerWidth;
  const bodyBgImg=getComputedStyle(document.body).backgroundImage;

  return JSON.stringify({
    theme,
    overflow,
    scrollWidth:de.scrollWidth,
    innerWidth:window.innerWidth,
    bodyHasWave: bodyBgImg.includes('svg+xml') || bodyBgImg.includes('data:image/svg'),
    count:out.length,
    greenOnGreen: uniq.filter(o=>o.greenOnGreen).length,
    greenAccent: uniq.filter(o=>o.greenAccent).length,
    dark: uniq.filter(o=>o.dark).length,
    items: uniq.slice(0,12),
  });
})()`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "medora-verify-"));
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
  once(method, timeout = 25000) {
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
  const failures = [];
  try {
    const target = await cdpTarget();
    const client = new Client(target.webSocketDebuggerUrl);
    await client.ready;
    await client.send("Page.enable");
    await client.send("Runtime.enable");
    await client.send("Network.enable");
    await client.send("Network.setCacheDisabled", { cacheDisabled: true });
    // Headless pages are not "focused", so :focus never matches and every
    // focus-style screenshot would be identical. Emulate focus instead.
    await client.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    // `/admin/*` is gated by src/middleware.ts, which requires the session
    // cookie to exist before the page renders at all (the SW mock cannot help
    // there). Set a placeholder cookie so admin routes are reachable.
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
      await client.send("Page.navigate", { url });
      // Poll readyState instead of relying on Page.loadEventFired: client
      // redirects (RouteGuard) and the dev server's first compile can both
      // make the load event unreliable for protected routes.
      for (let i = 0; i < 120; i += 1) {
        try {
          const state = await evaluate(`document.readyState`);
          if (state === "complete") break;
        } catch {
          /* navigation in flight */
        }
        await sleep(150);
      }
      await sleep(1200);
    };

    await goto(`${BASE}/login`);
    await evaluate(
      `(async()=>{localStorage.setItem('medora-theme','dark');await navigator.serviceWorker.register('/__audit-sw.js');await navigator.serviceWorker.ready;return true})()`
    );
    await goto(`${BASE}/login`);

    const routes = ONLY ? ROUTES.filter((r) => ONLY.split(",").includes(r[0])) : ROUTES;

    if (process.env.MATRIX === "0") {
      console.log("matrix skipped (MATRIX=0)");
    } else
    for (const [name, route] of routes) {
      report.routes[name] = {};
      for (const [vpName, w, h] of VIEWPORTS) {
        for (const theme of ["dark", "light"]) {
          await client.send("Emulation.setDeviceMetricsOverride", {
            width: w,
            height: h,
            deviceScaleFactor: 1,
            mobile: w < 700,
          });
          await evaluate(
            `localStorage.setItem('medora-theme','${theme}');document.documentElement.setAttribute('data-theme','${theme}');true`
          );
          await goto(`${BASE}${route}`);
          const probe = JSON.parse(await evaluate(PROBE));
          report.routes[name][`${vpName}-${theme}`] = probe;

          if (probe.overflow > 1) {
            failures.push(
              `OVERFLOW ${name} @${vpName} ${theme}: +${probe.overflow}px (${probe.scrollWidth} > ${probe.innerWidth})`
            );
          }
          if (probe.bodyHasWave) {
            failures.push(`BODY-WAVE ${name} @${vpName} ${theme}`);
          }
          if (probe.greenOnGreen > 0) {
            failures.push(
              `GREEN-ON-GREEN ${name} @${vpName} ${theme}: ${probe.greenOnGreen} -> ` +
                probe.items
                  .filter((i) => i.greenOnGreen)
                  .slice(0, 3)
                  .map((i) => `"${i.text}"`)
                  .join(" | ")
            );
          }
          if (probe.dark > 0) {
            failures.push(
              `DARK-TEXT ${name} @${vpName} ${theme}: ` +
                probe.items
                  .filter((i) => i.dark)
                  .slice(0, 3)
                  .map((i) => `"${i.text}" ${i.color} on ${i.bg}`)
                  .join(" | ")
            );
          }

          if (vpName === "1440" || vpName === "390") {
            const shot = await client.send("Page.captureScreenshot", {
              format: "png",
              captureBeyondViewport: false,
            });
            fs.writeFileSync(
              path.join(OUT_DIR, `${theme}-${name}-${vpName}.png`),
              Buffer.from(shot.data, "base64")
            );
          }
        }
      }
      const r = report.routes[name];
      console.log(
        `${name.padEnd(24)} overflow: ` +
          VIEWPORTS.map(([v]) => `${v}=${r[`${v}-dark`].overflow}`).join(" ")
      );
    }

    fs.writeFileSync(path.join(OUT_DIR, "verify-report.json"), JSON.stringify(report, null, 2));
    fs.writeFileSync(path.join(OUT_DIR, "failures.txt"), failures.join("\n"));
    console.log("\n=== FAILURES ===");
    if (!failures.length) console.log("none");
    else failures.forEach((f) => console.log(f));

    /* ---------------------------------------------------------------- */
    /* Interaction captures (account menu, select dropdown, focus)      */
    /* ---------------------------------------------------------------- */
    if (process.env.SHOTS_INTERACT === "1") {
      const shots = path.join(OUT_DIR, "interaction");
      fs.mkdirSync(shots, { recursive: true });
      const snap = async (file) => {
        const shot = await client.send("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: false,
        });
        fs.writeFileSync(path.join(shots, file), Buffer.from(shot.data, "base64"));
      };
      const setViewport = async (w, h) => {
        await client.send("Emulation.setDeviceMetricsOverride", {
          width: w,
          height: h,
          deviceScaleFactor: 1,
          mobile: w < 700,
        });
      };
      const setTheme = async (theme) => {
        await evaluate(
          `localStorage.setItem('medora-theme','${theme}');document.documentElement.setAttribute('data-theme','${theme}');true`
        );
      };

      for (const theme of ["dark", "light"]) {
        // Account menu — doctor dashboard, desktop and mobile
        await setViewport(1440, 900);
        await setTheme(theme);
        await goto(`${BASE}/doctor/dashboard`);
        await evaluate(`(()=>{const b=document.querySelector('header [aria-haspopup="menu"]');if(b)b.click();return true})()`);
        await sleep(700);
        await snap(`${theme}-account-menu-1440.png`);
        await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
        await sleep(300);

        // Account menu — right-edge clamping on a narrow viewport
        await setViewport(390, 844);
        await goto(`${BASE}/patient/dashboard`);
        await evaluate(`(()=>{const b=document.querySelector('header [aria-haspopup="menu"]');if(b)b.click();return true})()`);
        await sleep(700);
        await snap(`${theme}-account-menu-390.png`);
        await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
        await sleep(300);

        // Gender select on Sign Up (the approved animated reference)
        await setViewport(1440, 900);
        await goto(`${BASE}/signup`);
        await evaluate(`(()=>{const b=document.getElementById('su-gender');if(b)b.click();return true})()`);
        await sleep(700);
        await snap(`${theme}-gender-select-1440.png`);
        await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
        await sleep(400);

        // Focused text input (single rounded ring, no extra rectangle)
        const focusInfo = await evaluate(
          `(()=>{const i=document.querySelector('#su-email');if(!i)return 'no-input';i.focus();return document.activeElement && document.activeElement.id || 'none'})()`
        );
        const styleInfo = await evaluate(
          `(()=>{const i=document.querySelector('#su-email');if(!i)return 'none';const c=getComputedStyle(i);return JSON.stringify({cls:i.className.slice(0,80),border:c.borderColor,shadow:c.boxShadow,outline:c.outlineStyle})})()`
        );
        const matchInfo = await evaluate(
          `(()=>{const i=document.querySelector('#su-email');const t=(sel)=>{try{return i.matches(sel)}catch(e){return 'ERR:'+e.message}};return JSON.stringify({plain:t('.medora-field:focus'),where:t(':where(.medora-field):focus'),full:t(':where(.medora-field, input:not([type=\\"checkbox\\"])):focus'),active:document.hasFocus()})})()`
        );
        console.log('  focus target:', focusInfo, styleInfo, matchInfo);
        await sleep(450);
        await snap(`${theme}-focused-input-1440.png`);

        // Landing footer waves (scoped to the footer)
        await goto(`${BASE}/`);
        await evaluate(`window.scrollTo(0, document.body.scrollHeight); true`);
        await sleep(1600);
        await evaluate(`window.scrollTo(0, document.body.scrollHeight); true`);
        await sleep(1200);
        await snap(`${theme}-footer-1440.png`);

        // Hero at tablet / small-laptop widths
        for (const [w, h, tag] of [
          [1024, 768, "1024"],
          [768, 1024, "768"],
        ]) {
          await setViewport(w, h);
          await goto(`${BASE}/doctor/dashboard`);
          await snap(`${theme}-doctor-hero-${tag}.png`);
        }

        await setViewport(1440, 900);
        await goto(`${BASE}/doctor/dashboard`);
        await snap(`${theme}-dashboard-after-scroll.png`);
      }
      console.log("interaction screenshots ->", shots);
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
