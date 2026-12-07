const fs = require("fs");
const path = require("path");
const dir = path.join(__dirname, "routes");
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".js"));
const out = {};
for (const f of files) {
  let r;
  try { r = require(path.join(dir, f)); } catch (e) { out[f] = { error: e.message }; continue; }
  const list = [];
  const walk = (stack, prefix) => {
    for (const layer of stack) {
      if (layer.route) {
        const p = prefix + layer.route.path;
        for (const m of Object.keys(layer.route.methods)) list.push(`${m.toUpperCase()} ${p}`);
      } else if (layer.name === "router" && layer.handle && layer.handle.stack) {
        walk(layer.handle.stack, prefix + (layer.regexp && layer.regexp.source !== "^\\/?(?=\\/|$)" ? "(sub)" : ""));
      }
    }
  };
  walk(r.stack || [], "");
  out[f] = { count: list.length, routes: list.sort() };
}
let total = 0;
for (const [f, v] of Object.entries(out)) {
  if (v.error) { console.log(`${f}: ERROR ${v.error}`); continue; }
  total += v.count;
  console.log(`${f}: ${v.count}`);
  v.routes.forEach((x) => console.log("   " + x));
}
console.log("TOTAL", total);
