// R3: explicit content. Explicit tracks are allowed, but only inside explicit-friendly time slots on the live station
// (set by an admin) and behind a simple 18+ confirmation. Clean slots never play explicit tracks.
// Pure helpers shared by the scheduler, the now-playing resolver, the API and the UI. Mirrored in SQL by
// public.explicit_slot_ok() (supabase/migrations/20261214100000_polish_r3_explicit_accounts.sql).

/** A daily window in NZ local time, as minutes after midnight. end < start wraps past midnight; start === end = all day. */
export interface ExplicitWindow { id: string; label: string; start_minute: number; end_minute: number }

export const ADULT_KEY = "nuvu_adult_ok";
const DAY = 1440;

const nzParts = new Intl.DateTimeFormat("en-NZ", { timeZone: "Pacific/Auckland", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

/** Minutes after NZ midnight (fractional) for an instant. Follows NZ daylight saving. */
export function nzMinuteOfDay(ms: number): number {
  const p = Object.fromEntries(nzParts.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Number(p.hour) * 60 + Number(p.minute) + Number(p.second) / 60 + (ms % 1000) / 60000;
}

function length(w: Pick<ExplicitWindow, "start_minute" | "end_minute">): number {
  const len = (w.end_minute - w.start_minute + DAY) % DAY;
  return len === 0 ? DAY : len;
}

/** Minutes left in window w from local minute m, or -1 when m is outside it. */
function remaining(w: Pick<ExplicitWindow, "start_minute" | "end_minute">, m: number): number {
  const into = (m - w.start_minute + DAY) % DAY;
  const len = length(w);
  return into < len ? len - into : -1;
}

/** True when the instant falls inside any explicit-friendly window. */
export function isExplicitTime(windows: readonly ExplicitWindow[], ms: number): boolean {
  const m = nzMinuteOfDay(ms);
  return windows.some((w) => remaining(w, m) > 0);
}

/** The window on air at ms (if any) and when it ends. */
export function currentWindow(windows: readonly ExplicitWindow[], ms: number): { window: ExplicitWindow; ends_at: number } | null {
  const m = nzMinuteOfDay(ms);
  let best: { window: ExplicitWindow; ends_at: number } | null = null;
  for (const w of windows) {
    const left = remaining(w, m);
    if (left > 0) { const ends = ms + left * 60_000; if (!best || ends > best.ends_at) best = { window: w, ends_at: ends }; }
  }
  return best;
}

/** A slot may carry an explicit track only when the WHOLE slot sits inside one explicit-friendly window. */
export function explicitSlotOk(windows: readonly ExplicitWindow[], startMs: number, endMs: number): boolean {
  if (endMs <= startMs) return false;
  const m = nzMinuteOfDay(startMs);
  const need = (endMs - startMs) / 60_000;
  return windows.some((w) => { const left = remaining(w, m); return left > 0 && left + 1e-9 >= need; });
}

/** Scheduler/queue rule: clean tracks play anywhere; explicit tracks only in explicit-friendly slots. */
export function slotAllowed(windows: readonly ExplicitWindow[], explicit: boolean, startMs: number, endMs: number): boolean {
  return !explicit || explicitSlotOk(windows, startMs, endMs);
}

export function parseHHMM(s: unknown): number | null {
  const m = typeof s === "string" ? /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(s.trim()) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
export function formatMinute(min: number): string {
  const h = Math.floor(min / 60) % 24; const mm = Math.round(min % 60);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return h12 + (mm ? ":" + String(mm).padStart(2, "0") : "") + (h < 12 ? "am" : "pm");
}
export function describeWindow(w: Pick<ExplicitWindow, "start_minute" | "end_minute">): string {
  return length(w) === DAY ? "all day" : formatMinute(w.start_minute) + " to " + formatMinute(w.end_minute);
}

export function validateWindow(input: unknown): { ok: true; value: Omit<ExplicitWindow, "id"> } | { ok: false; error: string } {
  const o = (input ?? {}) as Record<string, unknown>;
  const label = typeof o.label === "string" ? o.label.trim().slice(0, 60) : "";
  const start = parseHHMM(o.start);
  const end = parseHHMM(o.end);
  if (label.length < 2) return { ok: false, error: "Give the slot a name (for example After Dark)." };
  if (start === null || end === null) return { ok: false, error: "Use 24-hour times like 21:00 and 05:00." };
  return { ok: true, value: { label, start_minute: start, end_minute: end } };
}
