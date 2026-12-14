// Supabase-mode repo. All user-facing reads/writes go through the user's session, so Postgres RLS enforces the rules.
// Exercised end to end against a local Supabase stack (supabase start) by scripts/e2e-supabase.mjs, locally and in CI.
import { MAX_PENDING_PER_ARTIST, MAX_TRACKS_PER_ARTIST } from "../config";
import { getStorage } from "../storage";
import { supabaseServer } from "../supabase/server";
import type { ProfilePatch } from "../profile";
import type { ExplicitWindow } from "../explicit";
import { cleanVinyl, resolveVinyl, type VinylPatch, type VinylStyle } from "../vinyl";
import { UUID_RE } from "../summary";
import type { Artist, DailySummary, OutboxRow, PendingItem, SearchHit, StatRow, TakedownInput, TakedownRequest, Track, TrackWithArtist, Verdict, Viewer } from "../types";
import { slugify, type ValidUpload } from "../validation";
import { NIGHTLY, RepoError, type AdminAction, type BuildResult, type NightlyResult, type Repo, type StationData } from "./repo";

const TRACK_WITH_ARTIST = "*, artist:artists!inner(id,name,slug,published,artwork_url,emoji)";
// Database guards (migration 20261214070000_hardening_r3) raise "quota: ..." and "rate_limited: ..." messages.
// Those become HTTP 429 with the plain-English text, instead of a generic 400/403.
const LIMIT_RE = /^(quota|rate_limited):\s*/;
function fail(error: { message: string } | null, status = 500): asserts error is null {
  if (!error) return;
  if (LIMIT_RE.test(error.message)) throw new RepoError(error.message.replace(LIMIT_RE, ""), 429);
  throw new RepoError(error.message, status);
}

