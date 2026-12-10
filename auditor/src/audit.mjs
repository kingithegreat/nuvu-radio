#!/usr/bin/env node
// Nuvu Radio auditor (NR-9). Standalone back-office job — NOT part of Sadie/HomeBot's codebase.
// $0: ffmpeg + ffprobe + local Chromaprint fpcalc (+ optional local Ollama). AcoustID lookup is OFF.
// It writes verdicts (approve / reject / needs-review + reasons + tags). It NEVER changes a track's status:
// "approve" is a recommendation; an admin keeps the final click (plan §3).

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const THRESHOLDS = Object.freeze({
  minDurationS: 20,
  maxDurationS: 900,
  silentLufs: -50,          // integrated loudness at or below this = silent
  silentRatio: 0.6,         // >= 60% of the file below -50 dB = mostly silent
  longSilenceS: 10,         // any single silence this long -> needs review
  clipPeakDb: -0.1,         // true peak at/above this -> possible clipping
  loudnessMin: -24,
  loudnessMax: -6,          // normalise target is -14 LUFS
});

const SPAM_PATTERNS = [/https?:\/\//i, /free\s+download/i, /buy\s+(followers|streams)/i, /\bpromo\s*code\b/i];

function run(cmd, args, { allowFail = false, timeoutMs = 120_000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 32 * 1024 * 1024, timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err && !allowFail) return reject(Object.assign(err, { stdout, stderr }));
      resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

export async function hasBinary(name) {
  const r = await run(name, [name === "fpcalc" ? "-version" : "-version"], { allowFail: true }).catch(() => ({ code: 127 }));
  return r.code === 0;
}

function num(re, text) {
  const m = re.exec(text);
  if (!m) return null;
  if (/^-?inf$/i.test(m[1])) return m[1].startsWith("-") ? -Infinity : Infinity;
  const v = Number(m[1]);
  return Number.isFinite(v) ? v : null;
}

/** Runs every ffmpeg / fpcalc check on one local file and returns raw metrics. */
export async function analyze(file) {
  const metrics = { file: path.basename(file), decode_ok: false, decode_error: null, duration_s: null, codec: null,
    loudness_lufs: null, peak_db: null, silence_s: null, longest_silence_s: null, fingerprint: null };

  const probe = await run("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file], { allowFail: true });
  let probeJson = null;
  try { probeJson = JSON.parse(probe.stdout); } catch { /* corrupt */ }
  const audio = probeJson?.streams?.find((s) => s.codec_type === "audio");
  if (probe.code !== 0 || !audio) {
    metrics.decode_error = (probe.stderr || "no audio stream").trim().split("\n").slice(-1)[0] || "no audio stream";
    return metrics;
  }
  metrics.codec = audio.codec_name ?? null;
  metrics.duration_s = Number(probeJson.format?.duration ?? audio.duration ?? NaN);
  if (!Number.isFinite(metrics.duration_s)) metrics.duration_s = null;

  // Full decode + loudness (EBU R128, true peak) + silence detection in one pass.
  const full = await run("ffmpeg", ["-hide_banner", "-nostats", "-v", "info", "-i", file,
    "-af", "ebur128=peak=true,silencedetect=noise=-50dB:d=2", "-f", "null", "-"], { allowFail: true });
  const errLines = full.stderr.split("\n").filter((l) => /error|invalid|corrupt/i.test(l) && !/silence/.test(l));
  metrics.decode_ok = full.code === 0 && errLines.length === 0;
  if (!metrics.decode_ok) metrics.decode_error = (errLines[0] || `ffmpeg exited ${full.code}`).trim();

  const summary = full.stderr.slice(full.stderr.lastIndexOf("Summary:"));
  metrics.loudness_lufs = num(/I:\s+(-?[\d.]+|-?inf)\s+LUFS/, summary);
  metrics.peak_db = num(/Peak:\s+(-?[\d.]+|-?inf)\s+dBFS/, summary);
  const silences = [...full.stderr.matchAll(/silence_duration:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  // A silence still open at EOF has a silence_start but no duration line.
  const starts = [...full.stderr.matchAll(/silence_start:\s*(-?[\d.]+)/g)].map((m) => Number(m[1]));
  if (starts.length > silences.length && metrics.duration_s) silences.push(Math.max(0, metrics.duration_s - starts[starts.length - 1]));
  metrics.silence_s = Math.round(silences.reduce((a, b) => a + b, 0) * 100) / 100;
  metrics.longest_silence_s = silences.length ? Math.max(...silences) : 0;

  metrics.fingerprint = await fingerprint(file);
  return metrics;
}

/** Local Chromaprint fingerprint. AcoustID lookup stays OFF until its terms are verified (plan §3). */
export async function fingerprint(file) {
  const lookup = (process.env.AUDITOR_ACOUSTID_LOOKUP || "off").toLowerCase() === "on" ? "requested-but-disabled" : "off";
  if (!(await hasBinary("fpcalc"))) return { algorithm: "chromaprint", error: "fpcalc not installed", acoustid_lookup: "off" };
  const r = await run("fpcalc", ["-json", file], { allowFail: true });
  try {
    const j = JSON.parse(r.stdout);
    return {
      algorithm: "chromaprint",
      fpcalc_duration_s: j.duration,
      fingerprint_sha256: createHash("sha256").update(String(j.fingerprint)).digest("hex"),
      fingerprint_length: String(j.fingerprint).length,
      acoustid_lookup: lookup === "off" ? "off" : "off (AUDITOR_ACOUSTID_LOOKUP=on ignored until terms are verified)",
      known_recording_match: "unchecked",
    };
  } catch {
    return { algorithm: "chromaprint", error: (r.stderr || "fpcalc failed").trim(), acoustid_lookup: "off" };
  }
}

/** Optional local Ollama tagging ($0, local). Falls back to heuristics if not configured or unreachable. */
async function ollamaTags(meta) {
  const url = process.env.AUDITOR_OLLAMA_URL;
  const model = process.env.AUDITOR_OLLAMA_MODEL;
  if (!url || !model || !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?/.test(url)) return null; // local only
  try {
    const res = await fetch(new URL("/api/generate", url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, stream: false, format: "json",
        prompt: `Return JSON {"tags": string[], "flags": string[]} for this song metadata. Tags: 1-4 lowercase genre/mood words. Flags: spam, slur or scam only if clearly present. Title: ${meta.title ?? ""}. Genre: ${meta.genre ?? ""}.` }),
      signal: AbortSignal.timeout(20_000),
    });
    const j = JSON.parse((await res.json()).response);
    return { tags: (j.tags ?? []).slice(0, 4).map(String), flags: (j.flags ?? []).map(String) };
  } catch {
    return null;
  }
}

export async function tagsFor(meta) {
  const tags = new Set();
  if (meta.genre) tags.add("genre:" + String(meta.genre).toLowerCase().replace(/[^a-z0-9&]+/g, "-"));
  if (meta.ai_made) tags.add("ai-made");
  if (meta.is_test_audio) tags.add("test-audio");
  const flags = [];
  const text = `${meta.title ?? ""} ${meta.genre ?? ""}`;
  if (SPAM_PATTERNS.some((re) => re.test(text))) flags.push("metadata looks like spam/promo");
  const llm = await ollamaTags(meta);
  if (llm) { llm.tags.forEach((t) => tags.add(t)); flags.push(...llm.flags); tags.add("tagger:ollama"); } else tags.add("tagger:heuristic");
  return { tags: [...tags], flags };
}

/** Pure decision rules. Returns approve | reject | needs-review. "approve" is only a recommendation. */
export function decide(metrics, meta = {}, flags = []) {
  const t = THRESHOLDS;
  const reject = [];
  const review = [];
  if (!metrics.decode_ok) reject.push(`Decode failed: ${metrics.decode_error ?? "unreadable audio"}`);
  else {
    const d = metrics.duration_s ?? 0;
    if (d < t.minDurationS) reject.push(`Too short: ${d.toFixed(1)}s (minimum ${t.minDurationS}s)`);
    if (d > t.maxDurationS) review.push(`Long upload: ${Math.round(d)}s (over ${t.maxDurationS}s)`);
    const silentRatio = d > 0 ? (metrics.silence_s ?? 0) / d : 1;
    if ((metrics.loudness_lufs ?? -Infinity) <= t.silentLufs || silentRatio >= t.silentRatio) {
      reject.push(`Silent or nearly silent: ${(metrics.silence_s ?? 0).toFixed(1)}s of ${d.toFixed(1)}s below -50 dB, integrated loudness ${fmt(metrics.loudness_lufs)} LUFS`);
    } else {
      if ((metrics.longest_silence_s ?? 0) >= t.longSilenceS) review.push(`Long silence: ${metrics.longest_silence_s.toFixed(1)}s gap`);
      if ((metrics.peak_db ?? -Infinity) >= t.clipPeakDb) review.push(`Possible clipping: true peak ${fmt(metrics.peak_db)} dBFS`);
      const L = metrics.loudness_lufs;
      if (L !== null && (L < t.loudnessMin || L > t.loudnessMax)) review.push(`Loudness ${fmt(L)} LUFS outside ${t.loudnessMin}..${t.loudnessMax} (normalise to -14)`);
    }
    if (metrics.fingerprint?.error) review.push(`Fingerprint unavailable: ${metrics.fingerprint.error}`);
  }
  if (meta.ai_made && meta.suno_paid_plan === false) reject.push("Free-plan Suno/Udio track: not eligible for rotation (plan §4 rights gate)");
  if (meta.rights_owner_ok === false) reject.push("Rights confirmation missing");
  flags.forEach((f) => review.push(`Metadata flag: ${f}`));

  if (reject.length) return { verdict: "reject", reasons: [...reject, ...review] };
  if (review.length) return { verdict: "needs-review", reasons: review };
  return { verdict: "approve", reasons: ["All automated checks passed — recommendation only; an admin must approve"] };
}

function fmt(v) { return v === null || v === undefined ? "n/a" : Number.isFinite(v) ? v.toFixed(1) : String(v); }

/** Full audit of one file: metrics + tags + decision, shaped like a `verdicts` row. */
export async function auditFile(file, meta = {}) {
  const metrics = await analyze(file);
  const { tags, flags } = await tagsFor(meta);
  const { verdict, reasons } = decide(metrics, meta, flags);
  return {
    source: "auditor", verdict,
    loudness_lufs: finiteOrNull(metrics.loudness_lufs), peak_db: finiteOrNull(metrics.peak_db),
    silence_s: metrics.silence_s, decode_ok: metrics.decode_ok,
    fingerprint: metrics.fingerprint, tags, reasons,
    metrics: { duration_s: metrics.duration_s, codec: metrics.codec, longest_silence_s: metrics.longest_silence_s },
  };
}
function finiteOrNull(v) { return typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : v === -Infinity ? -99 : null; }

// ---------- NR-14: HLS renditions (ffmpeg, here in the auditor — never in Vercel functions) ----------

export const HLS = Object.freeze({ bitrate: "96k", segmentSeconds: 6, playlist: "index.m3u8" });

/** Transcodes one file to VOD HLS (AAC 96k, 6 s fragmented-MP4 segments + init.mp4) in outDir. Returns the file names written. */
export async function makeHls(file, outDir) {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  await run("ffmpeg", ["-hide_banner", "-nostats", "-v", "error", "-y", "-i", file, "-vn", "-map_metadata", "-1",
    "-c:a", "aac", "-b:a", HLS.bitrate, "-ac", "2", "-ar", "44100",
    "-f", "hls", "-hls_time", String(HLS.segmentSeconds), "-hls_playlist_type", "vod",
    "-hls_segment_type", "fmp4", "-hls_fmp4_init_filename", "init.mp4",
    "-hls_segment_filename", path.join(outDir, "seg%03d.m4s"), path.join(outDir, HLS.playlist)], { timeoutMs: 600_000 });
  const files = (await readdir(outDir)).sort();
  if (!files.includes(HLS.playlist) || !files.includes("init.mp4") || !files.some((f) => f.endsWith(".m4s"))) throw new Error("ffmpeg produced no HLS output");
  return files;
}
const hlsEligible = (v) => v.decode_ok && v.verdict !== "reject";
const hlsContentType = (f) => (f.endsWith(".m3u8") ? "application/vnd.apple.mpegurl" : "audio/mp4");

/** Static HLS for the bundled test audio: public/test-audio/*.mp3 -> public/test-audio/hls/<name>/. */
export async function makeTestHls(publicTestAudioDir, { log = console.log, only = /^nuvu-test-0[1-6]\.mp3$/ } = {}) {
  const files = (await readdir(publicTestAudioDir)).filter((f) => only.test(f)).sort();
  for (const f of files) {
    const out = path.join(publicTestAudioDir, "hls", f.replace(/\.mp3$/, ""));
    const written = await makeHls(path.join(publicTestAudioDir, f), out);
    log(JSON.stringify({ file: f, hls: path.relative(publicTestAudioDir, out), files: written.length }));
  }
}

// ---------- sources ----------

/** Demo mode: audits pending tracks in the app's mock DB JSON (.data/mock-db.json). Never touches status. */
export async function auditMockDb(dbPath, { repoRoot = process.cwd(), log = console.log } = {}) {
  const db = JSON.parse(await readFile(dbPath, "utf8"));
  db.verdicts ??= [];
  const done = new Set(db.verdicts.filter((v) => v.source === "auditor").map((v) => v.track_id));
  const pending = (db.tracks ?? []).filter((t) => t.status === "pending" && !done.has(t.id));
  const out = [];
  for (const t of pending) {
    const file = t.storage_path.startsWith("test-audio/")
      ? path.join(repoRoot, "public", t.storage_path)
      : path.join(repoRoot, ".data", "storage", t.storage_path);
    const v = await auditFile(file, t);
    const row = { id: crypto.randomUUID(), track_id: t.id, created_at: new Date().toISOString(), ...v };
    db.verdicts.push(row);
    out.push(row);
    if (hlsEligible(v) && !t.hls_path && !t.storage_path.startsWith("test-audio/")) {
      try {
        await makeHls(file, path.join(repoRoot, ".data", "storage", "hls", t.id));
        t.hls_path = `hls/${t.id}/${HLS.playlist}`;
        t.hls_ready_at = new Date().toISOString();
      } catch (e) { log(JSON.stringify({ track_id: t.id, hls_error: String(e?.message ?? e) })); }
    }
    log(JSON.stringify({ at: row.created_at, track_id: t.id, title: t.title, verdict: v.verdict, loudness_lufs: v.loudness_lufs, peak_db: v.peak_db, silence_s: v.silence_s, decode_ok: v.decode_ok, fingerprint: v.fingerprint?.fingerprint_sha256?.slice(0, 12) ?? v.fingerprint?.error, reasons: v.reasons, status_after: t.status }));
  }
  const tmp = dbPath + ".auditor.tmp";
  await writeFile(tmp, JSON.stringify(db, null, 2));
  await rename(tmp, dbPath);
  return out;
}

/**
 * Supabase mode (NR-13): the service-role key is read from THIS machine's env only (never committed, never in the
 * web app). Pulls pending tracks without an auditor verdict, downloads, audits, writes verdicts, then (NR-14) makes
 * HLS with ffmpeg, uploads it to <bucket>/hls/<track_id>/ and sets tracks.hls_path. Never changes status.
 * With hlsBackfill, also makes HLS for approved tracks that don't have it yet.
 */
export async function auditSupabase({ log = console.log, hlsBackfill = false } = {}) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase mode needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (values are never printed)");
  const { createClient } = await import("@supabase/supabase-js");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || "tracks";
  const { data: tracks, error } = await sb.from("tracks").select("id,title,genre,storage_path,status,ai_made,suno_paid_plan,rights_owner_ok,is_test_audio,verdicts(source)").eq("status", "pending");
  if (error) throw error;
  const work = await mkdtemp(path.join(tmpdir(), "nuvu-auditor-"));
  try {
    for (const t of tracks ?? []) {
      if ((t.verdicts ?? []).some((v) => v.source === "auditor")) continue;
      const dl = await sb.storage.from(bucket).download(t.storage_path);
      const file = path.join(work, t.id + ".mp3");
      if (dl.error) { log(JSON.stringify({ track_id: t.id, error: "download failed: " + dl.error.message })); continue; }
      await writeFile(file, Buffer.from(await dl.data.arrayBuffer()));
      const v = await auditFile(file, t);
      const { metrics: _m, ...row } = v;
      const ins = await sb.from("verdicts").insert({ track_id: t.id, ...row });
      const hls = hlsEligible(v) ? await uploadHls(sb, bucket, t.id, file, work) : "skipped (rejected)";
      log(JSON.stringify({ at: new Date().toISOString(), track_id: t.id, title: t.title, verdict: v.verdict, loudness_lufs: v.loudness_lufs, peak_db: v.peak_db,
        silence_s: v.silence_s, decode_ok: v.decode_ok, reasons: v.reasons, written: !ins.error, write_error: ins.error?.message, hls, status_after: t.status }));
    }
    if (hlsBackfill) {
      const { data: live, error: e2 } = await sb.from("tracks").select("id,storage_path").eq("status", "approved").is("hls_path", null).is("takedown_at", null);
      if (e2) throw e2;
      for (const t of live ?? []) {
        if (t.storage_path.startsWith("test-audio/")) continue;
        const dl = await sb.storage.from(bucket).download(t.storage_path);
        if (dl.error) { log(JSON.stringify({ track_id: t.id, error: "download failed: " + dl.error.message })); continue; }
        const file = path.join(work, t.id + ".mp3");
        await writeFile(file, Buffer.from(await dl.data.arrayBuffer()));
        log(JSON.stringify({ track_id: t.id, backfill: true, hls: await uploadHls(sb, bucket, t.id, file, work) }));
      }
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

async function uploadHls(sb, bucket, trackId, file, work) {
  try {
    const out = path.join(work, "hls-" + trackId);
    const files = await makeHls(file, out);
    for (const f of files) {
      const up = await sb.storage.from(bucket).upload(`hls/${trackId}/${f}`, await readFile(path.join(out, f)), { contentType: hlsContentType(f), upsert: true });
      if (up.error) throw new Error(`upload ${f}: ${up.error.message}`);
    }
    const upd = await sb.from("tracks").update({ hls_path: `hls/${trackId}/${HLS.playlist}`, hls_ready_at: new Date().toISOString() }).eq("id", trackId);
    if (upd.error) throw new Error(upd.error.message);
    return `ok (${files.length} files)`;
  } catch (e) {
    return "failed: " + String(e?.message ?? e); // MP3 fallback keeps working
  }
}

/** Folder mode: audit every audio file in a directory (no DB). */
export async function auditDir(dir, { log = console.log } = {}) {
  const files = (await readdir(dir)).filter((f) => /\.(mp3|wav|flac|m4a|ogg)$/i.test(f)).sort();
  const out = [];
  for (const f of files) {
    const v = await auditFile(path.join(dir, f), {});
    out.push({ file: f, ...v });
    log(JSON.stringify({ file: f, verdict: v.verdict, loudness_lufs: v.loudness_lufs, peak_db: v.peak_db, silence_s: v.silence_s, decode_ok: v.decode_ok, duration_s: v.metrics.duration_s, fingerprint: v.fingerprint?.fingerprint_sha256?.slice(0, 12) ?? v.fingerprint?.error, reasons: v.reasons }));
  }
  return out;
}

// ---------- CLI ----------
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const get = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
  const log = (line) => console.log(line);
  console.log(`# nuvu-auditor start ${new Date().toISOString()} · acoustid_lookup=off · auto_approve=never`);
  try {
    if (args.includes("--supabase")) await auditSupabase({ log, hlsBackfill: args.includes("--hls-backfill") });
    else if (get("--test-hls")) await makeTestHls(path.resolve(get("--test-hls")), { log });
    else if (get("--mock-db")) {
      const p = path.resolve(get("--mock-db"));
      if (!existsSync(p)) throw new Error(`mock db not found: ${p} (start the app in demo mode first)`);
      await auditMockDb(p, { repoRoot: path.resolve(get("--root") || "."), log });
    } else if (get("--dir")) await auditDir(path.resolve(get("--dir")), { log });
    else { console.log("usage: audit.mjs --dir <folder> | --mock-db .data/mock-db.json [--root .] | --supabase [--hls-backfill] | --test-hls public/test-audio"); process.exitCode = 2; }
  } catch (e) {
    console.error("auditor error:", e?.message ?? e);
    process.exitCode = 1;
  }
  console.log(`# nuvu-auditor end ${new Date().toISOString()}`);
}
