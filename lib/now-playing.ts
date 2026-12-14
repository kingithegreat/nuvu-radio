import { STATION_NAME } from "./config";
import type { Repo } from "./data/repo";
import { currentWindow, slotAllowed } from "./explicit";
import { resolveNowPlaying } from "./station";
import type { NowPlaying, PublicTrack, TrackWithArtist } from "./types";

export function toPublic(t: TrackWithArtist): PublicTrack {
  return { id: t.id, title: t.title, genre: t.genre, duration_s: Number(t.duration_s ?? 0), is_test_audio: t.is_test_audio,
    artist: { name: t.artist.name, slug: t.artist.slug, artwork_url: t.artist.artwork_url ?? null, emoji: t.artist.emoji ?? null }, audio_url: `/api/audio/${t.id}`,
    hls_url: t.hls_path ? (t.hls_path.startsWith("test-audio/") ? "/" + t.hls_path : `/api/hls/${t.id}/index.m3u8`) : null,
    explicit: Boolean(t.explicit), artwork_url: t.artwork_url ?? null };
}

export async function getNowPlaying(repo: Repo, nowMs = Date.now()): Promise<NowPlaying> {
  const station = await repo.getStation();
  // Look further ahead than we show, because explicit slots that fall outside an explicit-friendly window are dropped.
  const r = resolveNowPlaying(station.slots, nowMs, 12);
  const ok = (trackId: string, start: number, end: number) => {
    const t = station.tracks.get(trackId);
    // R3 hard rule at play time too: an explicit track never airs in a clean slot, even if an old build or a looped
    // build would put it there (e.g. an admin removed the explicit-friendly window after the build).
    return t && slotAllowed(station.windows, Boolean(t.explicit), start, end) ? t : undefined;
  };
  const cur = r.current ? ok(r.current.track_id, r.current.starts_at_ms, r.current.ends_at_ms) : undefined;
  const win = currentWindow(station.windows, nowMs);
  // Vinyl customisation: fetched with the tracks already resolved above (<= 6 ids). Empty before the migration.
  const ids = [cur?.id, ...r.next.map((s) => s.track_id)].filter((x): x is string => Boolean(x));
  const vinyl = typeof repo.vinylStyles === "function" ? await repo.vinylStyles([...new Set(ids)]).catch(() => new Map<string, import("./vinyl").VinylStyle>()) : new Map<string, import("./vinyl").VinylStyle>();
  const withVinyl = <T extends PublicTrack>(t: T): T => { const v = vinyl.get(t.id); return v ? { ...t, vinyl: v } : t; };
  return {
    server_time: nowMs,
    station: { name: STATION_NAME, mode: repo.mode, looping: r.looping, explicit_window: win ? { label: win.window.label, ends_at: win.ends_at } : null },
    current: r.current && cur ? { ...withVinyl(toPublic(cur)), started_at: r.current.starts_at_ms, ends_at: r.current.ends_at_ms, offset_s: r.offsetMs / 1000 } : null,
    next: r.next.flatMap((s) => { const t = ok(s.track_id, s.starts_at_ms, s.ends_at_ms); return t ? [{ ...withVinyl(toPublic(t)), starts_at: s.starts_at_ms }] : []; }).slice(0, 5),
  };
}
