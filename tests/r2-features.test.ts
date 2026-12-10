import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pickLiveSource, validLiveUrl } from "@/lib/live";
import { sniffImage, validateProfile } from "@/lib/profile";
import { nzDayRange, renderSummaryMarkdown } from "@/lib/summary";
import { validateTakedown } from "@/lib/takedown";

describe("NR-23 live DJ hook (design only)", () => {
  it("player ignores an empty live URL even when the flag is on", () => {
    expect(pickLiveSource("", true)).toEqual({ kind: "schedule" });
    expect(pickLiveSource("   ", true)).toEqual({ kind: "schedule" });
    expect(pickLiveSource(null, true)).toEqual({ kind: "schedule" });
    expect(pickLiveSource(undefined, true)).toEqual({ kind: "schedule" });
  });
  it("flag off by default: a valid URL is ignored", () => {
    expect(pickLiveSource("https://live.example.org/stream", false)).toEqual({ kind: "schedule" });
    expect(pickLiveSource("https://live.example.org/stream")).toEqual({ kind: "schedule" }); // env flag unset in tests
  });
  it("only https streams are accepted", () => {
    expect(validLiveUrl("http://live.example.org/stream")).toBeNull();
    expect(validLiveUrl("javascript:alert(1)")).toBeNull();
    expect(pickLiveSource("https://live.example.org/stream", true)).toEqual({ kind: "live", url: "https://live.example.org/stream" });
  });
});

describe("NR-17 profile validation", () => {
  it("accepts https socials and trims", () => {
    const v = validateProfile({ name: " Demo ", bio: " hi ", socials: { instagram: "https://instagram.com/demo", website: "" } });
    expect(v).toEqual({ ok: true, value: { name: "Demo", bio: "hi", socials: { instagram: "https://instagram.com/demo" } } });
  });
  it("rejects javascript:/http links, unknown networks and long bios", () => {
    const v = validateProfile({ name: "D", bio: "x".repeat(601), socials: { instagram: "javascript:alert(1)", website: "http://x.com", myspace: "https://myspace.com/a" } });
    expect(v.ok).toBe(false);
    if (!v.ok) expect(Object.keys(v.errors).sort()).toEqual(["bio", "name", "socials.instagram", "socials.myspace", "socials.website"]);
  });
  it("sniffs real image bytes, not the declared type", () => {
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).toBe("image/png");
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImage(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
  });
});

describe("NR-19 / NR-20 helpers", () => {
  it("summary markdown has the headline numbers", () => {
    const md = renderSummaryMarkdown({ date: "2026-12-10", uploads: 2, pending: 1, approved_today: 1, rejected_today: 0, auditor: { approve: 2 }, plays: 9,
      takedowns_open: 1, takedowns_new: 1, schedule_built: true, live_tracks: 7, top_tracks: [{ title: "Low Glow (Test Audio)", plays: 5 }] });
    expect(md).toMatch(/# Nuvu Radio daily summary: 2026-12-10/);
    expect(md).toMatch(/Plays \(anonymous, deduped\): \*\*9\*\*/);
    expect(md).toMatch(/1\. Low Glow \(Test Audio\) \(5 plays\)/);
  });
  it("NZ day range follows daylight saving (NZDT = UTC+13)", () => {
    const [from, to] = nzDayRange("2026-12-10");
    expect(new Date(from).toISOString()).toBe("2026-12-09T11:00:00.000Z");
    expect(to - from).toBe(86_400_000);
  });
  it("takedown validation requires good faith + a valid email", () => {
    expect(validateTakedown({ track_ref: "Low Glow", claimant_name: "A B", claimant_email: "bad", relationship: "owner", details: "This is mine, not licensed." }).ok).toBe(false);
    expect(validateTakedown({ track_ref: "Low Glow", claimant_name: "A B", claimant_email: "a@b.nz", relationship: "owner", details: "This is mine, not licensed.", good_faith: true }).ok).toBe(true);
  });
});

describe("demo-mode features (mock repo)", () => {
  let dir: string;
  const artist = { id: "00000000-0000-4000-8000-00000000d002", role: "artist" as const, displayName: "Demo Artist" };
  const admin = { id: "00000000-0000-4000-8000-00000000d003", role: "admin" as const, displayName: "Demo Admin" };
  beforeAll(() => { dir = mkdtempSync(path.join(tmpdir(), "nuvu-r2f-")); process.env.NUVU_DATA_DIR = dir; });
  afterAll(() => { rmSync(dir, { recursive: true, force: true }); delete process.env.NUVU_DATA_DIR; });

  it("NR-17: artist edits own profile; slug/published untouched", async () => {
    const { MockRepo } = await import("@/lib/data/mock");
    const repo = new MockRepo();
    const a = await repo.updateMyArtist(artist, { name: "Demo Artist", bio: "New bio", socials: { instagram: "https://instagram.com/demo" } });
    expect(a.bio).toBe("New bio");
    expect(a.slug).toBe("demo-artist");
    expect(a.published).toBe(true);
  });
  it("NR-18: stats count plays per track over 7/30 days", async () => {
    const { MockRepo } = await import("@/lib/data/mock");
    const repo = new MockRepo();
    const { rows } = await repo.myStats(artist);
    expect(Array.isArray(rows)).toBe(true);
  });
  it("NR-20: takedown -> outbox row to the placeholder address -> one-click remove takes it off air", async () => {
    const { MockRepo } = await import("@/lib/data/mock");
    const repo = new MockRepo();
    const res = await repo.submitTakedown({ track_ref: "http://localhost:3000/track/a0000000-0000-4000-8000-000000000003", claimant_name: "Claimant", claimant_email: "c@example.org", relationship: "owner", details: "Not licensed for broadcast.", good_faith: true });
    expect(res.track_id).toBe("a0000000-0000-4000-8000-000000000003");
    const { requests, outbox } = await repo.listTakedowns(admin);
    expect(outbox[0]!.to_address).toBe("takedown@nuvu-radio.invalid");
    expect(outbox[0]!.status).toBe("queued");
    await repo.resolveTakedown(admin, requests[0]!.id, "remove");
    expect(await repo.getPlayableTrack(res.track_id!, null, false)).toBeNull();
    const station = await repo.getStation();
    expect(station.slots.some((s) => s.track_id === res.track_id && s.ends_at_ms > Date.now())).toBe(false);
  });
  it("NR-19: daily summary is stored as a row with markdown (admin only)", async () => {
    const { MockRepo } = await import("@/lib/data/mock");
    const repo = new MockRepo();
    await expect(repo.generateSummary(artist)).rejects.toThrow(/admin/);
    const s = await repo.generateSummary(admin);
    expect(s.markdown).toMatch(/Takedown requests: 1 new/);
    expect((await repo.listSummaries(admin))[0]!.summary_date).toBe(s.summary_date);
  });
});
