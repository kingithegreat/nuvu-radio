// End-to-end acceptance evidence against a running production build (next build && next start) in DEMO MODE.
// Usage: BASE=http://localhost:3077 SHOTS=/path/to/shots AUDITOR=auditor/src/audit.mjs node scripts/evidence.mjs
// Produces screenshots (1440 desktop, 390 mobile) and a JSON-lines log proving A1, A2, A3, A5, A7, A9 (+ A6 when AUDITOR is set).
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, appendFileSync, existsSync } from "node:fs";
import path from "node:path";

const BASE = process.env.BASE || "http://localhost:3000";
const SHOTS = process.env.SHOTS || "docs/evidence/shots";
const LOG = process.env.LOG || "docs/evidence/e2e-run.log";
const DB = process.env.MOCK_DB || ".data/mock-db.json";
const DEMO = { artist: "00000000-0000-4000-8000-00000000d002", admin: "00000000-0000-4000-8000-00000000d003" };
mkdirSync(SHOTS, { recursive: true });
mkdirSync(path.dirname(LOG), { recursive: true });
writeFileSync(LOG, "");
const results = {};
const log = (check, data) => { const line = JSON.stringify({ at: new Date().toISOString(), check, ...data }); appendFileSync(LOG, line + "\n"); console.log(line); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required", "--no-sandbox"] });
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const MOBILE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
async function ctxAs(device, userId) {
  const ctx = await browser.newContext(device);
  if (userId) await ctx.addCookies([{ name: "nuvu_demo_user", value: userId, url: BASE }]);
  return ctx;
}
async function shot(page, name, full = true) {
  // Full-page captures: dock the fixed player bar at the end of the page so it doesn't float mid-image.
  if (full) await page.addStyleTag({ content: ".player-bar{position:static!important}.site-header{position:static!important}body{padding-bottom:0!important}" }).catch(() => {});
  await page.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: full });
}

// ---------- A1: two browsers 30 s apart, same track, same offset (±2 s) ----------
{
  const a = await (await ctxAs(DESKTOP)).newPage();
  const b = await (await ctxAs(MOBILE)).newPage();
  await a.goto(BASE + "/");
  await a.getByRole("button", { name: /tune in live/i }).click();
  log("A1", { step: "browser A tuned in" });
  await sleep(30_000);
  await b.goto(BASE + "/");
  await b.getByRole("button", { name: /tune in live/i }).click();
  log("A1", { step: "browser B tuned in 30 s later" });
  await sleep(4000);
  const samples = [];
  for (let i = 0; i < 3; i++) {
    const [sa, sb] = await Promise.all([a.evaluate(() => window.__nuvu), b.evaluate(() => window.__nuvu)]);
    const delta = sa.audioTime !== null && sb.audioTime !== null ? Math.abs(sa.audioTime - sb.audioTime) : null;
    samples.push({ a: sa, b: sb, delta_s: delta, same_track: sa.trackId === sb.trackId });
    log("A1", { sample: i + 1, browserA: sa, browserB: sb, same_track: sa.trackId === sb.trackId, audio_delta_s: delta && Number(delta.toFixed(3)) });
    await sleep(2000);
  }
  // Auto-advance: wait past the end of the current track (test tracks are < 60 s) and check both moved on together.
  await sleep(62_000);
  for (let i = 0; i < 2; i++) {
    const [sa, sb] = await Promise.all([a.evaluate(() => window.__nuvu), b.evaluate(() => window.__nuvu)]);
    const delta = sa.audioTime !== null && sb.audioTime !== null ? Math.abs(sa.audioTime - sb.audioTime) : null;
    samples.push({ a: sa, b: sb, delta_s: delta, same_track: sa.trackId === sb.trackId, after_advance: true });
    log("A1", { sample: `after-auto-advance-${i + 1}`, browserA: sa, browserB: sb, same_track: sa.trackId === sb.trackId, audio_delta_s: delta && Number(delta.toFixed(3)) });
    await sleep(2000);
  }
  const advanced = samples.at(-1).a.trackId !== samples[0].a.trackId;
  log("A1", { auto_advanced: advanced });
  await shot(a, "a1-browser-a-desktop-1440", false);
  await shot(b, "a1-browser-b-mobile-390", false);
  results.A1 = advanced && samples.every((s) => s.same_track && s.delta_s !== null && s.delta_s <= 2 && s.a.playing && s.b.playing) ? "pass" : "fail";
  log("A1", { result: results.A1, max_delta_s: Math.max(...samples.map((s) => s.delta_s ?? 99)) });
  await a.context().close(); await b.context().close();
}

