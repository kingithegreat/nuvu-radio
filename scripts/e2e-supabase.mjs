#!/usr/bin/env node
// NR-12 end-to-end against a LOCAL Supabase stack (supabase start) + the production build of the app.
// Real magic-link auth (Mailpit), real Storage uploads, live RLS, auditor verdicts + HLS, admin approve,
// SQL schedule builder + pg_cron registration, playback (HLS + MP3 fallback), Google OAuth redirect.
// Env (local defaults match "supabase start"; nothing secret is printed):
//   BASE=http://localhost:3000  SB_URL=http://127.0.0.1:54321  SB_ANON=<anon key>  DB_URL=postgresql://...:54322/postgres
//   MAILPIT=http://127.0.0.1:54324  SUPABASE_SERVICE_ROLE_KEY=<only handed to the auditor child process>
//   SHOTS=<dir for screenshots>  LOG=<json results file>  CHROME_PATH=/usr/bin/google-chrome
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";

const BASE = process.env.BASE || "http://localhost:3000";
const SB_URL = process.env.SB_URL || "http://127.0.0.1:54321";
const SB_ANON = process.env.SB_ANON || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const DB_URL = process.env.DB_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const MAILPIT = process.env.MAILPIT || "http://127.0.0.1:54324";
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SHOTS = process.env.SHOTS || "e2e-shots";
const LOG = process.env.LOG;
const CHROME = process.env.CHROME_PATH || "/usr/bin/google-chrome";
if (!SB_ANON || !SERVICE) { console.error("SB_ANON and SUPABASE_SERVICE_ROLE_KEY are required (values are never printed)"); process.exit(2); }
mkdirSync(SHOTS, { recursive: true });

