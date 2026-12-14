import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { buildSchedule } from "../schedule-builder";
import { getStorage } from "../storage";
import { wordSimilarity, similarity } from "../trigram";
import { mkdir, writeFile as writeFileAsync } from "node:fs/promises";
import { MAX_PENDING_PER_ARTIST, MAX_TRACKS_PER_ARTIST, TAKEDOWN_EMAIL } from "../config";
import { slotAllowed, type ExplicitWindow } from "../explicit";
import { cleanVinyl, resolveVinyl, type VinylPatch, type VinylStyle } from "../vinyl";
import type { ProfilePatch } from "../profile";
import { nzDayRange, renderSummaryMarkdown, UUID_RE, type SummaryData } from "../summary";
import type { Artist, DailySummary, OutboxRow, PendingItem, Profile, ScheduleRow, SearchHit, StatRow, TakedownInput, TakedownRequest, Track, TrackWithArtist, Verdict, Viewer } from "../types";
import { slugify, type ValidUpload } from "../validation";
import { canSeeArtist, canSeeTrack, isPublicTrack } from "../visibility";
import { dataDir } from "./paths";
import { NIGHTLY, nzBuildDate, RepoError, type AdminAction, type BuildResult, type NightlyResult, type Repo, type StationData } from "./repo";
import { DEMO_EXPLICIT_TRACK, DEMO_EXPLICIT_WINDOWS, DEMO_USERS, SEED_ARTISTS, SEED_TRACKS } from "./seed";

interface MockDb {
  version: 1; users: Profile[]; artists: Artist[]; tracks: Track[];
  uploads: { id: string; track_id: string; uploader_id: string; original_filename: string; size_bytes: number; mime: string; created_at: string }[];
  verdicts: Verdict[]; schedule: ScheduleRow[]; plays: { id: number; track_id: string; played_at: string; client_hash: string | null }[];
  schedule_builds?: { build_date: string; build_id: string; slots: number; starts_at: string; ends_at: string; source: string; created_at: string }[];
  takedown_requests?: TakedownRequest[]; outbox?: OutboxRow[]; daily_summaries?: DailySummary[];
  explicit_windows?: ExplicitWindow[];
}

const DEFAULT_HOURS = 6;
let mem: { db: MockDb; mtime: number } | null = null;
const file = () => path.join(dataDir(), "mock-db.json");

function seed(): MockDb {
  const db: MockDb = { version: 1, users: DEMO_USERS.map(({ label: _l, ...u }) => u), artists: structuredClone(SEED_ARTISTS),
    tracks: structuredClone([...SEED_TRACKS, DEMO_EXPLICIT_TRACK]), uploads: [], verdicts: [], schedule: [], plays: [],
    explicit_windows: structuredClone(DEMO_EXPLICIT_WINDOWS) };
  insertBuild(db, Date.now() - 5_000, DEFAULT_HOURS, 4);
  return db;
}

function load(): MockDb {
  const f = file();
  if (existsSync(f)) {
    const mtime = statSync(f).mtimeMs;
    if (!mem || mem.mtime !== mtime) mem = { db: JSON.parse(readFileSync(f, "utf8")) as MockDb, mtime };
    return mem.db;
  }
  const db = seed();
  save(db);
  return db;
}
function save(db: MockDb) {
  mkdirSync(dataDir(), { recursive: true });
  const tmp = file() + ".tmp";
  writeFileSync(tmp, JSON.stringify(db, null, 2));
  renameSync(tmp, file());
  mem = { db, mtime: statSync(file()).mtimeMs };
}

function withArtist(db: MockDb, t: Track): TrackWithArtist {
  const a = db.artists.find((x) => x.id === t.artist_id)!;
  return { ...t, artist: { id: a.id, name: a.name, slug: a.slug, published: a.published, artwork_url: a.artwork_url, emoji: a.emoji ?? null } };
}
const artistOf = (db: MockDb, t: Track) => db.artists.find((a) => a.id === t.artist_id);

