import { describe, expect, it } from "vitest";
import { needsResync, resolveNowPlaying, type Slot } from "@/lib/station";

const slots: Slot[] = [
  { track_id: "a", starts_at_ms: 0, ends_at_ms: 60_000 },
  { track_id: "b", starts_at_ms: 60_000, ends_at_ms: 100_000 },
  { track_id: "c", starts_at_ms: 100_000, ends_at_ms: 150_000 },
];

describe("virtual-live resolver (A1)", () => {
  it("two listeners 30 s apart get the same track at the shared offset", () => {
    const first = resolveNowPlaying(slots, 10_000);
    const second = resolveNowPlaying(slots, 40_000);
    expect(first.current?.track_id).toBe("a");
    expect(second.current?.track_id).toBe("a");
    // Listener 1 has been playing for 30 s by the time listener 2 joins: both at 40 s.
    expect(first.offsetMs + 30_000).toBe(second.offsetMs);
  });
  it("lists up-next in order", () => {
    expect(resolveNowPlaying(slots, 10_000).next.map((s) => s.track_id).slice(0, 2)).toEqual(["b", "c"]);
  });
  it("A7: keeps playing past the end of the last build by looping it", () => {
    const r = resolveNowPlaying(slots, 150_000 * 3 + 70_000);
    expect(r.current?.track_id).toBe("b");
    expect(r.offsetMs).toBe(10_000);
    expect(r.looping).toBe(true);
  });
  it("in a gap nothing is on air and the next slot is queued", () => {
    const r = resolveNowPlaying([slots[0]!, slots[2]!], 80_000);
    expect(r.current).toBeNull();
    expect(r.next[0]?.track_id).toBe("c");
  });
  it("resyncs only when drift exceeds 2 s", () => {
    expect(needsResync(10, 11.9)).toBe(false);
    expect(needsResync(10, 12.5)).toBe(true);
  });
});