// ---------- Public screens (NR-2/3/6/7/8) desktop + mobile ----------
for (const [label, device] of [["desktop-1440", DESKTOP], ["mobile-390", MOBILE]]) {
  const page = await (await ctxAs(device)).newPage();
  await page.goto(BASE + "/"); await sleep(800); await shot(page, `home-${label}`);
  await page.goto(BASE + "/search?q=stretlight"); await shot(page, `search-stretlight-${label}`);
  await page.goto(BASE + "/artist/streetlight-records"); await shot(page, `artist-streetlight-${label}`);
  await page.goto(BASE + "/terms"); await shot(page, `terms-${label}`);
  await page.goto(BASE + "/takedown"); await shot(page, `takedown-${label}`, false);
  const r = await page.goto(BASE + "/artist/longwhite420"); await shot(page, `longwhite420-public-404-${label}`, false);
  if (label === "desktop-1440") log("Longwhite420", { public_status: r.status(), expect: 404 });
  await page.context().close();
}

// ---------- A5: typo search ----------
{
  const page = await (await ctxAs(DESKTOP)).newPage();
  await page.goto(BASE + "/search?q=stretlight");
  const artists = await page.locator("#r-artists ~ ul .queue-title").allTextContents();
  const tracks = await page.locator("#r-tracks ~ ul .queue-title").allTextContents();
  results.A5 = artists[0] === "Streetlight Records" && tracks.length >= 6 ? "pass" : "fail";
  log("A5", { query: "stretlight", top_artist: artists[0], track_hits: tracks.length, result: results.A5 });
  await page.context().close();
}

