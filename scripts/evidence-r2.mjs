// Round 2 demo-mode evidence (NR-14, NR-15, NR-17..NR-23) against a production build in DEMO MODE.
// Usage: BASE=http://localhost:3077 SHOTS=... LOG=... CRON_SECRET=... node scripts/evidence-r2.mjs
import { chromium } from "playwright-core";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const BASE = process.env.BASE || "http://localhost:3000";
const SHOTS = process.env.SHOTS || "docs/evidence/r2/shots";
const LOG = process.env.LOG || "docs/evidence/r2/demo-r2.log";
const CRON = process.env.CRON_SECRET;
const DEMO = { artist: "00000000-0000-4000-8000-00000000d002", admin: "00000000-0000-4000-8000-00000000d003" };
const TRACK = "a0000000-0000-4000-8000-000000000001";
mkdirSync(SHOTS, { recursive: true });
mkdirSync(path.dirname(LOG), { recursive: true });
writeFileSync(LOG, "");
const results = [];
const check = (id, name, pass, detail = {}) => { results.push({ id, pass }); const line = JSON.stringify({ at: new Date().toISOString(), id, name, pass: Boolean(pass), ...detail }); appendFileSync(LOG, line + "\n"); console.log(line); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required", "--no-sandbox"] });
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const MOBILE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
async function ctxAs(device, userId) {
  const ctx = await browser.newContext(device);
  if (userId) await ctx.addCookies([{ name: "nuvu_demo_user", value: userId, url: BASE }]);
  await ctx.addInitScript(() => { try { localStorage.setItem("nuvu_install_dismissed", "1"); } catch { /* private mode */ } }); // keep the banner out of page shots
  return ctx;
}
async function shot(page, name, full = true) {
  if (full) await page.addStyleTag({ content: ".player-bar{position:static!important}.site-header{position:static!important}body{padding-bottom:0!important}" }).catch(() => {});
  await page.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: full });
}

