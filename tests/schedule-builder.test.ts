import { describe, expect, it } from "vitest";
import { buildSchedule, type BuildTrack } from "@/lib/schedule-builder";

const tracks: BuildTrack[] = [
  { id: "h1", genre: "Hip-hop", duration_s: 50 }, { id: "h2", genre: "Hip-hop", duration_s: 40 },
  { id: "h3", genre: "Hip-hop", duration_s: 45 }, { id: "l1", genre: "Lo-fi", duration_s: 60 },
  { id: "e1", genre: "Electronic", duration_s: 55 }, { id: "r1", genre: "R&B", duration_s: 48 },
];

describe("schedule builder (NR-5)", () => {
  const slots = buildSchedule(tracks, { startAtMs: 0, durationMs: 3_600_000, noRepeatWithin: 4, seed: 7 });
  it("fills the window with contiguous slots", () => {
    expect(slots[0]!.starts_at_ms).toBe(0);
    for (let i = 1; i < slots.length; i++) expect(slots[i]!.starts_at_ms).toBe(slots[i - 1]!.ends_at_ms);
    expect(slots[slots.length - 1]!.ends_at_ms).toBeGreaterThanOrEqual(3_600_000);
  });
  it("never repeats a track within N slots", () => {
    for (let i = 0; i < slots.length; i++) {
      const window = slots.slice(Math.max(0, i - 4), i).map((s) => s.track_id);
      expect(window).not.toContain(slots[i]!.track_id);
    }
  });
  it("balances genres: no back-to-back genre when alternatives exist, and hip-hop does not dominate", () => {
    const g = (id: string) => tracks.find((t) => t.id === id)!.genre;
    // With N=2 a non-hip-hop candidate always remains, so back-to-back genres must never happen.
    const loose = buildSchedule(tracks, { startAtMs: 0, durationMs: 3_600_000, noRepeatWithin: 2, seed: 7 });
    for (let i = 1; i < loose.length; i++) expect(g(loose[i]!.track_id)).not.toBe(g(loose[i - 1]!.track_id));
    const share = slots.filter((s) => g(s.track_id) === "Hip-hop").length / slots.length;
    // Hip-hop is 50% of the catalogue; balancing keeps its airtime below that even with the N=4 no-repeat rule.
    expect(share).toBeLessThan(0.45);
  });
  it("A3: a newly approved track is included in the next build", () => {
    const next = buildSchedule([...tracks, { id: "new", genre: "Soul", duration_s: 42 }], { startAtMs: 0, durationMs: 1_800_000, seed: 3 });
    expect(next.some((s) => s.track_id === "new")).toBe(true);
  });
  it("is deterministic for a seed and handles a single track", () => {
    expect(buildSchedule(tracks, { startAtMs: 0, durationMs: 600_000, seed: 1 })).toEqual(buildSchedule(tracks, { startAtMs: 0, durationMs: 600_000, seed: 1 }));
    expect(buildSchedule([tracks[0]!], { startAtMs: 0, durationMs: 200_000 }).length).toBe(4);
  });
});
