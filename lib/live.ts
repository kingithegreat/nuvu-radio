// NR-23 live DJ hook — DESIGN ONLY. No VPS is provisioned. See docs/LIVE_DJ.md.
// When NEXT_PUBLIC_LIVE_DJ_ENABLED=on AND a valid https live stream URL is supplied, the player would switch from the
// scheduled virtual-live loop to the live stream. Anything else (flag off, empty/whitespace/non-https URL) is ignored.
export const LIVE_DJ_ENABLED = process.env.NEXT_PUBLIC_LIVE_DJ_ENABLED === "on";

export type LiveSource = { kind: "live"; url: string } | { kind: "schedule" };

export function validLiveUrl(url: string | null | undefined): string | null {
  const u = (url ?? "").trim();
  if (!u) return null;
  try {
    const parsed = new URL(u);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch { return null; }
}

/** Pure: which source should the player use? Defaults to the schedule. */
export function pickLiveSource(liveUrl: string | null | undefined, enabled: boolean = LIVE_DJ_ENABLED): LiveSource {
  const url = enabled ? validLiveUrl(liveUrl) : null;
  return url ? { kind: "live", url } : { kind: "schedule" };
}