// ---------- A9 + A2: upload portal as an artist ----------
const fixture = process.env.UPLOAD_FIXTURE || "/tmp/nuvu-demo-upload.mp3";
if (!existsSync(fixture)) execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=392:duration=42", "-f", "lavfi", "-i", "anoisesrc=d=42:c=pink:a=0.03", "-filter_complex", "amix=inputs=2,loudnorm=I=-14", "-ac", "1", "-b:a", "64k", "-metadata", "title=Demo Upload (Test Audio)", fixture]);
let uploadedId = null;
for (const [label, device] of [["mobile-390", MOBILE], ["desktop-1440", DESKTOP]]) {
  const page = await (await ctxAs(device, DEMO.artist)).newPage();
  await page.goto(BASE + "/upload");
  await page.setInputFiles("#file", fixture);
  await page.fill("#title", "Demo Upload (Test Audio)");
  await page.selectOption("#genre", "Soul");
  const disabled = await page.getByRole("button", { name: /submit for review/i }).isDisabled();
  await shot(page, `a9-upload-locked-${label}`);
  if (label === "desktop-1440") {
    // Server-side gate too: submitting without rights answers is rejected.
    const api = await page.evaluate(async () => { const r = await fetch("/api/uploads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "x", genre: "Soul", filename: "x.mp3", size_bytes: 1000, mime: "audio/mpeg", rights_owner_ok: false }) }); return { status: r.status, body: await r.json() }; });
    const termsLink = await page.getByRole("link", { name: "Terms" }).first().isVisible();
    results.A9 = disabled && api.status === 400 && api.body.errors.rights_owner_ok && api.body.errors.ai_made && api.body.errors.accept_licence && termsLink ? "pass" : "fail";
    log("A9", { submit_disabled_without_rights: disabled, api_status: api.status, api_errors: api.body.errors, terms_link_visible: termsLink, result: results.A9 });
    await page.getByLabel(/I own 100%/).check();
    await page.getByRole("radio", { name: "No" }).check();
    await page.getByLabel(/I agree to the/).check();
    const [resp] = await Promise.all([page.waitForResponse((r) => r.url().endsWith("/api/uploads") && r.request().method() === "POST"), page.getByRole("button", { name: /submit for review/i }).click()]);
    const body = await resp.json();
    uploadedId = body.track.id;
    await page.getByText(/pending review/i).first().waitFor();
    await shot(page, `a2-upload-pending-${label}`, false);
    const anon = await (await ctxAs(DESKTOP)).newPage();
    const audio = await anon.request.get(BASE + `/api/audio/${uploadedId}`, { maxRedirects: 0 });
    const np = await anon.request.get(BASE + "/api/now-playing").then((r) => r.json());
    const inStation = [np.current?.id, ...np.next.map((n) => n.id)].includes(uploadedId);
    const me = await page.goto(BASE + "/me").then(() => page.locator(".badge-pending").count());
    await shot(page, `a2-my-tracks-pending-${label}`, false);
    results.A2 = body.track.status === "pending" && audio.status() === 404 && !inStation && me > 0 ? "pass" : "fail";
    log("A2", { track_id: uploadedId, status: body.track.status, public_audio_status: audio.status(), in_station_queue: inStation, result: results.A2 });
    // A7: auditor is OFF -> the upload just waits and the station keeps playing.
    results.A7 = np.current && body.track.status === "pending" ? "pass" : "fail";
    log("A7", { auditor_running: false, station_current: np.current?.title, upload_status: body.track.status, result: results.A7 });
    await anon.context().close();
  }
  await page.context().close();
}

// ---------- Admin queue before/after auditor (A6 in-app), approve -> schedule (A3), takedown ----------
{
  const page = await (await ctxAs(DESKTOP, DEMO.admin)).newPage();
  await page.goto(BASE + "/admin");
  await shot(page, "admin-queue-before-auditor-desktop-1440");
  if (process.env.AUDITOR) {
    const out = execFileSync("node", [process.env.AUDITOR, "--mock-db", DB, "--root", "."], { encoding: "utf8" });
    log("A6", { auditor_output: out.trim().split("\n") });
    await page.goto(BASE + "/admin");
    const verdict = await page.locator(`[data-track-id="${uploadedId}"] .verdict .badge`).textContent();
    const status = JSON.parse(readFileSync(DB, "utf8")).tracks.find((t) => t.id === uploadedId).status;
    log("A6", { in_app_verdict: verdict, track_status_after_auditor: status, never_auto_approved: status === "pending" });
    await shot(page, "admin-queue-auditor-verdict-desktop-1440");
  }
  const mpage = await (await ctxAs(MOBILE, DEMO.admin)).newPage();
  await mpage.goto(BASE + "/admin"); await shot(mpage, "admin-queue-mobile-390");
  await mpage.goto(BASE + "/artist/longwhite420"); await shot(mpage, "longwhite420-admin-only-mobile-390", false);
  await mpage.context().close();

  await page.locator(`[data-track-id="${uploadedId}"]`).getByRole("button", { name: "Approve" }).click();
  await page.getByText(/approved/).first().waitFor();
  await page.getByRole("button", { name: "Build schedule" }).click();
  await page.getByText(/Schedule built/).waitFor();
  await shot(page, "a3-schedule-built-desktop-1440");
  const db = JSON.parse(readFileSync(DB, "utf8"));
  const slots = db.schedule.filter((s) => s.track_id === uploadedId && Date.parse(s.ends_at) > Date.now());
  const first = slots[0];
  const atSlot = await page.request.get(BASE + `/api/now-playing?at=${Date.parse(first.starts_at) + 2000}`).then((r) => r.json());
  const anon = await (await ctxAs(DESKTOP)).newPage();
  const audio = await anon.request.get(BASE + `/api/audio/${uploadedId}`, { headers: { range: "bytes=0-1023" } });
  results.A3 = slots.length > 0 && atSlot.current?.id === uploadedId && audio.status() === 206 ? "pass" : "fail";
  log("A3", { track_id: uploadedId, slots_in_new_build: slots.length, first_slot: first?.starts_at, now_playing_at_slot: atSlot.current?.title, public_audio_status_after_approve: audio.status(), result: results.A3 });

  await page.goto(BASE + "/admin");
  const row = page.locator(".list-row", { hasText: "Demo Upload (Test Audio)" });
  await row.getByPlaceholder("Takedown reason").fill("Evidence run: takedown test");
  await row.getByRole("button", { name: "Take down" }).click();
  await page.getByText(/taken down/).first().waitFor();
  const db2 = JSON.parse(readFileSync(DB, "utf8"));
  const left = db2.schedule.filter((s) => s.track_id === uploadedId && Date.parse(s.ends_at) > Date.now()).length;
  const audio2 = await anon.request.get(BASE + `/api/audio/${uploadedId}`, { maxRedirects: 0 });
  const takedownOk = left === 0 && audio2.status() === 404;
  results.A3_takedown = takedownOk ? "pass" : "fail";
  log("A3-takedown", { future_slots_left: left, public_audio_status: audio2.status(), result: results.A3_takedown });
  await page.goto(BASE + "/artist/longwhite420"); await shot(page, "longwhite420-admin-only-desktop-1440", false);
  await page.goto(BASE + "/admin"); await shot(page, "admin-after-takedown-desktop-1440");
  await anon.context().close();
  await page.context().close();
}

await browser.close();
log("summary", results);
writeFileSync(path.join(path.dirname(LOG), "e2e-results.json"), JSON.stringify(results, null, 2));
if (Object.values(results).some((v) => v !== "pass")) process.exitCode = 1;
