import type { Artist, DailySummary, OutboxRow, PendingItem, SearchHit, StatRow, TakedownInput, TakedownRequest, Track, TrackWithArtist, Verdict, Viewer } from "../types";
import type { ProfilePatch } from "../profile";
import type { ValidUpload } from "../validation";
import type { Slot } from "../station";
import type { UploadTarget } from "../storage";
import type { ExplicitWindow } from "../explicit";

export type AdminAction = "approve" | "reject" | "takedown" | "mark-explicit" | "mark-clean";
export interface StationData { slots: Slot[]; tracks: Map<string, TrackWithArtist>; buildId: string | null; windows: ExplicitWindow[] }
export interface BuildResult { build_id: string; slots: number; starts_at: string; ends_at: string; tracks: number }
export type NightlyResult = { status: "built"; build_date: string } & BuildResult | { status: "exists"; build_date: string } | { status: "delegated"; detail: string };
/** NZ calendar day used as the nightly build key (idempotency). */
export function nzBuildDate(at = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}
export const NIGHTLY = { hours: 26, noRepeatWithin: 4, minGapMinutes: 30 } as const;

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
  /** Returns true when counted, false when deduped / not public. */
  recordPlay(trackId: string, clientHash: string | null): Promise<boolean>;
  /** NR-15 nightly build. Idempotent per NZ day; on failure the previous build keeps looping. */
  runNightlyBuild(opts?: { force?: boolean; buildDate?: string }): Promise<NightlyResult>;
  // NR-17 profile
  getMyArtist(viewer: Viewer): Promise<Artist | null>;
  updateMyArtist(viewer: Viewer, patch: ProfilePatch & { artwork_url?: string | null }): Promise<Artist>;
  uploadArtwork(viewer: Viewer, bytes: Uint8Array, mime: string): Promise<string>;
  // NR-18 stats
  myStats(viewer: Viewer): Promise<{ artist: Artist | null; rows: StatRow[] }>;
  // NR-19 daily summary
  generateSummary(viewer: Viewer | "cron", date?: string): Promise<DailySummary>;
  listSummaries(viewer: Viewer, limit?: number): Promise<DailySummary[]>;
  // NR-20 takedowns
  submitTakedown(input: TakedownInput): Promise<{ id: string; track_id: string | null }>;
  listTakedowns(viewer: Viewer): Promise<{ requests: TakedownRequest[]; outbox: OutboxRow[] }>;
  resolveTakedown(viewer: Viewer, id: string, action: "remove" | "dismiss"): Promise<void>;
  updateUsername(viewer: Viewer, displayName: string): Promise<{ displayName: string }>;
  // R3 explicit-friendly time slots (admin-managed; public read)
  listExplicitWindows(): Promise<ExplicitWindow[]>;
  addExplicitWindow(viewer: Viewer, w: Omit<ExplicitWindow, "id">): Promise<ExplicitWindow>;
  deleteExplicitWindow(viewer: Viewer, id: string): Promise<void>;
  // R3 accounts
  /** First-time onboarding: creates the caller's artist profile (and makes a listener an artist). */
  createMyArtist(viewer: Viewer, patch: ProfilePatch & { artwork_url?: string | null }): Promise<Artist>;
  /** Deletes the caller's account, artist profile and every track (audio files included where the backend allows). */
  deleteMyAccount(viewer: Viewer): Promise<{ tracks: number }>;
  // Vinyl customisation. Reads return empty maps before the migration is applied.
  vinylStyles(trackIds: string[]): Promise<Map<string, import("../vinyl").VinylStyle>>;
  /** The caller's artist default plus their own tracks (for the pickers). */
  myVinyl(viewer: Viewer): Promise<{ artist: import("../vinyl").VinylPatch | null; artwork_url: string | null; name: string } | null>;
  saveMyVinyl(viewer: Viewer, vinyl: import("../vinyl").VinylPatch | null): Promise<void>;
  /** Per-track override; only the owning artist (or an admin). */
  setTrackVinyl(viewer: Viewer, trackId: string, vinyl: import("../vinyl").VinylPatch | null): Promise<void>;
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
