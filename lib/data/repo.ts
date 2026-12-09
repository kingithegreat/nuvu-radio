import type { Artist, PendingItem, SearchHit, Track, TrackWithArtist, Verdict, Viewer } from "../types";
import type { ValidUpload } from "../validation";
import type { Slot } from "../station";
import type { UploadTarget } from "../storage";

export type AdminAction = "approve" | "reject" | "takedown";
export interface StationData { slots: Slot[]; tracks: Map<string, TrackWithArtist>; buildId: string | null }
export interface BuildResult { build_id: string; slots: number; starts_at: string; ends_at: string; tracks: number }

/** Data access. Demo mode = in-memory/JSON mock; Supabase mode = RLS-protected Postgres. Same rules either way. */
export interface Repo {
  readonly mode: "demo" | "supabase";
  listPublicArtists(): Promise<(Artist & { track_count: number })[]>;
  getArtistBySlug(slug: string, viewer: Viewer | null): Promise<Artist | null>;
  listArtistTracks(artistId: string, viewer: Viewer | null): Promise<Track[]>;
  /** Returns the track only if this viewer may play it (public, or owner/admin preview). */
  getPlayableTrack(id: string, viewer: Viewer | null, preview: boolean): Promise<TrackWithArtist | null>;
  getStation(): Promise<StationData>;
  search(q: string, viewer: Viewer | null): Promise<SearchHit[]>;
  createPendingTrack(viewer: Viewer, input: ValidUpload): Promise<{ track: Track; upload: UploadTarget }>;
  listMyTracks(viewer: Viewer): Promise<(Track & { verdicts: Verdict[] })[]>;
  listAdminTracks(viewer: Viewer): Promise<{ pending: PendingItem[]; live: TrackWithArtist[]; hiddenArtists: Artist[] }>;
  adminAction(viewer: Viewer, trackId: string, action: AdminAction, reason: string | null): Promise<Track>;
  buildSchedule(viewer: Viewer, opts?: { hours?: number; noRepeatWithin?: number }): Promise<BuildResult>;
  recordPlay(trackId: string, clientHash: string | null): Promise<void>;
}

export class RepoError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

let cached: Repo | null = null;
export async function getRepo(): Promise<Repo> {
  if (cached) return cached;
  const { supabaseConfigured } = await import("../config");
  if (supabaseConfigured()) {
    const { SupabaseRepo } = await import("./supabase");
    cached = new SupabaseRepo();
  } else {
    const { MockRepo } = await import("./mock");
    cached = new MockRepo();
  }
  return cached;
}
