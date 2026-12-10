// Supabase-mode repo. All user-facing reads/writes go through the user's session, so Postgres RLS enforces the rules.
// Exercised end to end against a local Supabase stack (supabase start) by scripts/e2e-supabase.mjs, locally and in CI.
import { getStorage } from "../storage";
import { supabaseServer } from "../supabase/server";
import type { Artist, PendingItem, SearchHit, Track, TrackWithArtist, Verdict, Viewer } from "../types";
import { slugify, type ValidUpload } from "../validation";
import { NIGHTLY, RepoError, type AdminAction, type BuildResult, type NightlyResult, type Repo, type StationData } from "./repo";

const TRACK_WITH_ARTIST = "*, artist:artists!inner(id,name,slug,published)";
function fail(error: { message: string } | null, status = 500): asserts error is null {
  if (error) throw new RepoError(error.message, status);
}

export class SupabaseRepo implements Repo {
  readonly mode = "supabase" as const;

  async listPublicArtists() {
    const sb = await supabaseServer();
    const { data, error } = await sb.from("artists").select("*, tracks(count)").eq("published", true).order("name");
    fail(error);
    return (data ?? []).map((a) => ({ ...(a as Artist), track_count: (a as { tracks: { count: number }[] }).tracks?.[0]?.count ?? 0 })).filter((a) => a.track_count > 0);
  }
  async getArtistBySlug(slug: string) {
    const sb = await supabaseServer();
    const { data } = await sb.from("artists").select("*").eq("slug", slug).maybeSingle();
    return (data as Artist | null) ?? null;
  }
  async listArtistTracks(artistId: string) {
    const sb = await supabaseServer();
    const { data, error } = await sb.from("tracks").select("*").eq("artist_id", artistId).order("title");
    fail(error);
    return (data ?? []) as Track[];
  }
  async getPlayableTrack(id: string, viewer: Viewer | null, preview: boolean) {
    const sb = await supabaseServer();
    const { data } = await sb.from("tracks").select(TRACK_WITH_ARTIST).eq("id", id).maybeSingle();
    const t = data as TrackWithArtist | null;
    if (!t) return null; // RLS already hid it
    const isPublic = t.status === "approved" && !t.takedown_at && t.artist.published;
    return isPublic || (preview && viewer) ? t : null;
  }
  async getStation(): Promise<StationData> {
    const sb = await supabaseServer();
    const { data: latest } = await sb.from("schedule").select("build_id").order("built_at", { ascending: false }).limit(1).maybeSingle();
    if (!latest) return { slots: [], tracks: new Map(), buildId: null };
    const cols = `track_id, starts_at, ends_at, track:tracks!inner(${TRACK_WITH_ARTIST})`;
    // Upcoming window first (a nightly build can hold ~2k short slots; PostgREST caps rows at 1000).
    let { data, error } = await sb.from("schedule").select(cols).gt("ends_at", new Date(Date.now() - 60_000).toISOString()).order("starts_at").limit(1000);
    fail(error);
    if (!data?.length) {
      // Build has run out (e.g. last night's cron failed): loop the latest build.
      ({ data, error } = await sb.from("schedule").select(cols).eq("build_id", latest.build_id).order("starts_at").limit(1000));
      fail(error);
    }
    const tracks = new Map<string, TrackWithArtist>();
    const slots = [];
    for (const row of (data ?? []) as unknown as { track_id: string; starts_at: string; ends_at: string; track: TrackWithArtist }[]) {
      if (row.track.status !== "approved" || row.track.takedown_at || !row.track.artist.published) continue;
      tracks.set(row.track_id, row.track);
      slots.push({ track_id: row.track_id, starts_at_ms: Date.parse(row.starts_at), ends_at_ms: Date.parse(row.ends_at) });
    }
    return { slots, tracks, buildId: latest.build_id as string };
  }
  async search(q: string): Promise<SearchHit[]> {
    const sb = await supabaseServer();
    const { data, error } = await sb.rpc("search_catalog", { q, max_results: 20 });
    fail(error);
    return (data ?? []) as SearchHit[];
  }
  async createPendingTrack(viewer: Viewer, input: ValidUpload) {
    const sb = await supabaseServer();
    if (viewer.role === "listener") {
      const { error } = await sb.from("profiles").update({ role: "artist" }).eq("id", viewer.id);
      fail(error, 403);
    }
    let { data: artist } = await sb.from("artists").select("*").eq("owner_id", viewer.id).limit(1).maybeSingle();
    if (!artist) {
      const ins = await sb.from("artists").insert({ owner_id: viewer.id, name: viewer.displayName, slug: slugify(viewer.displayName) + "-" + viewer.id.slice(0, 4), published: true }).select("*").single();
      fail(ins.error, 403);
      artist = ins.data;
    }
    const id = crypto.randomUUID();
    const objectPath = `${viewer.id}/${id}.mp3`;
    const { data: track, error } = await sb.from("tracks").insert({ id, artist_id: (artist as Artist).id, title: input.title, genre: input.genre,
      duration_s: input.duration_s, storage_path: objectPath, ai_made: input.ai_made, suno_paid_plan: input.suno_paid_plan, rights_owner_ok: true }).select("*").single();
    fail(error, 403);
    const up = await sb.from("uploads").insert({ track_id: id, uploader_id: viewer.id, original_filename: input.filename, size_bytes: input.size_bytes, mime: input.mime });
    fail(up.error, 403);
    return { track: track as Track, upload: await (await getStorage()).createUploadTarget(objectPath) };
  }
  async listMyTracks(viewer: Viewer) {
    const sb = await supabaseServer();
    const { data, error } = await sb.from("tracks").select("*, verdicts(*), artist:artists!inner(owner_id)").eq("artist.owner_id", viewer.id).order("created_at", { ascending: false });
    fail(error);
    return (data ?? []) as (Track & { verdicts: Verdict[] })[];
  }
  async listAdminTracks(viewer: Viewer) {
    if (viewer.role !== "admin") throw new RepoError("admin only", 403);
    const sb = await supabaseServer();
    const [p, l, h] = await Promise.all([
      sb.from("tracks").select(`${TRACK_WITH_ARTIST}, verdicts(*)`).eq("status", "pending").order("created_at"),
      sb.from("tracks").select(TRACK_WITH_ARTIST).eq("status", "approved").is("takedown_at", null).order("title"),
      sb.from("artists").select("*").eq("published", false),
    ]);
    fail(p.error); fail(l.error); fail(h.error);
    return { pending: (p.data ?? []) as PendingItem[], live: (l.data ?? []) as TrackWithArtist[], hiddenArtists: (h.data ?? []) as Artist[] };
  }
  async adminAction(viewer: Viewer, trackId: string, action: AdminAction, reason: string | null) {
    if (viewer.role !== "admin") throw new RepoError("admin only", 403);
    const sb = await supabaseServer();
    const patch = action === "approve" ? { status: "approved", rejection_reason: null }
      : action === "reject" ? { status: "rejected", rejection_reason: reason }
      : { status: "rejected", takedown_at: new Date().toISOString(), rejection_reason: `takedown: ${reason}` };
    const { data, error } = await sb.from("tracks").update(patch).eq("id", trackId).select("*").single();
    fail(error, 403);
    await sb.from("verdicts").insert({ track_id: trackId, source: "admin", verdict: action === "approve" ? "approve" : "reject", reasons: reason ? [reason] : [] });
    return data as Track;
  }
  async buildSchedule(viewer: Viewer, opts: { hours?: number; noRepeatWithin?: number } = {}): Promise<BuildResult> {
    if (viewer.role !== "admin") throw new RepoError("admin only", 403);
    // Same SQL builder pg_cron runs nightly (security definer, admin-checked, one transaction).
    const sb = await supabaseServer();
    const { data, error } = await sb.rpc("build_daily_schedule", { p_hours: Math.min(Math.max(opts.hours ?? NIGHTLY.hours, 1), 48),
      p_no_repeat: opts.noRepeatWithin ?? NIGHTLY.noRepeatWithin, p_min_gap_minutes: NIGHTLY.minGapMinutes, p_force: true, p_source: "admin" });
    fail(error, 403);
    const r = data as { build_id: string; slots: number; tracks: number; starts_at: string; ends_at: string };
    return { build_id: r.build_id, slots: r.slots, tracks: r.tracks, starts_at: r.starts_at, ends_at: r.ends_at };
  }
  async runNightlyBuild(): Promise<NightlyResult> {
    // In Supabase mode the nightly build is a pg_cron job inside Postgres ('nuvu-nightly-schedule', 11:05 UTC).
    // The web app holds no service-role key, so it cannot (and does not need to) trigger it.
    return { status: "delegated", detail: "pg_cron job nuvu-nightly-schedule runs public.build_daily_schedule() daily at 11:05 UTC" };
  }
  async recordPlay(trackId: string, clientHash: string | null) {
    const sb = await supabaseServer();
    const { data, error } = await sb.rpc("record_play", { p_track: trackId, p_client: clientHash });
    return !error && data === true;
  }
}
