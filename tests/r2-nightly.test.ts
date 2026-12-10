import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSchedule, type BuildTrack } from "@/lib/schedule-builder";

// NR-15 (demo-mode cron path + TS builder) and NR-18 dedupe in the mock repo.
const many: BuildTrack[] = Array.from({ length: 40 }, (_, i) => ({ id: "t" + i, genre: ["Hip-hop", "Lo-fi", "Drill", "R&B"][i % 4]!, duration_s: 180 }));

describe("schedule builder: no repeat within M minutes (NR-15)", () => {
  it("keeps a track out for at least M minutes when the catalogue is big enough", () => {
    const slots = buildSchedule(many, { startAtMs: 0, durationMs: 26 * 3_600_000, noRepeatWithin: 4, minGapMinutes: 60, seed: 3 });
    expect(slots.at(-1)!.ends_at_ms).toBeGreaterThanOrEqual(24 * 3_600_000);
    const last = new Map<string, number>();
    for (const s of slots) {
      const prev = last.get(s.track_id);
      if (prev !== undefined) expect(s.starts_at_ms - prev).toBeGreaterThanOrEqual(60 * 60_000);
      last.set(s.track_id, s.starts_at_ms);
    }
  });
  it("still fills the day when the catalogue is too small for M (best effort, N still holds)", () => {
    const small = many.slice(0, 6);
    const slots = buildSchedule(small, { startAtMs: 0, durationMs: 24 * 3_600_000, noRepeatWithin: 4, minGapMinutes: 120, seed: 3 });
    expect(slots.at(-1)!.ends_at_ms).toBeGreaterThanOrEqual(24 * 3_600_000);
    for (let i = 0; i < slots.length; i++) expect(slots.slice(Math.max(0, i - 4), i).map((s) => s.track_id)).not.toContain(slots[i]!.track_id);
  });
});

describe("demo-mode nightly build + plays (mock repo)", () => {
  let dir: string;
  beforeAll(() => { dir = mkdtempSync(path.join(tmpdir(), "nuvu-r2-")); process.env.NUVU_DATA_DIR = dir; });
  afterAll(() => { rmSync(dir, { recursive: true, force: true }); delete process.env.NUVU_DATA_DIR; });

  it("is idempotent per NZ day and fills 24h+", async () => {
    const { MockRepo } = await import("@/lib/data/mock");
    const repo = new MockRepo();
    const first = await repo.runNightlyBuild({ buildDate: "2026-12-11" });
    expect(first.status).toBe("built");
    if (first.status !== "built") throw new Error("unreachable");
    expect(Date.parse(first.ends_at) - Date.parse(first.starts_at)).toBeGreaterThanOrEqual(24 * 3_600_000);
    const station = await repo.getStation();
    const second = await repo.runNightlyBuild({ buildDate: "2026-12-11" });
    expect(second.status).toBe("exists");
    expect((await repo.getStation()).buildId).toBe(station.buildId);
    expect([...station.tracks.keys()]).not.toContain("a0000000-0000-4000-8000-000000000007"); // Longwhite420 hidden
  });

  it("a failed build keeps the previous build looping", async () => {
    const { MockRepo } = await import("@/lib/data/mock");
    const repo = new MockRepo();
    const admin = { id: "00000000-0000-4000-8000-00000000d003", role: "admin" as const, displayName: "Demo Admin" };
    const before = (await repo.getStation()).buildId;
    const live = (await repo.listAdminTracks(admin)).live;
    for (const t of live) await repo.adminAction(admin, t.id, "reject", "test");
    await expect(repo.runNightlyBuild({ buildDate: "2026-12-12" })).rejects.toThrow(/no approved tracks/);
    for (const t of live) await repo.adminAction(admin, t.id, "approve", null);
    expect((await repo.getStation()).buildId).toBe(before);
  });

  it("dedupes plays from the same device within 10 minutes", async () => {
    const { MockRepo } = await import("@/lib/data/mock");
    const repo = new MockRepo();
    const id = "a0000000-0000-4000-8000-000000000002";
    expect(await repo.recordPlay(id, "dev-a")).toBe(true);
    expect(await repo.recordPlay(id, "dev-a")).toBe(false);
    expect(await repo.recordPlay(id, "dev-b")).toBe(true);
    expect(await repo.recordPlay("a0000000-0000-4000-8000-000000000007", "dev-a")).toBe(false);
  });
});
