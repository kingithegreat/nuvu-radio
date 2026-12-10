#!/usr/bin/env node
// NR-13: proves the Supabase service-role key is NOT in the built app (client bundle or server output).
// Checks: (1) the actual key value if SUPABASE_SERVICE_ROLE_KEY is set in this shell (value never printed),
// (2) any JWT whose payload says role=service_role, (3) Supabase secret keys (sb_secret_...),
// (4) the env var name SUPABASE_SERVICE_ROLE_KEY anywhere in .next/static (client code must never reference it).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] || ".next");
if (!existsSync(root)) { console.error(`no build at ${root} — run npm run build first`); process.exit(2); }
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const jwt = /eyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g;
const findings = [];
let files = 0, bytes = 0;
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) { if (name !== "cache") walk(p); continue; }
    if (!/\.(js|mjs|cjs|json|html|rsc|txt|map|css|body|meta)$/.test(name) || st.size > 20e6) continue;
    const text = readFileSync(p, "utf8");
    files++; bytes += st.size;
    const rel = path.relative(root, p);
    const isClient = rel.startsWith("static" + path.sep);
    if (key && text.includes(key)) findings.push(`${rel}: contains the service-role key value`);
    for (const m of text.matchAll(jwt)) {
      try { if (JSON.parse(Buffer.from(m[1], "base64url").toString()).role === "service_role") findings.push(`${rel}: service_role JWT`); } catch { /* not JSON */ }
    }
    if (/sb_secret_[A-Za-z0-9_-]{10,}/.test(text)) findings.push(`${rel}: Supabase secret key (sb_secret_)`);
    if (isClient && text.includes("SUPABASE_SERVICE_ROLE_KEY")) findings.push(`${rel}: client code references SUPABASE_SERVICE_ROLE_KEY`);
  }
}
walk(root);
console.log(`check:bundle scanned ${files} files (${(bytes / 1e6).toFixed(1)} MB) under ${path.relative(process.cwd(), root) || root}; key-value check: ${key ? "on" : "off (key not in this env)"}`);
if (findings.length) { console.error("FAIL: service-role secret material found:\n" + [...new Set(findings)].join("\n")); process.exit(1); }
console.log("PASS: no service-role key, service_role JWT or sb_secret key in the build output");
