import { STATION_NAME } from "./config";
import type { Repo } from "./data/repo";
import { resolveNowPlaying } from "./station";
import type { NowPlaying, PublicTrack, TrackWithArtist } from "./types";

export function toPublic(t: TrackWithArtist): PublicTrack {
  return { id: t.id, title: t.title, genre: t.genre, duration_s: Number(t.duration_s ?? 0), is_test_audio: t.is_test_audio,
    artist: { name: t.artist.name, slug: t.artist.slug, artwork_url: t.artist.artwork_url ?? null, emoji: t.artist.emoji ?? null }, audio_url: `/api/audio/${t.id}`,
    hls_url: t.hls_path ? (t.hls_path.startsWith("test-audio/") ? "/" + t.hls_path : `/api/hls/${t.id}/index.m3u8`) : null };
}

export async function getNowPlaying(repo: Repo, nowMs = Date.now()): Promise<NowPlaying> {
  const station = await repo.getStation();
  const r = resolveNowPlaying(station.slots, nowMs, 5);
  const cur = r.current ? station.tracks.get(r.current.track_id) : undefined;
  return {
    server_time: nowMs,
    station: { name: STATION_NAME, mode: repo.mode, looping: r.looping },
    current: r.current && cur ? { ...toPublic(cur), started_at: r.current.starts_at_ms, ends_at: r.current.ends_at_ms, offset_s: r.offsetMs / 1000 } : null,
    next: r.next.flatMap((s) => { const t = station.tracks.get(s.track_id); return t ? [{ ...toPublic(t), starts_at: s.starts_at_ms }] : []; }),
  };
}
