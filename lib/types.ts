export type Role = "listener" | "artist" | "admin";
export type TrackStatus = "pending" | "approved" | "rejected";
export type VerdictKind = "approve" | "reject" | "needs-review";

export interface Profile { id: string; role: Role; display_name: string | null }
export interface Viewer { id: string; role: Role; displayName: string; email?: string | null }

export interface Artist {
  id: string; owner_id: string | null; name: string; slug: string; bio: string | null;
  artwork_url: string | null; socials: Record<string, string>; published: boolean; created_at: string;
}

export interface Track {
  id: string; artist_id: string; title: string; genre: string | null; artwork_url: string | null;
  duration_s: number | null; storage_path: string; status: TrackStatus; ai_made: boolean;
  suno_paid_plan: boolean | null; rights_owner_ok: boolean; is_test_audio: boolean;
  rejection_reason: string | null; takedown_at: string | null; created_at: string;
  hls_path?: string | null; hls_ready_at?: string | null;
}

export interface Verdict {
  id: string; track_id: string; source: "auditor" | "admin"; verdict: VerdictKind;
  loudness_lufs: number | null; peak_db: number | null; silence_s: number | null; decode_ok: boolean | null;
  fingerprint: Record<string, unknown> | null; tags: string[]; reasons: string[]; created_at: string;
}

export interface ScheduleRow { id: number; track_id: string; starts_at: string; ends_at: string; built_at: string; build_id: string }

export interface TrackWithArtist extends Track { artist: Pick<Artist, "id" | "name" | "slug" | "published"> }
export interface PendingItem extends TrackWithArtist { verdicts: Verdict[] }

export interface SearchHit { kind: "artist" | "track"; id: string; title: string; subtitle: string; artist_slug: string; score: number }

export interface PublicTrack {
  id: string; title: string; genre: string | null; duration_s: number; is_test_audio: boolean;
  artist: { name: string; slug: string }; audio_url: string;
  /** HLS playlist (NR-14) when the auditor has produced one; progressive MP3 (audio_url) is the fallback. */
  hls_url: string | null;
}

export interface NowPlaying {
  server_time: number;
  station: { name: string; mode: "demo" | "supabase"; looping: boolean };
  current: (PublicTrack & { started_at: number; ends_at: number; offset_s: number }) | null;
  next: (PublicTrack & { starts_at: number })[];
}
