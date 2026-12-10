// Virtual-live resolver (NR-3): which slot is on air at a given instant, the offset into it, and what's next.
// Every listener asks the same server clock, so everyone hears the same track at the same offset (A1).
export interface Slot { track_id: string; starts_at_ms: number; ends_at_ms: number }
export interface Resolved { current: Slot | null; offsetMs: number; next: Slot[]; looping: boolean }

export function resolveNowPlaying(slotsIn: Slot[], nowMs: number, upNext = 5): Resolved {
  const slots = [...slotsIn].sort((a, b) => a.starts_at_ms - b.starts_at_ms);
  if (!slots.length) return { current: null, offsetMs: 0, next: [], looping: false };
  const first = slots[0]!;
  const last = slots[slots.length - 1]!;
  let shift = 0;
  let looping = false;
  // Past the end of the last build (or before it): loop the build so the station never goes silent (A7).
  if (nowMs >= last.ends_at_ms || nowMs < first.starts_at_ms) {
    const cycle = last.ends_at_ms - first.starts_at_ms;
    const k = Math.floor((nowMs - first.starts_at_ms) / cycle);
    shift = k * cycle;
    looping = true;
  }
  const at = (i: number): Slot => {
    const wrap = Math.floor(i / slots.length);
    const s = slots[((i % slots.length) + slots.length) % slots.length]!;
    const extra = wrap * (last.ends_at_ms - first.starts_at_ms);
    return { track_id: s.track_id, starts_at_ms: s.starts_at_ms + shift + extra, ends_at_ms: s.ends_at_ms + shift + extra };
  };
  let idx = slots.findIndex((s) => s.starts_at_ms + shift <= nowMs && nowMs < s.ends_at_ms + shift);
  let current: Slot | null = null;
  let offsetMs = 0;
  if (idx >= 0) {
    current = at(idx);
    offsetMs = nowMs - current.starts_at_ms;
  } else {
    // In a gap (e.g. a taken-down slot): next slot is "up next", nothing on air until it starts.
    idx = slots.findIndex((s) => s.starts_at_ms + shift > nowMs) - 1;
  }
  const next: Slot[] = [];
  for (let i = idx + 1; next.length < Math.min(upNext, Math.max(slots.length, upNext)); i++) next.push(at(i));
  return { current, offsetMs, next, looping };
}

/** Client-side drift check: true when the player is more than toleranceS off the shared clock. */
export function needsResync(audioTimeS: number, expectedS: number, toleranceS = 2): boolean {
  return Math.abs(audioTimeS - expectedS) > toleranceS;
}