function insertBuild(db: MockDb, startAtMs: number, hours: number, noRepeatWithin: number, minGapMinutes = 0): BuildResult {
  const live = db.tracks.filter((t) => isPublicTrack(t, artistOf(db, t)) && (t.duration_s ?? 0) > 0);
  // Fail BEFORE touching the schedule: the station keeps looping the previous build.
  if (!live.length) throw new RepoError("no approved tracks to schedule", 409);
  const buildId = crypto.randomUUID();
  const builtAt = new Date().toISOString();
  // Keep what already aired / is airing; replace everything after the build start.
  db.schedule = db.schedule.filter((s) => Date.parse(s.starts_at) < startAtMs);
  const windows = db.explicit_windows ?? [];
  const slots = buildSchedule(live.map((t) => ({ id: t.id, genre: t.genre, duration_s: Number(t.duration_s), explicit: Boolean(t.explicit) })),
    { startAtMs, durationMs: hours * 3_600_000, noRepeatWithin, minGapMinutes, seed: Math.floor(startAtMs / 1000),
      allow: (t, s, e) => slotAllowed(windows, Boolean(t.explicit), s, e) });
  let id = db.schedule.reduce((m, s) => Math.max(m, s.id), 0);
  for (const s of slots) db.schedule.push({ id: ++id, track_id: s.track_id, starts_at: new Date(s.starts_at_ms).toISOString(), ends_at: new Date(s.ends_at_ms).toISOString(), built_at: builtAt, build_id: buildId });
  return { build_id: buildId, slots: slots.length, tracks: live.length,
    starts_at: new Date(startAtMs).toISOString(), ends_at: new Date(slots.at(-1)?.ends_at_ms ?? startAtMs).toISOString() };
}

function requireAdmin(v: Viewer) { if (v.role !== "admin") throw new RepoError("admin only", 403); }
/** Same as the SQL explicit_prune_schedule trigger: drop future explicit airings that are no longer in an explicit-friendly slot. */
function pruneExplicit(db: MockDb) {
  const windows = db.explicit_windows ?? [];
  const now = Date.now();
  db.schedule = db.schedule.filter((s) => {
    const t = db.tracks.find((x) => x.id === s.track_id);
    return !t?.explicit || Date.parse(s.ends_at) <= now || slotAllowed(windows, true, Date.parse(s.starts_at), Date.parse(s.ends_at));
  });
}

class MockRepoBase {
  readonly mode = "demo" as const;

