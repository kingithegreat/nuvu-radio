// Schedule builder (NR-5 / NR-15): genre balance + no repeat within N tracks (hard) + no repeat within M minutes
// (best effort: only broken when the catalogue is too small to fill the gap). Pure + deterministic for a given seed.
export interface BuildTrack { id: string; genre: string | null; duration_s: number; explicit?: boolean }
export interface BuildOptions {
  startAtMs: number; durationMs: number; noRepeatWithin?: number; minGapMinutes?: number; seed?: number;
  /** R3 hard rule: may this track air in [startMs, endMs)? Used to keep explicit tracks out of clean slots. */
  allow?: (track: BuildTrack, startMs: number, endMs: number) => boolean;
}
/** When nothing is allowed at this moment (e.g. a clean slot and only explicit tracks), leave a short gap and retry. */
const GAP_STEP_MS = 60_000;
export interface BuiltSlot { track_id: string; starts_at_ms: number; ends_at_ms: number }

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildSchedule(tracks: BuildTrack[], opts: BuildOptions): BuiltSlot[] {
  const usable = tracks.filter((t) => t.duration_s > 0);
  if (!usable.length) return [];
  const rand = mulberry32(opts.seed ?? 1);
  const n = Math.max(0, Math.min(opts.noRepeatWithin ?? 4, usable.length - 1));
  const genreKey = (t: BuildTrack) => (t.genre ?? "other").toLowerCase();
  const genres = new Set(usable.map(genreKey));
  const genrePlays = new Map<string, number>();
  const trackPlays = new Map<string, number>();
  const lastStart = new Map<string, number>();
  const gapMs = Math.max(0, opts.minGapMinutes ?? 0) * 60_000;
  const history: BuildTrack[] = [];
  const slots: BuiltSlot[] = [];
  let t = opts.startAtMs;
  const end = opts.startAtMs + opts.durationMs;
  while (t < end && slots.length < 20_000) {
    const recent = new Set(n > 0 ? history.slice(-n).map((h) => h.id) : []);
    const lastGenre = history.length ? genreKey(history[history.length - 1]!) : null;
    const fits = (c: BuildTrack) => !opts.allow || opts.allow(c, t, t + Math.round(c.duration_s * 1000));
    // The allow rule is hard; "no repeat within N" is relaxed only when the allow rule leaves nothing else.
    let candidates = usable.filter((c) => !recent.has(c.id) && fits(c));
    if (!candidates.length) candidates = usable.filter(fits);
    if (!candidates.length) { t += GAP_STEP_MS; continue; }
    let best: BuildTrack | null = null;
    let bestScore = Infinity;
    for (const c of candidates) {
      const g = genreKey(c);
      const score = (genrePlays.get(g) ?? 0) * 10 + (trackPlays.get(c.id) ?? 0) * 3
        + (genres.size > 1 && g === lastGenre ? 1000 : 0)
        + (gapMs > 0 && lastStart.has(c.id) && t - lastStart.get(c.id)! < gapMs ? 100_000 : 0) + rand();
      if (score < bestScore) { bestScore = score; best = c; }
    }
    const pick = best!;
    const dur = Math.round(pick.duration_s * 1000);
    slots.push({ track_id: pick.id, starts_at_ms: t, ends_at_ms: t + dur });
    history.push(pick);
    lastStart.set(pick.id, t);
    genrePlays.set(genreKey(pick), (genrePlays.get(genreKey(pick)) ?? 0) + 1);
    trackPlays.set(pick.id, (trackPlays.get(pick.id) ?? 0) + 1);
    t += dur;
  }
  return slots;
}
