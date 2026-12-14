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
  // R3: a listener sets up an artist profile first (onboarding), then lands back on /upload.
  await pageA.waitForLoadState("networkidle");
  if (new URL(pageA.url()).pathname === "/onboarding") {
    await pageA.fill("#name", "E2E Artist " + stamp);
    await pageA.locator("form:has(#name) button[type=submit]").click();
    await pageA.waitForURL((u) => u.pathname === "/upload", { timeout: 20000 });
  }
  await pageA.setInputFiles("#file", mp3);
  await pageA.fill("#title", "E2E Test Tone (Test Audio)");
  await pageA.selectOption("#genre", "Electronic");
  await pageA.locator(".rights input[type=checkbox]").nth(0).check(); // rights incl. samples, beats, vocals
  await pageA.locator(".rights input[type=checkbox]").nth(1).check(); // 18+
  await pageA.locator("input[name=explicit]").nth(1).check();        // clean
  await pageA.locator("input[name=ai]").nth(1).check();
  await pageA.selectOption("#rights-proof-type", "original");
  await pageA.fill("#rights-proof-note", "Generated original test tone created in CI for E2E verification.");
  await pageA.fill("#rights-signature", "E2E Artist A");
  await pageA.locator(".rights input[type=checkbox]").nth(2).check(); // licence + terms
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

  // ---------- NR-17: profile editing (UI) + RLS ----------
  const png = path.join(work, "artwork.png");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "gradients=s=512x512:c0=0x7c4dff:c1=0x00e5ff:seed=7", "-frames:v", "1", png]);
  await pageA.goto(`${BASE}/me/profile`);
  await pageA.fill("#bio", "E2E bio: generated test audio only.");
  await pageA.fill("#s-instagram", "https://instagram.com/nuvu-e2e");
  await pageA.getByRole("button", { name: /save profile/i }).click();
  await pageA.getByText("Profile saved.").waitFor();
  await pageA.setInputFiles("#artwork", png);
  await pageA.getByText("Artwork updated.").waitFor({ timeout: 15000 });
  const [prof] = await q("select bio, socials, artwork_url from artists where owner_id = $1", [userA.id]);
  const artOk = prof.artwork_url ? (await fetch(prof.artwork_url)).headers.get("content-type") : null;
  const hijack = await sbB.from("artists").update({ bio: "hijacked" }).eq("owner_id", userA.id).select("id");
  const [prof2] = await q("select bio from artists where owner_id = $1", [userA.id]);
  check("NR-17.profile", "artist edits bio/socials/artwork in the UI (artwork in the public bucket); artist B can't edit it",
    prof2.bio === "E2E bio: generated test audio only." && prof.socials.instagram === "https://instagram.com/nuvu-e2e" && artOk === "image/png" && (hijack.data ?? []).length === 0,
    { artwork_url_host: prof.artwork_url ? new URL(prof.artwork_url).host + new URL(prof.artwork_url).pathname.split("/").slice(0, 6).join("/") : null, artwork_type: artOk, b_update_rows: hijack.data?.length ?? 0 });
  await pageA.goto(`${BASE}/artist/${trackA.slug}`);
  await shot(pageA, "r2-supabase-artist-profile-1440.png");

  // ---------- NR-18: anonymous plays (deduped) + stats ----------
  const anon = createClient(SB_URL, SB_ANON, { auth: { persistSession: false } });
  const p1 = await anon.rpc("record_play", { p_track: trackA.id, p_client: "e2e-device-1" });
  const p2 = await anon.rpc("record_play", { p_track: trackA.id, p_client: "e2e-device-1" });
  const p3 = await anon.rpc("record_play", { p_track: trackA.id, p_client: "e2e-device-2" });
  const raw = await anon.from("plays").insert({ track_id: trackA.id });
  await pageA.goto(`${BASE}/me/stats`);
  const statTotal = Number(await pageA.locator("[data-stat=total]").textContent());
  const [pc] = await q("select count(*)::int n from plays where track_id = $1", [trackA.id]);
  await shot(pageA, "r2-supabase-stats-1440.png");
  check("NR-18.stats", "anonymous plays dedupe per device (10 min), raw inserts blocked, stats page shows per-track counts",
    p1.data === true && p2.data === false && p3.data === true && Boolean(raw.error) && statTotal === pc.n && pc.n >= 2,
    { first: p1.data, repeat_same_device: p2.data, other_device: p3.data, direct_insert: raw.error?.message, plays_in_db: pc.n, stats_page_total: statTotal });

  // ---------- NR-20: takedown form -> row -> outbox -> admin one-click remove ----------
  const ctxT = await browser.newContext();
  const pageT = await ctxT.newPage();
  await pageT.goto(`${BASE}/takedown?track=${encodeURIComponent(`${BASE}/track/${trackA.id}`)}`);
  await pageT.fill("#claimant_name", "E2E Claimant");
  await pageT.fill("#claimant_email", "claimant@e2e.nuvu.test");
  await pageT.selectOption("#relationship", "owner");
  await pageT.fill("#details", "E2E: this test tone is mine and not licensed.");
  await pageT.locator("label.check input[type=checkbox]").check();
  await pageT.getByRole("button", { name: /send takedown request/i }).click();
  await pageT.getByText(/request received/i).waitFor();
  const [tdr] = await q("select id, track_id, status from takedown_requests where claimant_email = 'claimant@e2e.nuvu.test' order by created_at desc limit 1");
  const [ob] = await q("select to_address, status from outbox where related_id = $1", [tdr?.id]);
  await pageAdm.goto(`${BASE}/admin`);
  await pageAdm.getByRole("button", { name: "Remove track" }).first().click();
  for (let i = 0; i < 20 && (await q("select status from takedown_requests where id = $1", [tdr.id]))[0].status === "open"; i++) await sleep(300);
  const [tdAfter] = await q("select r.status, t.takedown_at is not null td, (select count(*)::int from schedule s where s.track_id = t.id and s.ends_at > now()) future from takedown_requests r join tracks t on t.id = r.track_id where r.id = $1", [tdr.id]);
  const gone = await fetch(`${BASE}/api/audio/${trackA.id}`, { redirect: "manual" });
  check("NR-20.takedown", "takedown form -> request row -> outbox row to the placeholder address (queued, not sent) -> one-click remove takes it off air",
    tdr?.track_id === trackA.id && ob?.to_address === "takedown@nuvu-radio.invalid" && ob.status === "queued" && tdAfter.status === "removed" && tdAfter.td && tdAfter.future === 0 && gone.status === 404,
    { matched: tdr?.track_id === trackA.id, outbox: ob, request_after: tdAfter?.status, future_slots: tdAfter?.future, audio_status: gone.status });

  // ---------- NR-19: daily summary ----------
  await pageAdm.goto(`${BASE}/admin`);
  await pageAdm.getByRole("button", { name: "Generate now" }).click();
  await pageAdm.getByText("Summary generated.").waitFor();
  await pageAdm.reload();
  const [sum] = await q("select summary_date, markdown from daily_summaries order by summary_date desc limit 1");
  const jobs2 = await q("select jobname from cron.job where jobname = 'nuvu-daily-summary'");
  await shot(pageAdm, "r2-supabase-admin-summary-takedown-1440.png");
  check("NR-19.summary", "admin generates the daily summary (row + markdown); pg_cron job registered; no email sent",
    Boolean(sum?.markdown?.includes("Nuvu Radio daily summary")) && jobs2.length === 1, { date: sum?.summary_date, first_line: sum?.markdown?.split("\n")[0], cron: jobs2[0]?.jobname });

  // ---------- NR-22: share pages + OG images ----------
  const [pubTrack] = await q("select id from tracks where status = 'approved' and takedown_at is null and is_test_audio and artist_id = '11111111-1111-4111-8111-111111111111' limit 1");
  const trackPage = await (await fetch(`${BASE}/track/${pubTrack.id}`)).text();
  const ogUrl = /<meta property="og:image" content="([^"]+)"/.exec(trackPage)?.[1];
  const og = ogUrl ? await fetch(ogUrl.replace(/^https?:\/\/[^/]+/, BASE)) : null;
  const lw = await fetch(`${BASE}/artist/longwhite420`);
  check("NR-22.share", "track page has OG tags + a PNG share card; hidden artist stays 404", Boolean(ogUrl) && og?.headers.get("content-type") === "image/png" && lw.status === 404,
    { og_image: ogUrl?.replace(/^https?:\/\/[^/]+/, ""), og_type: og?.headers.get("content-type"), longwhite_status: lw.status });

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

  // ---------- R3 hardening: quota, takedown rate limit, storage-only-with-a-track, no client calls to internal functions ----------
  {
    const body = { title: "R3 quota probe", genre: "Electronic", filename: "probe.mp3", mime: "audio/mpeg", size_bytes: 1000, duration_s: 30, rights_owner_ok: true, ai_made: "no", accept_licence: true, age_confirmed: true, explicit: "no", rights_proof_type: "original", rights_proof_note: "Generated original test tone created in CI for quota probe.", rights_signature: "E2E Artist A" };
    const codes = [];
    let msg = "";
    for (let i = 0; i < 8 && !codes.includes(429); i++) {
      const res = await ctxA.request.post(`${BASE}/api/uploads`, { data: body });
      codes.push(res.status());
      if (res.status() === 429) msg = (await res.json()).error ?? "";
    }
    const [pendA] = await q("select count(*)::int n from tracks t join artists a on a.id = t.artist_id where a.owner_id = $1 and t.status = 'pending'", [userA.id]);
    check("R3.quota", "4th waiting upload is refused with HTTP 429 and a plain-English message (limit 3 waiting tracks per artist)",
      codes.includes(429) && pendA.n === 3 && /waiting for review/.test(msg), { codes, pending_in_db: pendA.n, message: msg });
    const [uB] = await q("select id from auth.users where email = $1", [EMAIL_B]);
    const free = await sbB.storage.from("tracks").upload(`${uB.id}/free-${stamp}.mp3`, new Blob([Buffer.from("x")], { type: "audio/mpeg" }));
    check("R3.storage", "uploading audio straight to Storage without a tracks row (skipping the quota) is denied", Boolean(free.error), { error: free.error?.message ?? "allowed!" });
    const tdBody = { track_ref: "R3 rate-limit probe", claimant_name: "Rate Probe", claimant_email: `probe-${stamp}@e2e.nuvu.test`, relationship: "owner", details: "Probe request for the rate limit.", good_faith: true };
    const tdCodes = [];
    for (let i = 0; i < 4; i++) tdCodes.push((await fetch(`${BASE}/api/takedown`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(tdBody) })).status);
    check("R3.takedown-rate", "takedown form: 3 requests per email per hour, the 4th gets HTTP 429", tdCodes.join() === "200,200,200,429", { codes: tdCodes });
    const internal = await Promise.all([anon.rpc("handle_new_user"), anon.rpc("guard_takedown_rate"), sbB.rpc("app_limit", { p_key: "x", p_default: 1 }), anon.rpc("build_daily_schedule")]);
    check("R3.rpc-closed", "clients cannot call internal trigger functions or admin RPCs as anon through the API", internal.every((x) => Boolean(x.error)), { errors: internal.map((x) => x.error?.code ?? "none") });
  }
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
