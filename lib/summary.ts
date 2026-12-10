// NR-19 daily summary markdown (demo mode). Supabase mode renders the same layout in SQL (generate_daily_summary).
export interface SummaryData {
  date: string; uploads: number; pending: number; approved_today: number; rejected_today: number; auditor: Record<string, number>;
  plays: number; takedowns_open: number; takedowns_new: number; schedule_built: boolean; live_tracks: number; top_tracks: { title: string; plays: number }[];
}
export function renderSummaryMarkdown(d: SummaryData): string {
  const auditor = Object.keys(d.auditor).length ? Object.entries(d.auditor).map(([k, v]) => `${k} ${v}`).join(", ") : "none";
  const top = d.top_tracks.length ? d.top_tracks.map((t, i) => `${i + 1}. ${t.title} (${t.plays} plays)`).join("\n") : "_No plays yet._";
  return `# Nuvu Radio daily summary: ${d.date}

- Uploads: **${d.uploads}** (pending review now: ${d.pending})
- Admin decisions: ${d.approved_today} approved, ${d.rejected_today} rejected
- Auditor verdicts: ${auditor}
- Plays (anonymous, deduped): **${d.plays}**
- Live tracks: ${d.live_tracks}
- Tonight's schedule built: ${d.schedule_built ? "yes" : "no"}
- Takedown requests: ${d.takedowns_new} new, ${d.takedowns_open} open

## Top tracks
${top}
`;
}
/** [from, to) for an NZ calendar day. */
export function nzDayRange(date: string): [number, number] {
  // Find the UTC instant of NZ midnight by probing the offset (handles NZST/NZDT).
  const guess = Date.parse(date + "T00:00:00Z");
  const off = (t: number) => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Pacific/Auckland", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(t));
    const g = (k: string) => Number(parts.find((p) => p.type === k)?.value);
    return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute")) - t;
  };
  const start = guess - off(guess);
  const next = Date.parse(date + "T00:00:00Z") + 86_400_000;
  return [start, next - off(next)];
}
export const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
