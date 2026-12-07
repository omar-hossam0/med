const fs = require("fs");
const path = require("path");
const root = process.argv[2];
const backend = path.join(root, "Backend");

const MOUNTS = {
  authRoutes: "/api/auth",
  adminRoutes: "/api/admin",
  adminExtensionRoutes: "/api/admin",
  patientRoutes: "/api/patient",
  doctorRoutes: "/api/doctor",
  staffRoutes: "/api/staff",
  notificationRoutes: "/api/notifications",
  referenceRoutes: "/api/reference",
  internalAgentRoutes: "/api/internal/agents",
};

const PLACEHOLDER = "\u0001";

/** Turn a client URL fragment into a comparable string: `${...}` becomes one segment. */
function toShape(fragment) {
  return fragment.replace(/\$\{[^}]*\}/g, PLACEHOLDER).replace(/\$\{[^}]*$/g, PLACEHOLDER);
}

/** Regex that matches a client URL shape against one endpoint path. */
function endpointRegex(endpointPath) {
  const escaped = endpointPath
    .split("/")
    .map((seg) => (seg.startsWith(":") ? "[^/]+" : seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    .join("/");
  return new RegExp("^" + escaped + "(?:[" + PLACEHOLDER + "?].*)?$");
}

// ---- endpoints ----
const endpoints = [];
for (const [file, mount] of Object.entries(MOUNTS)) {
  const router = require(path.join(backend, "routes", file + ".js"));
  for (const layer of router.stack || []) {
    if (!layer.route) continue;
    for (const m of Object.keys(layer.route.methods)) {
      endpoints.push({ mount, file, method: m.toUpperCase(), path: (mount + layer.route.path).replace(/\/+$/, "") || mount });
    }
  }
}
for (const e of endpoints) e.regex = endpointRegex(e.path);

function matchEndpoint(method, shape) {
  const candidates = endpoints.filter((e) => e.method === method && e.regex.test(shape));
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.path.length - a.path.length);
  return candidates[0];
}

// ---- client functions in src/lib/api ----
const API_DIR = path.join(root, "src/lib/api");
function methodFromBlock(block) {
  if (/method:\s*["']DELETE["']/.test(block)) return "DELETE";
  if (/method:\s*["']PUT["']/.test(block)) return "PUT";
  if (/method:\s*["']PATCH["']/.test(block)) return "PATCH";
  if (/method:\s*["']POST["']/.test(block)) return "POST";
  if (/\bjson\s*\(/.test(block)) return "POST";
  if (/\bpatch\s*\(/.test(block)) return "PATCH";
  if (/\bdel\s*\(/.test(block)) return "DELETE";
  if (/\bput\s*\(/.test(block)) return "PUT";
  return "GET";
}

const clientFns = [];
for (const file of fs.readdirSync(API_DIR).filter((f) => f.endsWith(".ts"))) {
  const lines = fs.readFileSync(path.join(API_DIR, file), "utf8").split(/\r?\n/);
  let obj = null;
  let fn = null;
  let block = [];
  let standalone = null;
  const flush = () => {
    if (!fn) return;
    const text = block.join("\n");
    const p = text.match(/["'`](\/api\/[^"'`]*)/);
    if (p) {
      const method = methodFromBlock(text);
      const shape = toShape(p[1]);
      const ep = matchEndpoint(method, shape);
      clientFns.push({
        obj: obj || "module",
        fn,
        method,
        shape,
        endpoint: ep ? ep.path : null,
        source: file,
        standalone: !obj,
      });
    }
    block = [];
  };
  for (const line of lines) {
    const o = line.match(/^export const (\w+)\s*=\s*\{/);
    if (o) { flush(); obj = o[1]; fn = null; continue; }
    if (obj && /^\};\s*$/.test(line)) { flush(); obj = null; fn = null; continue; }
    const s = line.match(/^export (?:async )?function (\w+)/);
    if (s) { flush(); obj = null; fn = s[1]; standalone = true; block = []; continue; }
    if (standalone && /^\}\s*$/.test(line)) { flush(); fn = null; standalone = false; continue; }
    if (!obj && !standalone) continue;
    const f = obj && line.match(/^\s{2}([a-zA-Z_]\w*)\s*[:(]/);
    if (f) { flush(); fn = f[1]; }
    if (fn) block.push(line);
  }
  flush();
}

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "node_modules" && e.name !== ".next") walk(full, acc);
    } else if (/\.(tsx?|jsx?)$/.test(e.name)) acc.push(full);
  }
  return acc;
}
const appFiles = walk(path.join(root, "src")).filter((f) => !f.includes(path.join("lib", "api")));
const corpus = appFiles.map((f) => fs.readFileSync(f, "utf8")).join("\n");

for (const c of clientFns) {
  // Calls are often chained across lines (`adminApi\n  .listDirectory()`), so
  // whitespace around the dot must be tolerated.
  c.called = c.standalone
    ? new RegExp("\\b" + c.fn + "\\s*\\(").test(corpus)
    : new RegExp("\\b" + c.obj + "\\s*\\.\\s*" + c.fn + "\\s*\\(").test(corpus);
}

// ---- direct fetch() calls ----
const directCalls = [];
for (const file of appFiles) {
  const src = fs.readFileSync(file, "utf8");
  const re = /fetch\(\s*["'`](\/api\/[^"'`]*)/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const window = src.slice(m.index, m.index + 320);
    const mm = window.match(/method:\s*["'](\w+)["']/);
    const method = mm ? mm[1].toUpperCase() : "GET";
    const shape = toShape(m[1]);
    const ep = matchEndpoint(method, shape);
    directCalls.push({ method, shape, endpoint: ep ? ep.path : null, source: path.relative(root, file).replace(/\\/g, "/") });
  }
}

const byObj = {};
for (const c of clientFns) {
  byObj[c.obj] = byObj[c.obj] || { total: 0, called: 0 };
  byObj[c.obj].total += 1;
  if (c.called) byObj[c.obj].called += 1;
}
console.log("CLIENT FUNCTIONS BY OBJECT");
for (const [o, v] of Object.entries(byObj)) {
  console.log("  " + o.padEnd(20) + v.total + " total, " + v.called + " called, " + (v.total - v.called) + " unused");
}
console.log("  TOTAL " + clientFns.length + ", called " + clientFns.filter((c) => c.called).length +
  ", direct fetch() " + directCalls.length);

const unmatched = clientFns.filter((c) => !c.endpoint);
if (unmatched.length) {
  console.log("\nCLIENT FUNCTIONS THAT MATCH NO ENDPOINT:");
  unmatched.forEach((c) => console.log("  " + c.obj + "." + c.fn + " " + c.method + " " + c.shape));
}

const rows = endpoints.map((e) => {
  const matches = clientFns.filter((c) => c.endpoint === e.path && c.method === e.method);
  const direct = directCalls.filter((c) => c.endpoint === e.path && c.method === e.method);
  return { mount: e.mount, method: e.method, path: e.path, client: matches.length, direct: direct.length,
    called: matches.some((m) => m.called) || direct.length > 0 };
});

const perMount = {};
for (const r of rows) {
  const m = (perMount[r.mount] = perMount[r.mount] || { total: 0, wired: 0, clientUnused: 0, noClient: 0 });
  m.total += 1;
  if (r.called) m.wired += 1;
  else if (r.client > 0) m.clientUnused += 1;
  else m.noClient += 1;
}

console.log("\nENDPOINT WIRING BY MOUNT");
let T = { total: 0, wired: 0, clientUnused: 0, noClient: 0 };
for (const [mount, v] of Object.entries(perMount)) {
  console.log("  " + mount.padEnd(24) + String(v.total).padStart(3) + " | wired " + String(v.wired).padStart(3) +
    " | client unused " + String(v.clientUnused).padStart(3) + " | no client " + String(v.noClient).padStart(3));
  T.total += v.total; T.wired += v.wired; T.clientUnused += v.clientUnused; T.noClient += v.noClient;
}
console.log("  " + "TOTAL".padEnd(24) + String(T.total).padStart(3) + " | wired " + String(T.wired).padStart(3) +
  " | client unused " + String(T.clientUnused).padStart(3) + " | no client " + String(T.noClient).padStart(3));

const dump = (title, list) => {
  console.log("\n" + title + " (" + list.length + ")");
  list.forEach((r) => console.log("  " + r.method.padEnd(6) + r.path));
};
dump("CLIENT FUNCTION EXISTS BUT NEVER CALLED", rows.filter((r) => !r.called && r.client > 0));
dump("NO CLIENT FUNCTION AND NO DIRECT CALL", rows.filter((r) => r.client === 0 && r.direct === 0));

fs.writeFileSync(path.join(root, "wiring.json"), JSON.stringify({ endpoints: rows, clientFns, directCalls }, null, 2));