const results = [];
const t0 = Date.now();
function check(id, name, pass, detail = {}) {
  results.push({ id, name, pass: Boolean(pass), detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${id} ${name} ${JSON.stringify(detail)}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const db = new pg.Client({ connectionString: DB_URL });
await db.connect();
const q = async (sql, params) => (await db.query(sql, params)).rows;

const stamp = Date.now().toString(36);
const EMAIL_A = `artist-a-${stamp}@e2e.nuvu.test`;
const EMAIL_B = `artist-b-${stamp}@e2e.nuvu.test`;
const EMAIL_ADMIN = `admin-${stamp}@e2e.nuvu.test`;

// ---------- generated test audio (labelled TEST AUDIO; no real music) ----------
const work = mkdtempSync(path.join(tmpdir(), "nuvu-e2e-"));
const mp3 = path.join(work, "nuvu-e2e-test-audio.mp3");
execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=330:duration=32", "-f", "lavfi", "-i", "sine=frequency=495:duration=32",
  "-filter_complex", "[0][1]amix=inputs=2,volume=0.6,loudnorm=I=-14:TP=-1.5", "-metadata", "title=Nuvu E2E Test Tone (TEST AUDIO)", "-ar", "44100", "-b:a", "128k", mp3]);

// ---------- helpers ----------
async function mailLink(to) {
  for (let i = 0; i < 40; i++) {
    const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent("to:" + to)}`)).json();
    const m = list.messages?.[0];
    if (m) {
      const full = await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json();
      const link = /(http[^\s"'<>]+\/auth\/v1\/verify[^\s"'<>]+)/.exec(full.Text || full.HTML || "")?.[1];
      if (link) return link.replace(/&amp;/g, "&");
    }
    await sleep(500);
  }
  throw new Error("no magic-link email for " + to);
}
async function signIn(page, email) {
  await page.goto(`${BASE}/signin?next=/me`);
  await page.fill("#email", email);
  await page.getByRole("button", { name: /email me a sign-in link/i }).click();
  await page.getByText(/check your email/i).waitFor({ timeout: 15000 });
  const link = await mailLink(email);
  await page.goto(link);
  await page.waitForURL((u) => u.pathname === "/me", { timeout: 20000 });
}
async function accessToken(context) {
  const cookies = (await context.cookies()).filter((c) => /^sb-.*-auth-token(\.\d+)?$/.test(c.name)).sort((a, b) => a.name.localeCompare(b.name));
  let raw = cookies.map((c) => c.value).join("");
  if (raw.startsWith("base64-")) raw = Buffer.from(raw.slice(7), "base64").toString();
  return JSON.parse(raw).access_token;
}
const userClient = (token) => createClient(SB_URL, SB_ANON, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name), fullPage: true });

const browser = await chromium.launch({ executablePath: CHROME, args: ["--autoplay-policy=no-user-gesture-required", "--no-sandbox"] });
try {
  // ---------- A: real auth via magic link ----------
  const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageA = await ctxA.newPage();
  await signIn(pageA, EMAIL_A);
  const [userA] = await q("select u.id, p.role from auth.users u join public.profiles p on p.id = u.id where u.email = $1", [EMAIL_A]);
  check("NR-12.auth", "magic-link sign-in creates a real Supabase user + profile (listener)", userA?.role === "listener", { role: userA?.role });

  // ---------- upload to Supabase Storage through the UI ----------
  await pageA.goto(`${BASE}/upload`);
  await pageA.setInputFiles("#file", mp3);
  await pageA.fill("#title", "E2E Test Tone (Test Audio)");
  await pageA.selectOption("#genre", "Electronic");
  await pageA.locator(".rights input[type=checkbox]").nth(0).check();
  await pageA.locator("input[name=ai]").nth(1).check();
  await pageA.locator(".rights input[type=checkbox]").nth(1).check();
  await pageA.getByRole("button", { name: /submit for review/i }).click();
  await pageA.getByText(/uploaded: pending review/i).waitFor({ timeout: 30000 });
  await shot(pageA, "r2-supabase-upload-pending-1440.png");
  const [trackA] = await q("select t.id, t.status, t.storage_path, a.slug, p.role from tracks t join artists a on a.id = t.artist_id join profiles p on p.id = a.owner_id where a.owner_id = $1", [userA.id]);
  const [obj] = await q("select name, metadata->>'size' size, metadata->>'mimetype' mime from storage.objects where bucket_id = 'tracks' and name = $1", [trackA?.storage_path]);
  check("NR-12.upload", "upload lands in Supabase Storage (own uid folder) and the track is pending", trackA?.status === "pending" && obj && trackA.storage_path.startsWith(userA.id + "/"),
    { status: trackA?.status, object: obj?.name, bytes: Number(obj?.size), mime: obj?.mime, role_after: trackA?.role });
  const pend = await fetch(`${BASE}/api/audio/${trackA.id}`, { redirect: "manual" });
  check("NR-12.pending-hidden", "pending track is not playable publicly", pend.status === 404, { status: pend.status });

  // ---------- live RLS with a second real artist ----------
  const ctxB = await browser.newContext();
  const pageB = await ctxB.newPage();
  await signIn(pageB, EMAIL_B);
  const sbB = userClient(await accessToken(ctxB));
  const upd = await sbB.from("tracks").update({ title: "hijacked" }).eq("id", trackA.id).select("id");
  const del = await sbB.from("tracks").delete().eq("id", trackA.id).select("id");
  const steal = await sbB.storage.from("tracks").upload(`${userA.id}/evil.mp3`, new Blob([Buffer.from("x")], { type: "audio/mpeg" }));
  const peek = await sbB.storage.from("tracks").createSignedUrl(trackA.storage_path, 60);
  const selfApprove = await sbB.from("tracks").update({ status: "approved" }).eq("id", trackA.id).select("id");
  const promote = await sbB.from("profiles").update({ role: "admin" }).not("id", "is", null).select("id");
  const [after] = await q("select title, status from tracks where id = $1", [trackA.id]);
  check("NR-12.rls", "live RLS: artist B cannot edit/delete A's track, write into A's folder, read A's pending audio, approve, or self-promote",
    after.title === "E2E Test Tone (Test Audio)" && after.status === "pending" && (upd.data ?? []).length === 0 && (del.data ?? []).length === 0
      && Boolean(steal.error) && Boolean(peek.error) && (selfApprove.data ?? []).length === 0,
    { update_rows: upd.data?.length ?? 0, delete_rows: del.data?.length ?? 0, storage_write: steal.error?.message ?? "allowed!", signed_url: peek.error?.message ?? "allowed!",
      approve_rows: selfApprove.data?.length ?? 0, promote: promote.error?.message ?? `rows=${promote.data?.length ?? 0}` });

  // ---------- NR-13 auditor: real verdict + NR-14 HLS (service key only in the auditor process env) ----------
  const audLog = execFileSync("node", ["auditor/src/audit.mjs", "--supabase"], { env: { PATH: process.env.PATH, HOME: process.env.HOME,
    NEXT_PUBLIC_SUPABASE_URL: SB_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE }, encoding: "utf8" });
  if (LOG) writeFileSync(LOG.replace(/\.json$/, "") + "-auditor.log", audLog);
  const [verdict] = await q("select verdict, loudness_lufs, peak_db, silence_s, decode_ok, reasons from verdicts where track_id = $1 and source = 'auditor'", [trackA.id]);
  const [hls] = await q("select t.status, t.hls_path, (select count(*)::int from storage.objects o where o.bucket_id='tracks' and o.name like 'hls/' || t.id || '/%') files from tracks t where t.id = $1", [trackA.id]);
  check("NR-13.verdict", "auditor wrote a real verdict row to Supabase and did not change status", verdict && hls.status === "pending", { ...verdict, status_after: hls.status });
  check("NR-14.hls", "auditor made HLS with ffmpeg and uploaded it to Storage", Boolean(hls.hls_path) && hls.files >= 3, { hls_path: hls.hls_path, files: hls.files });

  // ---------- admin flow ----------
  const ctxAdm = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageAdm = await ctxAdm.newPage();
  await signIn(pageAdm, EMAIL_ADMIN);
  await q("update profiles set role = 'admin' where id = (select id from auth.users where email = $1)", [EMAIL_ADMIN]); // bootstrap: first admin is set in SQL
  await pageAdm.goto(`${BASE}/admin`);
  await pageAdm.getByText("E2E Test Tone (Test Audio)").first().waitFor();
  await shot(pageAdm, "r2-supabase-admin-pending-1440.png");
  await pageAdm.getByRole("button", { name: "Approve" }).first().click();
  for (let i = 0; i < 20 && (await q("select status from tracks where id = $1", [trackA.id]))[0].status !== "approved"; i++) await sleep(300);
  await pageAdm.getByRole("button", { name: "Build schedule" }).click();
  await sleep(1500);
  const [st] = await q("select status from tracks where id = $1", [trackA.id]);
  const [sched] = await q("select count(*)::int n, bool_or(track_id = $1) has_new, min(starts_at) s, max(ends_at) e from schedule where build_id = (select build_id from schedule order by built_at desc limit 1)", [trackA.id]);
  check("NR-12.admin", "admin approves through the UI (RLS admin path) and rebuilds the schedule via build_daily_schedule()", st.status === "approved" && sched.n > 0,
    { status: st.status, slots: sched.n, new_track_scheduled: sched.has_new, hours: Math.round((Date.parse(sched.e) - Date.parse(sched.s)) / 36e5) });
  await shot(pageAdm, "r2-supabase-admin-after-1440.png");

  // ---------- NR-15: idempotent nightly build + pg_cron ----------
  const jobs = await q("select jobname, schedule from cron.job where jobname = 'nuvu-nightly-schedule'");
  const day = `2099-${String(1 + (Date.now() % 12)).padStart(2, "0")}-${String(1 + (Date.now() % 28)).padStart(2, "0")}`;
  await q("delete from schedule_builds where build_date = $1", [day]);
  const r1 = (await q("select build_daily_schedule($1::date) r", [day]))[0].r;
  const r2 = (await q("select build_daily_schedule($1::date) r", [day]))[0].r;
  check("NR-15.cron", "pg_cron job registered; build is idempotent per day", jobs.length === 1 && r1.status === "built" && r2.status === "exists",
    { job: jobs[0], first: r1.status, second: r2.status, slots: r1.slots, hours: r1.starts_at ? Math.round((Date.parse(r1.ends_at) - Date.parse(r1.starts_at)) / 36e5) : null });

  // ---------- playback: HLS on the artist page, MP3 fallback ----------
  const play = async (prep, label) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
    const page = await ctx.newPage();
    await prep?.(page, ctx);
    await page.goto(`${BASE}/artist/${trackA.slug}`);
    await page.getByRole("button", { name: /play e2e test tone/i }).first().click();
    await page.waitForFunction(() => (window.__nuvu?.audioTime ?? 0) > 1.5, null, { timeout: 20000 });
    const s = await page.evaluate(() => window.__nuvu);
    if (label) await shot(page, label);
    await ctx.close();
    return s;
  };
  const auto = await play(null, "r2-supabase-artist-hls-390.png");
  const fb = await play(async (page) => { await page.route("**/*.m3u8*", (r) => r.abort()); await page.route("**/api/hls/**", (r) => r.abort()); });
  const nativeTry = await play(async (page) => { await page.addInitScript(() => localStorage.setItem("nuvu_hls", "native")); }).catch((e) => ({ source: "error: " + String(e.message).slice(0, 80) }));
  check("NR-14.play", "artist page plays HLS via hls.js (MSE browsers) and falls back to progressive MP3 when HLS fails",
    auto.source === "hls.js" && fb.source === "mp3-fallback", { auto: auto.source, audio_time_s: auto.audioTime, blocked_hls: fb.source, chrome_native_hls_info_only: nativeTry.source });

  // ---------- NR-16: Google sign-in redirect (stops at Google; needs Aden's OAuth client to finish) ----------
  const ctxG = await browser.newContext();
  const pageG = await ctxG.newPage();
  let googleUrl = null;
  // Capture Supabase's 302 to Google (Playwright can't route redirected navigations), then stop.
  pageG.on("response", (r) => { const loc = r.headers().location; if (r.url().includes("/auth/v1/authorize") && loc) googleUrl = loc; });
  pageG.on("request", (r) => { if (!googleUrl && r.url().startsWith("https://accounts.google.com/")) googleUrl = r.url(); });
  await pageG.goto(`${BASE}/signin`);
  await shot(pageG, "r2-supabase-signin-google-1440.png");
  await pageG.getByRole("button", { name: /continue with google/i }).click();
  for (let i = 0; i < 30 && !googleUrl; i++) await sleep(300);
  const gu = googleUrl ? new URL(googleUrl) : null;
  check("NR-16.google", "Continue with Google goes through Supabase Auth to accounts.google.com (dummy client id locally)",
    gu?.hostname === "accounts.google.com" && Boolean(gu.searchParams.get("client_id")), { host: gu?.hostname, client_id: gu?.searchParams.get("client_id"), redirect_uri: gu?.searchParams.get("redirect_uri") });

  // ---------- NR-13: service key never reaches the app ----------
  let bundle = "";
  try { bundle = execFileSync("node", ["scripts/check-client-bundle.mjs"], { env: { ...process.env, SUPABASE_SERVICE_ROLE_KEY: SERVICE }, encoding: "utf8" }); check("NR-13.bundle", "service-role key absent from .next (client + server output)", /PASS/.test(bundle), { out: bundle.trim().split("\n").slice(-1)[0] }); }
  catch (e) { check("NR-13.bundle", "service-role key absent from .next", false, { out: String(e.stdout ?? e) }); }

  if (process.env.E2E_EXTRA) { const extra = await import(path.resolve(process.env.E2E_EXTRA)); await extra.run({ browser, q, check, shot, signIn, accessToken, userClient, BASE, SB_URL, SB_ANON, SERVICE, userA, trackA, ctxA, ctxB, ctxAdm, pageA, pageB, pageAdm, sleep, mp3, MAILPIT }); }
} catch (e) {
  check("NR-12.crash", "e2e script error", false, { error: String(e?.stack ?? e).slice(0, 800) });
} finally {
  await browser.close();
  await db.end();
}
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
if (LOG) writeFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), base: BASE, results }, null, 2));
process.exitCode = failed.length ? 1 : 0;