  async listPublicArtists() {
    const db = load();
    return db.artists.filter((a) => a.published).map((a) => ({ ...a, track_count: db.tracks.filter((t) => t.artist_id === a.id && isPublicTrack(t, a)).length }))
      .filter((a) => a.track_count > 0);
  }
  async getArtistBySlug(slug: string, viewer: Viewer | null) {
    const a = load().artists.find((x) => x.slug === slug);
    return a && canSeeArtist(a, viewer) ? a : null;
  }
  async listArtistTracks(artistId: string, viewer: Viewer | null) {
    const db = load();
    const a = db.artists.find((x) => x.id === artistId);
    return db.tracks.filter((t) => t.artist_id === artistId && canSeeTrack(t, a, viewer)).sort((x, y) => x.title.localeCompare(y.title));
  }
  async getPlayableTrack(id: string, viewer: Viewer | null, preview: boolean) {
    const db = load();
    const t = db.tracks.find((x) => x.id === id);
    if (!t) return null;
    const a = artistOf(db, t);
    if (isPublicTrack(t, a)) return withArtist(db, t);
    if (preview && viewer && (viewer.role === "admin" || a?.owner_id === viewer.id)) return withArtist(db, t);
    return null;
  }
  async getStation(): Promise<StationData> {
    const db = load();
    const latest = db.schedule.reduce<ScheduleRow | null>((m, s) => (!m || s.built_at > m.built_at ? s : m), null);
    if (!latest) return { slots: [], tracks: new Map(), buildId: null, windows: db.explicit_windows ?? [] };
    const tracks = new Map<string, TrackWithArtist>();
    const slots = [];
    // The latest build plus anything still airing from an earlier one.
    const now = Date.now();
    for (const s of db.schedule) {
      if (s.build_id !== latest.build_id && Date.parse(s.ends_at) < now) continue;
      const t = db.tracks.find((x) => x.id === s.track_id);
      if (!t || !isPublicTrack(t, artistOf(db, t))) continue; // same as schedule RLS: hidden tracks drop out
      tracks.set(t.id, withArtist(db, t));
      slots.push({ track_id: s.track_id, starts_at_ms: Date.parse(s.starts_at), ends_at_ms: Date.parse(s.ends_at) });
    }
    return { slots, tracks, buildId: latest.build_id, windows: db.explicit_windows ?? [] };
  }
  async search(q: string, viewer: Viewer | null): Promise<SearchHit[]> {
    const db = load();
    const query = q.trim().toLowerCase();
    if (query.length < 2) return [];
    const hits: SearchHit[] = [];
    for (const a of db.artists) {
      if (!canSeeArtist(a, viewer) || !a.published) continue;
      const score = Math.max(wordSimilarity(query, a.name), similarity(query, a.name), a.name.toLowerCase().includes(query) ? 1 : 0);
      if (score >= 0.5) hits.push({ kind: "artist", id: a.id, title: a.name, subtitle: a.bio ?? "", artist_slug: a.slug, score });
    }
    for (const t of db.tracks) {
      const a = artistOf(db, t);
      if (!a || !isPublicTrack(t, a)) continue;
      const score = Math.max(wordSimilarity(query, t.title), wordSimilarity(query, a.name) * 0.9, wordSimilarity(query, t.genre ?? "") * 0.8);
      if (score >= 0.5) hits.push({ kind: "track", id: t.id, title: t.title, subtitle: `${a.name}${t.genre ? " · " + t.genre : ""}`, artist_slug: a.slug, score, explicit: Boolean(t.explicit) });
    }
    return hits.sort((x, y) => y.score - x.score || x.title.localeCompare(y.title)).slice(0, 20);
  }
  async createPendingTrack(viewer: Viewer, input: ValidUpload) {
    const db = load();
    let artist = db.artists.find((a) => a.owner_id === viewer.id);
    // Like Supabase mode, a listener becomes an artist once they have set up an artist profile (onboarding).
    if (viewer.role === "listener" && !artist) throw new RepoError("Set up your artist profile first", 403);
    if (!artist) {
      artist = { id: crypto.randomUUID(), owner_id: viewer.id, name: viewer.displayName, slug: slugify(viewer.displayName) + "-" + viewer.id.slice(0, 4),
        bio: null, artwork_url: null, socials: {}, published: true, created_at: new Date().toISOString() };
      db.artists.push(artist);
    }
    if (viewer.role !== "admin") {
      const active = db.tracks.filter((t) => t.artist_id === artist.id && !t.takedown_at && t.status !== "rejected");
      if (active.filter((t) => t.status === "pending").length >= MAX_PENDING_PER_ARTIST) {
        throw new RepoError(`You already have ${MAX_PENDING_PER_ARTIST} tracks waiting for review. Wait for approval before uploading more.`, 429);
      }
      if (active.length >= MAX_TRACKS_PER_ARTIST) {
        throw new RepoError(`You've reached the ${MAX_TRACKS_PER_ARTIST}-track limit per artist.`, 429);
      }
    }
    const id = crypto.randomUUID();
    const objectPath = `${viewer.id}/${id}.mp3`;
    const track: Track = { id, artist_id: artist.id, title: input.title, genre: input.genre, artwork_url: null, duration_s: input.duration_s,
      storage_path: objectPath, status: "pending", ai_made: input.ai_made, suno_paid_plan: input.suno_paid_plan, rights_owner_ok: true,
      rights_proof_type: input.rights_proof_type, rights_proof_note: input.rights_proof_note,
      rights_proof_url: input.rights_proof_url, rights_signature: input.rights_signature,
      is_test_audio: false, rejection_reason: null, takedown_at: null, created_at: new Date().toISOString(),
      explicit: input.explicit, age_confirmed: input.age_confirmed, terms_accepted_at: new Date().toISOString(), terms_version: input.terms_version };
    db.tracks.push(track);
    db.uploads.push({ id: crypto.randomUUID(), track_id: id, uploader_id: viewer.id, original_filename: input.filename, size_bytes: input.size_bytes, mime: input.mime, created_at: track.created_at });
    save(db);
    const upload = await (await getStorage()).createUploadTarget(objectPath);
    return { track, upload };
  }
  async listMyTracks(viewer: Viewer) {
    const db = load();
    const mine = new Set(db.artists.filter((a) => a.owner_id === viewer.id).map((a) => a.id));
    return db.tracks.filter((t) => mine.has(t.artist_id)).map((t) => ({ ...t, verdicts: db.verdicts.filter((v) => v.track_id === t.id) }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  async listAdminTracks(viewer: Viewer) {
    requireAdmin(viewer);
    const db = load();
    const pending: PendingItem[] = db.tracks.filter((t) => t.status === "pending")
      .map((t) => ({ ...withArtist(db, t), verdicts: db.verdicts.filter((v) => v.track_id === t.id).sort((a, b) => b.created_at.localeCompare(a.created_at)) }))
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    const live = db.tracks.filter((t) => t.status === "approved" && !t.takedown_at).map((t) => withArtist(db, t));
    return { pending, live, hiddenArtists: db.artists.filter((a) => !a.published) };
  }
  async adminAction(viewer: Viewer, trackId: string, action: AdminAction, reason: string | null) {
    requireAdmin(viewer);
    const db = load();
    const t = db.tracks.find((x) => x.id === trackId);
    if (!t) throw new RepoError("track not found", 404);
    const now = new Date().toISOString();
    if (action === "mark-explicit" || action === "mark-clean") {
      t.explicit = action === "mark-explicit";
      pruneExplicit(db);
      save(db);
      return t;
    }
    if (action === "approve") { t.status = "approved"; t.rejection_reason = null; }
    else if (action === "reject") { t.status = "rejected"; t.rejection_reason = reason; }
    else {
      t.status = "rejected"; t.takedown_at = now; t.rejection_reason = `takedown: ${reason}`;
      db.schedule = db.schedule.filter((s) => !(s.track_id === t.id && Date.parse(s.ends_at) > Date.now()));
    }
    db.verdicts.push({ id: crypto.randomUUID(), track_id: t.id, source: "admin", verdict: action === "approve" ? "approve" : "reject",
      loudness_lufs: null, peak_db: null, silence_s: null, decode_ok: null, fingerprint: null, tags: [], reasons: reason ? [reason] : [], created_at: now });
    save(db);
    return t;
  }
  async buildSchedule(viewer: Viewer, opts: { hours?: number; noRepeatWithin?: number } = {}) {
    requireAdmin(viewer);
    const db = load();
    // Start right after whatever is on air now, so nobody's track is cut off mid-play.
    const now = Date.now();
    const onAir = db.schedule.find((s) => Date.parse(s.starts_at) <= now && now < Date.parse(s.ends_at));
    const startAt = onAir ? Date.parse(onAir.ends_at) : now;
    const res = insertBuild(db, startAt, Math.min(Math.max(opts.hours ?? DEFAULT_HOURS, 1), 12), opts.noRepeatWithin ?? 4);
    save(db);
    return res;
  }
  async recordPlay(trackId: string, clientHash: string | null) {
    const db = load();
    const t = db.tracks.find((x) => x.id === trackId);
    if (!t || !isPublicTrack(t, artistOf(db, t))) return false;
    const client = clientHash?.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64) || null;
    const cutoff = Date.now() - 10 * 60_000; // same device + same track within 10 min counts once (matches record_play)
    if (client && db.plays.some((p) => p.track_id === trackId && p.client_hash === client && Date.parse(p.played_at) > cutoff)) return false;
    db.plays.push({ id: db.plays.length + 1, track_id: trackId, played_at: new Date().toISOString(), client_hash: client });
    save(db);
    return true;
  }
  async runNightlyBuild(opts: { force?: boolean; buildDate?: string } = {}): Promise<NightlyResult> {
    const db = load();
    const buildDate = opts.buildDate ?? nzBuildDate();
    db.schedule_builds ??= [];
    if (!opts.force && db.schedule_builds.some((b) => b.build_date === buildDate)) return { status: "exists", build_date: buildDate };
    const now = Date.now();
    const onAir = db.schedule.find((s) => Date.parse(s.starts_at) <= now && now < Date.parse(s.ends_at));
    const res = insertBuild(db, onAir ? Date.parse(onAir.ends_at) : now, NIGHTLY.hours, NIGHTLY.noRepeatWithin, NIGHTLY.minGapMinutes);
    db.schedule_builds = db.schedule_builds.filter((b) => b.build_date !== buildDate);
    db.schedule_builds.push({ build_date: buildDate, build_id: res.build_id, slots: res.slots, starts_at: res.starts_at, ends_at: res.ends_at, source: "cron", created_at: new Date().toISOString() });
    save(db);
    return { status: "built", build_date: buildDate, ...res };
  }
}

export function demoUsers() { return DEMO_USERS; }

function takedownTrack(db: MockDb, t: Track, reason: string) {
  t.status = "rejected"; t.takedown_at = new Date().toISOString(); t.rejection_reason = `takedown: ${reason}`;
  db.schedule = db.schedule.filter((s) => !(s.track_id === t.id && Date.parse(s.ends_at) > Date.now()));
}

export class MockRepo extends MockRepoBase implements Repo {
  async listExplicitWindows() { return [...(load().explicit_windows ?? [])].sort((a, b) => a.start_minute - b.start_minute); }
  async addExplicitWindow(viewer: Viewer, w: Omit<ExplicitWindow, "id">) {
    requireAdmin(viewer);
    const db = load();
    const row = { id: crypto.randomUUID(), ...w };
    (db.explicit_windows ??= []).push(row);
    save(db);
    return row;
  }
  async deleteExplicitWindow(viewer: Viewer, id: string) {
    requireAdmin(viewer);
    const db = load();
    db.explicit_windows = (db.explicit_windows ?? []).filter((w) => w.id !== id);
    pruneExplicit(db);
    save(db);
  }
  async createMyArtist(viewer: Viewer, patch: ProfilePatch & { artwork_url?: string | null }) {
    const db = load();
    if (db.artists.some((a) => a.owner_id === viewer.id)) throw new RepoError("You already have an artist profile", 409);
    const artist: Artist = { id: crypto.randomUUID(), owner_id: viewer.id, name: patch.name, slug: slugify(patch.name) + "-" + viewer.id.slice(-4),
      bio: patch.bio, artwork_url: patch.artwork_url ?? null, socials: patch.socials as Record<string, string>, published: true, created_at: new Date().toISOString() };
    db.artists.push(artist);
    save(db);
    return artist;
  }
  async deleteMyAccount(viewer: Viewer) {
    const db = load();
    const mine = new Set(db.artists.filter((a) => a.owner_id === viewer.id).map((a) => a.id));
    const trackIds = new Set(db.tracks.filter((t) => mine.has(t.artist_id)).map((t) => t.id));
    db.artists = db.artists.filter((a) => !mine.has(a.id));
    db.tracks = db.tracks.filter((t) => !trackIds.has(t.id));
    db.uploads = db.uploads.filter((u) => !trackIds.has(u.track_id) && u.uploader_id !== viewer.id);
    db.verdicts = db.verdicts.filter((v) => !trackIds.has(v.track_id));
    db.schedule = db.schedule.filter((s) => !trackIds.has(s.track_id));
    db.plays = db.plays.filter((p) => !trackIds.has(p.track_id));
    for (const r of db.takedown_requests ?? []) if (r.track_id && trackIds.has(r.track_id)) r.track_id = null;
    save(db);
    for (const dir of ["tracks", "artwork"]) rmSync(path.join(dataDir(), "storage", dir, viewer.id), { recursive: true, force: true });
    rmSync(path.join(dataDir(), "storage", viewer.id), { recursive: true, force: true });
    return { tracks: trackIds.size };
  }
  async getMyArtist(viewer: Viewer) {
    return load().artists.find((a) => a.owner_id === viewer.id) ?? null;
  }
  async updateMyArtist(viewer: Viewer, patch: ProfilePatch & { artwork_url?: string | null }) {
    const db = load();
    const a = db.artists.find((x) => x.owner_id === viewer.id);
    if (!a) throw new RepoError("Upload a track first to create your artist profile", 404);
    a.name = patch.name; a.bio = patch.bio; a.socials = patch.socials as Record<string, string>;
    if (patch.artwork_url !== undefined) a.artwork_url = patch.artwork_url;
    if (patch.emoji !== undefined) a.emoji = patch.emoji;
    save(db);
    return a;
  }
  async uploadArtwork(viewer: Viewer, bytes: Uint8Array, mime: string) {
    const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
    const name = `artwork-${Date.now().toString(36)}.${ext}`;
    const dir = path.join(dataDir(), "storage", "artwork", viewer.id);
    await mkdir(dir, { recursive: true });
    await writeFileAsync(path.join(dir, name), bytes);
    return `/api/artwork/${viewer.id}/${name}`;
  }
  async myStats(viewer: Viewer) {
    const db = load();
    const artist = db.artists.find((a) => a.owner_id === viewer.id) ?? null;
    if (!artist) return { artist, rows: [] };
    const now = Date.now();
    const rows: StatRow[] = db.tracks.filter((t) => t.artist_id === artist.id).map((t) => {
      const ps = db.plays.filter((p) => p.track_id === t.id).map((p) => Date.parse(p.played_at));
      return { track_id: t.id, title: t.title, status: t.status, plays_total: ps.length,
        plays_7d: ps.filter((x) => x > now - 7 * 864e5).length, plays_30d: ps.filter((x) => x > now - 30 * 864e5).length };
    }).sort((a, b) => b.plays_30d - a.plays_30d || a.title.localeCompare(b.title));
    return { artist, rows };
  }
  async generateSummary(viewer: Viewer | "cron", date?: string) {
    if (viewer !== "cron") requireAdmin(viewer);
    const db = load();
    const d = date ?? nzBuildDate();
    const [from, to] = nzDayRange(d);
    const inDay = (iso: string) => { const t = Date.parse(iso); return t >= from && t < to; };
    const auditor: Record<string, number> = {};
    db.verdicts.filter((v) => v.source === "auditor" && inDay(v.created_at)).forEach((v) => { auditor[v.verdict] = (auditor[v.verdict] ?? 0) + 1; });
    const playsToday = db.plays.filter((p) => inDay(p.played_at));
    const counts = new Map<string, number>();
    playsToday.forEach((p) => counts.set(p.track_id, (counts.get(p.track_id) ?? 0) + 1));
    const data: SummaryData = {
      date: d,
      uploads: db.tracks.filter((t) => inDay(t.created_at) && !t.is_test_audio).length,
      pending: db.tracks.filter((t) => t.status === "pending").length,
      approved_today: new Set(db.verdicts.filter((v) => v.source === "admin" && v.verdict === "approve" && inDay(v.created_at)).map((v) => v.track_id)).size,
      rejected_today: new Set(db.verdicts.filter((v) => v.source === "admin" && v.verdict === "reject" && inDay(v.created_at)).map((v) => v.track_id)).size,
      auditor, plays: playsToday.length,
      takedowns_open: (db.takedown_requests ?? []).filter((r) => r.status === "open").length,
      takedowns_new: (db.takedown_requests ?? []).filter((r) => inDay(r.created_at)).length,
      schedule_built: (db.schedule_builds ?? []).some((b) => b.build_date === d),
      live_tracks: db.tracks.filter((t) => isPublicTrack(t, artistOf(db, t))).length,
      top_tracks: [...counts.entries()].map(([id, plays]) => ({ title: db.tracks.find((t) => t.id === id)?.title ?? id, plays }))
        .sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title)).slice(0, 5),
    };
    const row: DailySummary = { summary_date: d, data: data as unknown as Record<string, unknown>, markdown: renderSummaryMarkdown(data), created_at: new Date().toISOString() };
    db.daily_summaries = [row, ...(db.daily_summaries ?? []).filter((s) => s.summary_date !== d)];
    save(db);
    return row;
  }
  async listSummaries(viewer: Viewer, limit = 7) {
    requireAdmin(viewer);
    return [...(load().daily_summaries ?? [])].sort((a, b) => b.summary_date.localeCompare(a.summary_date)).slice(0, limit);
  }
  async submitTakedown(input: TakedownInput) {
    const db = load();
    const ref = input.track_ref.trim();
    const byId = UUID_RE.exec(ref)?.[0]?.toLowerCase();
    const match = db.tracks.find((t) => (byId ? t.id === byId : t.title.toLowerCase() === ref.toLowerCase()) && isPublicTrack(t, artistOf(db, t)));
    const req: TakedownRequest = { ...input, id: crypto.randomUUID(), track_id: match?.id ?? null, status: "open", resolved_at: null, created_at: new Date().toISOString() };
    (db.takedown_requests ??= []).push(req);
    (db.outbox ??= []).push({ id: crypto.randomUUID(), to_address: TAKEDOWN_EMAIL, subject: `Takedown request: ${ref.slice(0, 120)}`,
      body: `A takedown request was filed on Nuvu Radio.\n\nTrack: ${ref}\nMatched track id: ${match?.id ?? "none"}\nFrom: ${input.claimant_name} <${input.claimant_email}> (${input.relationship})\n\n${input.details}\n\nReview it in /admin (one-click remove).`,
      kind: "takedown", related_id: req.id, status: "queued", created_at: req.created_at });
    save(db);
    return { id: req.id, track_id: req.track_id };
  }
  async listTakedowns(viewer: Viewer) {
    requireAdmin(viewer);
    const db = load();
    const requests = [...(db.takedown_requests ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((r) => ({ ...r, track_title: r.track_id ? db.tracks.find((t) => t.id === r.track_id)?.title ?? null : null }));
    return { requests, outbox: [...(db.outbox ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)) };
  }
  async resolveTakedown(viewer: Viewer, id: string, action: "remove" | "dismiss") {
    requireAdmin(viewer);
    const db = load();
    const r = (db.takedown_requests ?? []).find((x) => x.id === id);
    if (!r) throw new RepoError("request not found", 404);
    if (action === "remove") {
      const t = db.tracks.find((x) => x.id === r.track_id);
      if (!t) throw new RepoError("request has no matched track", 409);
      takedownTrack(db, t, `request ${id}`);
      db.verdicts.push({ id: crypto.randomUUID(), track_id: t.id, source: "admin", verdict: "reject", loudness_lufs: null, peak_db: null, silence_s: null,
        decode_ok: null, fingerprint: null, tags: [], reasons: [`takedown request ${id}`], created_at: new Date().toISOString() });
      r.status = "removed";
    } else r.status = "dismissed";
    r.resolved_at = new Date().toISOString();
    save(db);
  }
  async updateUsername(viewer: Viewer, displayName: string) {
    const db = load();
    const p = db.users.find((x) => x.id === viewer.id);
    if (p) p.display_name = displayName;
    save(db);
    return { displayName };
  }

  async vinylStyles(trackIds: string[]) {
    const db = load();
    const out = new Map<string, VinylStyle>();
    for (const id of trackIds) {
      const t = db.tracks.find((x) => x.id === id) as (Track & { vinyl?: unknown }) | undefined;
      if (!t) continue;
      const a = db.artists.find((x) => x.id === t.artist_id) as (Artist & { vinyl?: unknown }) | undefined;
      if (cleanVinyl(a?.vinyl) || cleanVinyl(t.vinyl)) out.set(id, resolveVinyl(a?.vinyl, t.vinyl));
    }
    return out;
  }
  async myVinyl(viewer: Viewer) {
    const a = load().artists.find((x) => x.owner_id === viewer.id) as (Artist & { vinyl?: unknown }) | undefined;
    return a ? { artist: cleanVinyl(a.vinyl), artwork_url: a.artwork_url, name: a.name } : null;
  }
  async saveMyVinyl(viewer: Viewer, vinyl: VinylPatch | null) {
    const db = load();
    const a = db.artists.find((x) => x.owner_id === viewer.id) as (Artist & { vinyl?: unknown }) | undefined;
    if (!a) throw new RepoError("Set up your artist profile first", 404);
    a.vinyl = vinyl;
    save(db);
  }
  async setTrackVinyl(viewer: Viewer, trackId: string, vinyl: VinylPatch | null) {
    const db = load();
    const t = db.tracks.find((x) => x.id === trackId) as (Track & { vinyl?: unknown }) | undefined;
    const a = t ? db.artists.find((x) => x.id === t.artist_id) : undefined;
    if (!t || !a || (a.owner_id !== viewer.id && viewer.role !== "admin")) throw new RepoError("Track not found", 404);
    t.vinyl = vinyl;
    save(db);
  }
}