/** PostgREST "column not found" for the R3 columns (schema cache miss before the migration runs). */
function isMissingR3Column(e: { message: string; code?: string }): boolean {
  return (e.code === "PGRST204" || /column/i.test(e.message)) && /explicit|age_confirmed|terms_accepted_at|terms_version/.test(e.message);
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
    const windows = await this.listExplicitWindows();
    if (!latest) return { slots: [], tracks: new Map(), buildId: null, windows };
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
    return { slots, tracks, buildId: latest.build_id as string, windows };
  }
  async search(q: string): Promise<SearchHit[]> {
    const sb = await supabaseServer();
    const { data, error } = await sb.rpc("search_catalog", { q, max_results: 20 });
    fail(error);
    const hits = (data ?? []) as SearchHit[];
    // R3: the E badge in results. search_catalog is unchanged; read the explicit flag for the track hits (RLS applies).
    const ids = hits.filter((h) => h.kind === "track").map((h) => h.id);
    if (!ids.length) return hits;
    const { data: flags } = await sb.from("tracks").select("id, explicit").in("id", ids);
    const explicit = new Set(((flags ?? []) as { id: string; explicit?: boolean }[]).filter((f) => f.explicit).map((f) => f.id));
    return hits.map((h) => (h.kind === "track" ? { ...h, explicit: explicit.has(h.id) } : h));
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
    if (viewer.role !== "admin") {
      const { data: existing, error: countErr } = await sb.from("tracks").select("status").eq("artist_id", (artist as Artist).id).is("takedown_at", null).neq("status", "rejected");
      fail(countErr);
      const rows = (existing ?? []) as { status: string }[];
      if (rows.filter((r) => r.status === "pending").length >= MAX_PENDING_PER_ARTIST) {
        throw new RepoError(`You already have ${MAX_PENDING_PER_ARTIST} tracks waiting for review. Wait for approval before uploading more.`, 429);
      }
      if (rows.length >= MAX_TRACKS_PER_ARTIST) {
        throw new RepoError(`You've reached the ${MAX_TRACKS_PER_ARTIST}-track limit per artist.`, 429);
      }
    }
    const id = crypto.randomUUID();
    const objectPath = `${viewer.id}/${id}.mp3`;
    const base = { id, artist_id: (artist as Artist).id, title: input.title, genre: input.genre,
      duration_s: input.duration_s, storage_path: objectPath, ai_made: input.ai_made, suno_paid_plan: input.suno_paid_plan, rights_owner_ok: true,
      rights_proof_type: input.rights_proof_type, rights_proof_note: input.rights_proof_note,
      rights_proof_url: input.rights_proof_url, rights_signature: input.rights_signature };
    const consent = { explicit: input.explicit, age_confirmed: input.age_confirmed, terms_accepted_at: new Date().toISOString(), terms_version: input.terms_version };
    let { data: track, error } = await sb.from("tracks").insert({ ...base, ...consent }).select("*").single();
    // Zero-downtime deploys: if this code is live before migration 20261214100000 is applied, the R3 columns don't exist yet.
    // Fall back to the round 2 insert (the API has already enforced every checkbox) rather than failing uploads.
    if (error && isMissingR3Column(error)) {
      if (input.explicit) throw new RepoError("Explicit uploads open shortly. Please try again later.", 503);
      ({ data: track, error } = await sb.from("tracks").insert(base).select("*").single());
    }
    fail(error, 403);
    const up = await sb.from("uploads").insert({ track_id: id, uploader_id: viewer.id, original_filename: input.filename, size_bytes: input.size_bytes, mime: input.mime });
    if (up.error) {
      await sb.from("tracks").delete().eq("id", id); // don't leave a pending track with no file behind (e.g. storage quota hit)
      fail(up.error, 403);
    }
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
    if (action === "mark-explicit" || action === "mark-clean") {
      // Admin relabel. The DB trigger drops any future airing that is no longer allowed.
      const { data, error } = await sb.from("tracks").update({ explicit: action === "mark-explicit" }).eq("id", trackId).select("*").single();
      fail(error, 403);
      return data as Track;
    }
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
    // Run a lightweight API read here so Vercel's daily cron counts as Supabase API activity and prevents 7-day free-tier auto-pause.
    const sb = await supabaseServer();
    await sb.from("tracks").select("id").limit(1);
    return { status: "delegated", detail: "pg_cron job nuvu-nightly-schedule runs public.build_daily_schedule() daily at 11:05 UTC (keep-alive ok)" };
  }
  async recordPlay(trackId: string, clientHash: string | null) {
    const sb = await supabaseServer();
    const { data, error } = await sb.rpc("record_play", { p_track: trackId, p_client: clientHash });
    return !error && data === true;
  }

  // ---------- NR-17 profile (RLS: artists_update own row; guard trigger blocks owner/slug/published) ----------
  async getMyArtist(viewer: Viewer) {
    const { data } = await (await supabaseServer()).from("artists").select("*").eq("owner_id", viewer.id).limit(1).maybeSingle();
    return (data as Artist | null) ?? null;
  }
  async updateMyArtist(viewer: Viewer, patch: ProfilePatch & { artwork_url?: string | null }) {
    const sb = await supabaseServer();
    const row: Record<string, unknown> = { name: patch.name, bio: patch.bio, socials: patch.socials };
    if (patch.artwork_url !== undefined) row.artwork_url = patch.artwork_url;
    if (patch.emoji !== undefined) row.emoji = patch.emoji;
    const { data, error } = await sb.from("artists").update(row).eq("owner_id", viewer.id).select("*").limit(1).maybeSingle();
    fail(error, 400);
    if (!data) throw new RepoError("Upload a track first to create your artist profile", 404);
    return data as Artist;
  }
  async uploadArtwork(viewer: Viewer, bytes: Uint8Array, mime: string) {
    const sb = await supabaseServer();
    const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
    const objectPath = `${viewer.id}/artwork-${Date.now().toString(36)}.${ext}`;
    const { error } = await sb.storage.from("artwork").upload(objectPath, bytes, { contentType: mime, upsert: false });
    fail(error, 403);
    return sb.storage.from("artwork").getPublicUrl(objectPath).data.publicUrl;
  }
  // ---------- NR-18 stats ----------
  async myStats(viewer: Viewer) {
    const artist = await this.getMyArtist(viewer);
    if (!artist) return { artist, rows: [] };
    const { data, error } = await (await supabaseServer()).rpc("artist_track_stats", { p_artist: artist.id });
    fail(error);
    return { artist, rows: ((data ?? []) as StatRow[]).map((r) => ({ ...r, plays_7d: Number(r.plays_7d), plays_30d: Number(r.plays_30d), plays_total: Number(r.plays_total) })) };
  }
  // ---------- NR-19 daily summary ----------
  async generateSummary(viewer: Viewer | "cron", date?: string) {
    if (viewer === "cron" || viewer.role !== "admin") throw new RepoError("admin only (pg_cron generates it nightly)", 403);
    const { data, error } = await (await supabaseServer()).rpc("generate_daily_summary", date ? { p_date: date } : {});
    fail(error, 403);
    const r = data as { summary_date: string; data: Record<string, unknown>; markdown: string };
    return { summary_date: r.summary_date, data: r.data, markdown: r.markdown };
  }
  async listSummaries(viewer: Viewer, limit = 7) {
    if (viewer.role !== "admin") throw new RepoError("admin only", 403);
    const { data, error } = await (await supabaseServer()).from("daily_summaries").select("*").order("summary_date", { ascending: false }).limit(limit);
    fail(error);
    return (data ?? []) as DailySummary[];
  }
  // ---------- NR-20 takedowns ----------
  async submitTakedown(input: TakedownInput) {
    const sb = await supabaseServer();
    const ref = input.track_ref.trim();
    const byId = UUID_RE.exec(ref)?.[0]?.toLowerCase();
    const found = byId ? await sb.from("tracks").select("id").eq("id", byId).maybeSingle() : await sb.from("tracks").select("id").ilike("title", ref.replace(/[%_]/g, "")).eq("status", "approved").limit(1).maybeSingle();
    const track_id = (found.data as { id: string } | null)?.id ?? null;
    const id = crypto.randomUUID();
    const { error } = await sb.from("takedown_requests").insert({ id, track_id, ...input, track_ref: ref });
    fail(error, 400);
    return { id, track_id };
  }
  async listTakedowns(viewer: Viewer) {
    if (viewer.role !== "admin") throw new RepoError("admin only", 403);
    const sb = await supabaseServer();
    const [r, o] = await Promise.all([
      sb.from("takedown_requests").select("*, track:tracks(title)").order("created_at", { ascending: false }).limit(50),
      sb.from("outbox").select("*").order("created_at", { ascending: false }).limit(50),
    ]);
    fail(r.error); fail(o.error);
    const requests = ((r.data ?? []) as (TakedownRequest & { track: { title: string } | null })[]).map(({ track, ...x }) => ({ ...x, track_title: track?.title ?? null }));
    return { requests, outbox: (o.data ?? []) as OutboxRow[] };
  }
  // ---------- R3 explicit-friendly time slots ----------
  async listExplicitWindows(): Promise<ExplicitWindow[]> {
    // Before the R3 migration is applied the table is missing: treat that as "no explicit-friendly slots" (safe default).
    const { data, error } = await (await supabaseServer()).from("explicit_windows").select("id, label, start_minute, end_minute").order("start_minute");
    return error ? [] : ((data ?? []) as ExplicitWindow[]);
  }
  async addExplicitWindow(viewer: Viewer, w: Omit<ExplicitWindow, "id">) {
    if (viewer.role !== "admin") throw new RepoError("admin only", 403);
    const { data, error } = await (await supabaseServer()).from("explicit_windows").insert(w).select("id, label, start_minute, end_minute").single();
    fail(error, 403);
    return data as ExplicitWindow;
  }
  async deleteExplicitWindow(viewer: Viewer, id: string) {
    if (viewer.role !== "admin") throw new RepoError("admin only", 403);
    const { error } = await (await supabaseServer()).from("explicit_windows").delete().eq("id", id);
    fail(error, 403);
  }
  // ---------- R3 accounts ----------
  async createMyArtist(viewer: Viewer, patch: ProfilePatch & { artwork_url?: string | null }) {
    const sb = await supabaseServer();
    if (await this.getMyArtist(viewer)) throw new RepoError("You already have an artist profile", 409);
    if (viewer.role === "listener") {
      const { error } = await sb.from("profiles").update({ role: "artist", display_name: patch.name }).eq("id", viewer.id);
      fail(error, 403);
    } else {
      await sb.from("profiles").update({ display_name: patch.name }).eq("id", viewer.id);
    }
    const ins = await sb.from("artists").insert({ owner_id: viewer.id, name: patch.name, slug: slugify(patch.name) + "-" + viewer.id.slice(0, 4), published: true }).select("*").single();
    fail(ins.error, 403);
    // bio / socials / artwork go through the normal profile update (same DB checks as editing later).
    return this.updateMyArtist(viewer, patch);
  }
  async deleteMyAccount(viewer: Viewer) {
    const sb = await supabaseServer();
    // Audio and artwork files first, with the user's own session (Storage policies: own folder only).
    for (const bucket of ["tracks", "artwork"]) {
      const { data: files } = await sb.storage.from(bucket).list(viewer.id, { limit: 1000 });
      const paths = (files ?? []).map((f) => `${viewer.id}/${f.name}`);
      if (paths.length) await sb.storage.from(bucket).remove(paths);
    }
    const { data, error } = await sb.rpc("delete_my_account");
    fail(error, 400);
    await sb.auth.signOut();
    return { tracks: Number((data as { tracks?: number } | null)?.tracks ?? 0) };
  }
  async resolveTakedown(viewer: Viewer, id: string, action: "remove" | "dismiss") {
    if (viewer.role !== "admin") throw new RepoError("admin only", 403);
    const { error } = await (await supabaseServer()).rpc("resolve_takedown", { p_request: id, p_action: action });
    fail(error, 400);
  }
  async updateUsername(viewer: Viewer, displayName: string) {
    const sb = await supabaseServer();
    const { data, error } = await sb.from("profiles").update({ display_name: displayName }).eq("id", viewer.id).select("display_name").single();
    fail(error, 400);
    return { displayName: (data as { display_name: string }).display_name };
  }

  // ---------- Vinyl customisation (tolerant of the migration not being applied yet) ----------
  async vinylStyles(trackIds: string[]) {
    const out = new Map<string, VinylStyle>();
    if (!trackIds.length) return out;
    const sb = await supabaseServer();
    const { data, error } = await sb.from("tracks").select("id, artist_id, vinyl").in("id", trackIds);
    if (error || !data) return out;
    const rows = data as { id: string; artist_id: string; vinyl: unknown }[];
    const artistIds = [...new Set(rows.map((r) => r.artist_id))];
    const artistVinyl = new Map<string, unknown>();
    if (artistIds.length) {
      const a = await sb.from("artists").select("id, vinyl").in("id", artistIds);
      if (!a.error) for (const r of (a.data ?? []) as { id: string; vinyl: unknown }[]) artistVinyl.set(r.id, r.vinyl);
    }
    for (const r of rows) {
      const av = artistVinyl.get(r.artist_id);
      if (cleanVinyl(av) || cleanVinyl(r.vinyl)) out.set(r.id, resolveVinyl(av, r.vinyl));
    }
    return out;
  }
  async myVinyl(viewer: Viewer) {
    const a = await this.getMyArtist(viewer) as (Artist & { vinyl?: unknown }) | null;
    if (!a) return null;
    return { artist: cleanVinyl(a.vinyl), artwork_url: a.artwork_url, name: a.name };
  }
  async saveMyVinyl(viewer: Viewer, vinyl: VinylPatch | null) {
    const sb = await supabaseServer();
    const { data, error } = await sb.from("artists").update({ vinyl }).eq("owner_id", viewer.id).select("id");
    if (error && /vinyl/.test(error.message)) throw new RepoError("Record styles open shortly. Please try again later.", 503);
    fail(error, 400);
    if (!data?.length) throw new RepoError("Set up your artist profile first", 404);
  }
  async setTrackVinyl(viewer: Viewer, trackId: string, vinyl: VinylPatch | null) {
    const sb = await supabaseServer();
    // RLS: only the owning artist (or an admin) can update a track.
    const { data, error } = await sb.from("tracks").update({ vinyl }).eq("id", trackId).select("id");
    if (error && /vinyl/.test(error.message)) throw new RepoError("Record styles open shortly. Please try again later.", 503);
    fail(error, 400);
    if (!data?.length) throw new RepoError("Track not found", 404);
  }
}