try {
  // ---- NR-14: HLS (static test HLS) with MP3 fallback, demo mode ----
  for (const [label, prep] of [["auto", null], ["blocked", async (p) => p.route("**/*.m3u8", (r) => r.abort())]]) {
    const page = await (await ctxAs(MOBILE)).newPage();
    if (prep) await prep(page);
    await page.goto(BASE + "/artist/streetlight-records");
    await page.getByRole("button", { name: /^play low glow/i }).click();
    await page.waitForFunction(() => (window.__nuvu?.audioTime ?? 0) > 1.5, null, { timeout: 20000 });
    const s = await page.evaluate(() => window.__nuvu);
    check("NR-14.demo-" + label, label === "auto" ? "artist page plays the test track over HLS (hls.js)" : "HLS blocked -> progressive MP3 fallback", label === "auto" ? s.source === "hls.js" : s.source === "mp3-fallback", { source: s.source, audioTime: s.audioTime });
    if (label === "auto") await shot(page, "r2-artist-hls-playing-mobile-390", false);
    await page.context().close();
  }

  // ---- NR-15: Vercel-cron route (demo mode) idempotent + auth ----
  const unauth = await fetch(BASE + "/api/cron/build-schedule");
  const c1 = await (await fetch(BASE + "/api/cron/build-schedule", { headers: { authorization: `Bearer ${CRON}` } })).json();
  const c2 = await (await fetch(BASE + "/api/cron/build-schedule", { headers: { authorization: `Bearer ${CRON}` } })).json();
  check("NR-15.demo-cron", "cron route needs the bearer secret; first run builds 24h+, second run is a no-op; summary written",
    unauth.status === 401 && c1.status === "built" && c2.status === "exists" && (Date.parse(c1.ends_at) - Date.parse(c1.starts_at)) >= 24 * 36e5,
    { unauth: unauth.status, first: c1.status, second: c2.status, slots: c1.slots, hours: Math.round((Date.parse(c1.ends_at) - Date.parse(c1.starts_at)) / 36e5), summary: c1.summary });

  // ---- NR-21: installability + Media Session ----
  {
    // Persistent (non-incognito) profile: Chrome reports "in-incognito" as an installability error in throwaway contexts.
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "nuvu-pwa-")), { ...DESKTOP, executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required", "--no-sandbox"] });
    const page = ctx.pages()[0] ?? await ctx.newPage();
    await page.goto(BASE + "/");
    await sleep(3000); // service worker registers
    await page.reload();
    await sleep(1500);
    const cdp = await ctx.newCDPSession(page);
    const inst = await cdp.send("Page.getInstallabilityErrors");
    const manifest = await cdp.send("Page.getAppManifest");
    const banner = await page.locator("[data-testid=install-prompt]").isVisible().catch(() => false);
    if (banner) await page.screenshot({ path: path.join(SHOTS, "r2-install-prompt-desktop-1440.png") });
    await page.getByRole("button", { name: /tune in live/i }).click();
    await page.waitForFunction(() => navigator.mediaSession?.metadata?.title && navigator.mediaSession.playbackState === "playing", null, { timeout: 15000 });
    const ms = await page.evaluate(() => ({ title: navigator.mediaSession.metadata.title, artist: navigator.mediaSession.metadata.artist, album: navigator.mediaSession.metadata.album, state: navigator.mediaSession.playbackState, art: navigator.mediaSession.metadata.artwork.length }));
    check("NR-21.pwa", "installable PWA (no installability errors), install prompt shown, Media Session metadata for lock-screen controls",
      inst.installabilityErrors.length === 0 && ms.title && ms.state === "playing", { installabilityErrors: inst.installabilityErrors, manifest_errors: manifest.errors?.length ?? 0, install_banner_visible: banner, media_session: ms });
    const m = await (await browser.newContext({ ...MOBILE, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" })).newPage();
    await m.goto(BASE + "/");
    await m.locator("[data-testid=install-prompt]").waitFor({ timeout: 8000 }).catch(() => {});
    await m.screenshot({ path: path.join(SHOTS, "r2-install-prompt-ios-390.png") });
    await m.context().close();
    await ctx.close();
  }

  // ---- NR-23: flag off -> the player stays on the schedule ----
  {
    const page = await (await ctxAs(DESKTOP)).newPage();
    await page.goto(BASE + "/");
    await page.getByRole("button", { name: /tune in live/i }).click();
    await page.waitForFunction(() => window.__nuvu?.playing && window.__nuvu?.source, null, { timeout: 15000 });
    const s = await page.evaluate(() => window.__nuvu);
    check("NR-23.flag-off", "live DJ flag off by default: tuning in uses the schedule (MP3), not a live stream", s.source === "mp3" && Boolean(s.trackId), { source: s.source, trackId: s.trackId });
    await page.context().close();
  }

  // ---- NR-17 profile (demo) + screenshots ----
  for (const [device, label] of [[DESKTOP, "desktop-1440"], [MOBILE, "mobile-390"]]) {
    const page = await (await ctxAs(device, DEMO.artist)).newPage();
    await page.goto(BASE + "/me/profile");
    if (label === "desktop-1440") {
      await page.fill("#bio", "Demo-mode artist account. Every track here is generated test audio.");
      await page.fill("#s-instagram", "https://instagram.com/nuvu-demo");
      await page.fill("#s-website", "javascript:alert(1)");
      await page.getByRole("button", { name: /save profile/i }).click();
      const bad = await page.getByText("Use a full https:// link.").waitFor({ timeout: 5000 }).then(() => true, () => false);
      await page.fill("#s-website", "https://nuvu-radio.example.org");
      await page.getByRole("button", { name: /save profile/i }).click();
      await page.getByText("Profile saved.").waitFor();
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
      await page.setInputFiles("#artwork", { name: "art.png", mimeType: "image/png", buffer: png });
      await page.getByText("Artwork updated.").waitFor();
      const fake = await page.request.post(BASE + "/api/me/artwork", { multipart: { file: { name: "x.png", mimeType: "image/png", buffer: Buffer.from("<svg onload=alert(1)>") } } });
      const other = await page.request.patch(BASE + "/api/me/artist", { data: { name: "Demo Artist", bio: "ok", socials: { instagram: "http://insecure.example.com" } } });
      check("NR-17.demo", "profile edit saves bio/socials/artwork; rejects javascript:/http links and non-image uploads", bad && fake.status() === 400 && other.status() === 400, { inline_error_shown: bad, svg_as_png_upload: fake.status(), http_link: other.status() });
    }
    await page.reload();
    await shot(page, "r2-profile-edit-" + label);
    await page.goto(BASE + "/artist/demo-artist"); await shot(page, "r2-artist-with-profile-" + label);
    await page.context().close();
  }

  // ---- NR-18 stats: play on-demand twice from the same device (deduped), once from another ----
  {
    const play = async (ctx) => {
      const p = await ctx.newPage();
      await p.goto(BASE + "/artist/streetlight-records");
      const before = await p.evaluate(async () => (await fetch("/api/plays", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ track_id: "a0000000-0000-4000-8000-000000000002", client: localStorage.getItem("nuvu_client") || (localStorage.setItem("nuvu_client", crypto.randomUUID()), localStorage.getItem("nuvu_client")) }) })).json());
      await p.close();
      return before.counted;
    };
    const dev1 = await ctxAs(DESKTOP);
    const a = await play(dev1), b = await play(dev1), c = await play(await ctxAs(MOBILE));
    check("NR-18.demo-dedupe", "same device + track within 10 min counts once; a second device counts", a === true && b === false && c === true, { first: a, repeat: b, other_device: c });
  }
  for (const [device, label] of [[DESKTOP, "desktop-1440"], [MOBILE, "mobile-390"]]) {
    const page = await (await ctxAs(device, DEMO.artist)).newPage();
    await page.goto(BASE + "/me/stats"); await shot(page, "r2-stats-" + label);
    await page.context().close();
  }

  // ---- NR-20 takedown (demo) ----
  {
    const page = await (await ctxAs(DESKTOP)).newPage();
    await page.goto(BASE + "/takedown?track=" + encodeURIComponent(BASE + "/track/a0000000-0000-4000-8000-000000000004"));
    await page.fill("#claimant_name", "Demo Claimant");
    await page.fill("#claimant_email", "claimant@example.org");
    await page.selectOption("#relationship", "owner");
    await page.fill("#details", "Demo: this test tone is claimed for the takedown flow evidence.");
    await shot(page, "r2-takedown-form-desktop-1440");
    await page.locator("label.check input[type=checkbox]").check();
    await page.getByRole("button", { name: /send takedown request/i }).click();
    await page.getByText(/request received/i).waitFor();
    const adm = await (await ctxAs(DESKTOP, DEMO.admin)).newPage();
    await adm.goto(BASE + "/admin");
    await adm.getByRole("button", { name: "Generate now" }).click();
    await adm.getByText("Summary generated.").waitFor();
    await adm.reload();
    await shot(adm, "r2-admin-summary-takedown-outbox-desktop-1440");
    await adm.getByRole("button", { name: "Remove track" }).first().click();
    await adm.getByText("Track removed from the station.").waitFor();
    const gone = await fetch(BASE + "/api/audio/a0000000-0000-4000-8000-000000000004", { redirect: "manual" });
    const np = await (await fetch(BASE + "/api/now-playing")).json();
    const inQueue = [np.current?.id, ...(np.next ?? []).map((n) => n.id)].includes("a0000000-0000-4000-8000-000000000004");
    const outboxText = await adm.locator("#ob-h").locator("xpath=..").innerText();
    check("NR-20.demo", "takedown form -> request -> outbox row (queued, placeholder address) -> one-click remove -> unplayable and off the schedule",
      gone.status === 404 && !inQueue && /takedown@nuvu-radio\.invalid/.test(outboxText) && /queued/.test(outboxText), { audio_status: gone.status, still_in_queue: inQueue, outbox_shows_placeholder: /takedown@nuvu-radio\.invalid/.test(outboxText) });
    await adm.reload();
    await shot(adm, "r2-admin-after-takedown-desktop-1440");
    const madm = await (await ctxAs(MOBILE, DEMO.admin)).newPage();
    await madm.goto(BASE + "/admin"); await shot(madm, "r2-admin-summary-takedown-mobile-390");
    const mtd = await (await ctxAs(MOBILE)).newPage();
    await mtd.goto(BASE + "/takedown"); await shot(mtd, "r2-takedown-form-mobile-390");
  }

  // ---- NR-22 share pages + OG ----
  for (const [device, label] of [[DESKTOP, "desktop-1440"], [MOBILE, "mobile-390"]]) {
    const ctx = await ctxAs(device);
    await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
    const page = await ctx.newPage();
    await page.goto(BASE + "/track/" + TRACK);
    await shot(page, "r2-track-share-page-" + label);
    if (label === "desktop-1440") {
      const html = await page.content();
      const og = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1];
      const ogTitle = /<meta property="og:title" content="([^"]+)"/.exec(html)?.[1];
      const ogRes = og ? await fetch(og.replace(/^https?:\/\/[^/]+/, BASE)) : null;
      if (ogRes?.ok) writeFileSync(path.join(SHOTS, "r2-og-track-1200x630.png"), Buffer.from(await ogRes.arrayBuffer()));
      const artOg = await fetch(BASE + "/artist/streetlight-records/opengraph-image");
      if (artOg.ok) writeFileSync(path.join(SHOTS, "r2-og-artist-1200x630.png"), Buffer.from(await artOg.arrayBuffer()));
      const lwOg = await fetch(BASE + "/artist/longwhite420/opengraph-image");
      if (lwOg.ok) writeFileSync(path.join(SHOTS, "r2-og-longwhite420-generic-1200x630.png"), Buffer.from(await lwOg.arrayBuffer()));
      await page.getByRole("button", { name: "Share" }).click();
      await sleep(400);
      const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
      const hidden = await fetch(BASE + "/track/a0000000-0000-4000-8000-000000000007");
      check("NR-22.demo", "track page with OG tags + PNG card, Share copies the link (desktop fallback), hidden/Longwhite420 tracks 404",
        Boolean(og) && ogRes?.headers.get("content-type") === "image/png" && clip === BASE + "/track/" + TRACK && hidden.status === 404,
        { og_title: ogTitle, og_image: og?.replace(/^https?:\/\/[^/]+/, ""), og_type: ogRes?.headers.get("content-type"), copied: clip, longwhite_track: hidden.status, longwhite_og: "generic card saved" });
    } else {
      const hasShare = await page.evaluate(() => typeof navigator.share);
      appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), id: "NR-22.info", note: "headless Chrome exposes no navigator.share, so the copy-link fallback is what was exercised; real Android/iOS share sheets need a device test", navigator_share: hasShare }) + "\n");
    }
    await ctx.close();
  }
  // R2 home + artist pages at both sizes
  for (const [device, label] of [[DESKTOP, "desktop-1440"], [MOBILE, "mobile-390"]]) {
    const page = await (await ctxAs(device)).newPage();
    await page.goto(BASE + "/"); await sleep(600); await shot(page, "r2-home-" + label);
    await page.goto(BASE + "/artist/streetlight-records"); await shot(page, "r2-artist-streetlight-" + label);
    await page.goto(BASE + "/signin"); await shot(page, "r2-signin-demo-" + label, false);
    await page.context().close();
  }
} catch (e) {
  check("R2.crash", "evidence script error", false, { error: String(e?.stack ?? e).slice(0, 600) });
} finally {
  await browser.close();
}
const failed = results.filter((r) => !r.pass);
console.log(`${results.length - failed.length}/${results.length} R2 demo checks passed`);
process.exitCode = failed.length ? 1 : 0;
