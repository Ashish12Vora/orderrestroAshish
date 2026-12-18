/* eslint-disable @typescript-eslint/no-require-imports -- a CommonJS startup script by design */
// Next.js bakes the /api and /socket.io rewrite destinations into the build
// (see next.config.ts), so BACKEND_URL cannot simply be read at runtime. This
// runs before the server starts: when BACKEND_URL is set in the container's
// environment and differs from the address baked at build time, it rewrites
// that address inside the standalone output. Unset (the default) = no change.
const fs = require("node:fs");
const path = require("node:path");

const BAKED = process.env.BACKEND_URL_BAKED || "http://backend:4000";
const wanted = (process.env.BACKEND_URL || "").trim().replace(/\/+$/, "");
if (!wanted || wanted === BAKED) process.exit(0);
if (!/^https?:\/\/[^\s"'\\]+$/.test(wanted)) {
  console.error(`BACKEND_URL "${wanted}" is not a valid http(s) URL; keeping ${BAKED}`);
  process.exit(0);
}

const root = path.resolve(__dirname, "..");
const targets = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (p.includes(`${path.sep}.next${path.sep}static`)) continue;
      walk(p);
    } else if (/\.(json|js|cjs|mjs)$/.test(e.name)) targets.push(p);
  }
};
walk(path.join(root, ".next"));
targets.push(path.join(root, "server.js"));

let changed = 0;
for (const f of targets) {
  if (!fs.existsSync(f)) continue;
  const src = fs.readFileSync(f, "utf8");
  if (!src.includes(BAKED)) continue;
  fs.writeFileSync(f, src.split(BAKED).join(wanted));
  changed++;
}
console.log(`BACKEND_URL: rewrote ${changed} file(s) from ${BAKED} to ${wanted}`);
