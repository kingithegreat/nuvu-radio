import { beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, copyFileSync } from "node:fs";
import path from "node:path";
import { auditFile as auditFileRaw, auditMockDb, decide, hasBinary, makeHls } from "../src/audit.mjs";

type Audit = {
  verdict: string; reasons: string[]; tags: string[]; decode_ok: boolean;
  loudness_lufs: number; peak_db: number; silence_s: number;
  fingerprint: { acoustid_lookup?: string; fingerprint_sha256?: string; error?: string };
};
const auditFile = (file: string, meta: object = {}) => auditFileRaw(file, meta) as unknown as Promise<Audit>;

const root = path.resolve(__dirname, "../..");
const work = path.join(root, "auditor/.work");
const fx = path.join(work, "fixtures");
let ffmpeg = false;
try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); ffmpeg = true; } catch { /* missing */ }
if (!ffmpeg && process.env.REQUIRE_FFMPEG === "1") throw new Error("REQUIRE_FFMPEG=1 but ffmpeg is not installed");

describe("decide() rules (pure)", () => {
  it("never returns anything but approve | reject | needs-review", () => {
    const v = decide({ decode_ok: true, duration_s: 60, loudness_lufs: -14, peak_db: -1, silence_s: 0, longest_silence_s: 0, fingerprint: {} });
    expect(v.verdict).toBe("approve");
  });
  it("rejects free-plan Suno tracks (rights gate)", () => {
    const v = decide({ decode_ok: true, duration_s: 60, loudness_lufs: -14, peak_db: -1, silence_s: 0, longest_silence_s: 0, fingerprint: {} }, { ai_made: true, suno_paid_plan: false });
    expect(v.verdict).toBe("reject");
    expect(v.reasons.join(" ")).toMatch(/Free-plan Suno/);
  });
  it("flags clipping for review", () => {
    const v = decide({ decode_ok: true, duration_s: 60, loudness_lufs: -9, peak_db: 0.4, silence_s: 0, longest_silence_s: 0, fingerprint: {} });
    expect(v.verdict).toBe("needs-review");
  });
});

describe.skipIf(!ffmpeg)("A6: auditor on real files (ffmpeg + fpcalc)", () => {
  beforeAll(() => { execFileSync("bash", [path.join(root, "auditor/fixtures/make-fixtures.sh"), fx], { stdio: "inherit" }); });

  it("good file gets verdict + loudness/peak/silence metrics + local fingerprint (AcoustID off)", async () => {
    const v = await auditFile(path.join(fx, "good.mp3"), { title: "Good", genre: "Lo-fi" });
    console.log("A6 good.mp3 ->", JSON.stringify({ verdict: v.verdict, loudness_lufs: v.loudness_lufs, peak_db: v.peak_db, silence_s: v.silence_s, fp: v.fingerprint?.fingerprint_sha256?.slice(0, 12) }));
    expect(v.decode_ok).toBe(true);
    expect(v.verdict).toBe("approve");
    expect(v.loudness_lufs).toBeGreaterThan(-17);
    expect(v.loudness_lufs).toBeLessThan(-11);
    expect(v.peak_db).toBeLessThan(0);
    expect(v.silence_s).toBe(0);
    expect(v.tags).toContain("genre:lo-fi");
    expect(v.fingerprint.acoustid_lookup).toBe("off");
    if (await hasBinary("fpcalc")) expect(v.fingerprint.fingerprint_sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("silent file is rejected with a reason", async () => {
    const v = await auditFile(path.join(fx, "silent.mp3"));
    console.log("A6 silent.mp3 ->", v.verdict, v.reasons);
    expect(v.verdict).toBe("reject");
    expect(v.reasons.join(" ")).toMatch(/Silent/);
  });

  it("corrupt file is rejected with a reason", async () => {
    const v = await auditFile(path.join(fx, "corrupt.mp3"));
    console.log("A6 corrupt.mp3 ->", v.verdict, v.reasons);
    expect(v.decode_ok).toBe(false);
    expect(v.verdict).toBe("reject");
    expect(v.reasons.join(" ")).toMatch(/Decode failed/);
  });

  it("too-short file is rejected", async () => {
    const v = await auditFile(path.join(fx, "short.mp3"));
    expect(v.verdict).toBe("reject");
    expect(v.reasons.join(" ")).toMatch(/Too short/);
  });

  it("writes verdicts for pending tracks but never auto-approves (status stays pending)", async () => {
    const appRoot = path.join(work, "app");
    mkdirSync(path.join(appRoot, ".data/storage/u1"), { recursive: true });
    copyFileSync(path.join(fx, "good.mp3"), path.join(appRoot, ".data/storage/u1/good.mp3"));
    copyFileSync(path.join(fx, "silent.mp3"), path.join(appRoot, ".data/storage/u1/silent.mp3"));
    const dbPath = path.join(appRoot, ".data/mock-db.json");
    writeFileSync(dbPath, JSON.stringify({ version: 1, tracks: [
      { id: "t-good", title: "Good", genre: "Hip-hop", status: "pending", storage_path: "u1/good.mp3", ai_made: false, suno_paid_plan: null, rights_owner_ok: true },
      { id: "t-silent", title: "Silent", genre: "Ambient", status: "pending", storage_path: "u1/silent.mp3", ai_made: false, suno_paid_plan: null, rights_owner_ok: true },
      { id: "t-live", title: "Already live", genre: "Lo-fi", status: "approved", storage_path: "u1/good.mp3", ai_made: false, suno_paid_plan: null, rights_owner_ok: true },
    ], verdicts: [] }));
    const rows = await auditMockDb(dbPath, { repoRoot: appRoot, log: () => {} });
    expect(rows.map((r: { track_id: string }) => r.track_id).sort()).toEqual(["t-good", "t-silent"]);
    const after = JSON.parse(readFileSync(dbPath, "utf8"));
    expect(after.tracks.find((t: { id: string }) => t.id === "t-good").status).toBe("pending");
    expect(after.verdicts.find((v: { track_id: string }) => v.track_id === "t-good").verdict).toBe("approve");
    expect(after.verdicts.find((v: { track_id: string }) => v.track_id === "t-silent").verdict).toBe("reject");
    // second run is idempotent
    expect(await auditMockDb(dbPath, { repoRoot: appRoot, log: () => {} })).toHaveLength(0);
  });
});

describe.skipIf(!ffmpeg)("NR-14 HLS step (ffmpeg in the auditor)", () => {
  it("makes a VOD fMP4 HLS rendition (playlist + init + 6 s segments) that ffprobe can read", async () => {
    const out = path.join(work, "hls-test");
    const files = (await makeHls(path.join(root, "public/test-audio/nuvu-test-01.mp3"), out)) as string[];
    expect(files).toContain("index.m3u8");
    expect(files).toContain("init.mp4");
    const playlist = readFileSync(path.join(out, "index.m3u8"), "utf8");
    expect(playlist).toMatch(/#EXT-X-PLAYLIST-TYPE:VOD/);
    expect(playlist).toMatch(/#EXT-X-TARGETDURATION:6/);
    expect(playlist).toMatch(/#EXT-X-ENDLIST/);
    const probe = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name", "-of", "csv=p=0", path.join(out, "index.m3u8")]).toString().trim();
    expect(new Set(probe.split(/\s+/).filter(Boolean))).toEqual(new Set(["aac"]));
  });
});
