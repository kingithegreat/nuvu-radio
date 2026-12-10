import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { buildSchedule } from "../schedule-builder";
import { getStorage } from "../storage";
import { wordSimilarity, similarity } from "../trigram";
import type { Artist, PendingItem, Profile, ScheduleRow, SearchHit, Track, TrackWithArtist, Verdict, Viewer } from "../types";
import { slugify, type ValidUpload } from "../validation";
import { canSeeArtist, canSeeTrack, isPublicTrack } from "../visibility";
import { dataDir } from "./paths";
import { NIGHTLY, nzBuildDate, RepoError, type AdminAction, type BuildResult, type NightlyResult, type Repo, type StationData } from "./repo";
import { DEMO_USERS, SEED_ARTISTS, SEED_TRACKS } from "./seed";

interface MockDb {
  version: 1; users: Profile[]; artists: Artist[]; tracks: Track[];
  uploads: { id: string; track_id: string; uploader_id: string; original_filename: string; size_bytes: number; mime: string; created_at: string }[];
  verdicts: Verdict[]; schedule: ScheduleRow[]; plays: { id: number; track_id: string; played_at: string; client_hash: string | null }[];
  schedule_builds?: { build_date: string; build_id: string; slots: number; starts_at: string; ends_at: string; source: string; created_at: string }[];
}

const DEFAULT_HOURS = 6;
let mem: { db: MockDb; mtime: number } | null = null;
const file = () => path.join(dataDir(), "mock-db.json");

function seed(): MockDb {
  const db: MockDb = { version: 1, users: DEMO_USERS.map(({ label: _l, ...u }) => u), artists: structuredClone(SEED_ARTISTS),
    tracks: structuredClone(SEED_TRACKS), uploads: [], verdicts: [], schedule: [], plays: [] };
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
  return { ...t, artist: { id: a.id, name: a.name, slug: a.slug, published: a.published } };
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
  const slots = buildSchedule(live.map((t) => ({ id: t.id, genre: t.genre, duration_s: Number(t.duration_s) })),
    { startAtMs, durationMs: hours * 3_600_000, noRepeatWithin, minGapMinutes, seed: Math.floor(startAtMs / 1000) });
  let id = db.schedule.reduce((m, s) => Math.max(m, s.id), 0);
  for (const s of slots) db.schedule.push({ id: ++id, track_id: s.track_id, starts_at: new Date(s.starts_at_ms).toISOString(), ends_at: new Date(s.ends_at_ms).toISOString(), built_at: builtAt, build_id: buildId });
  return { build_id: buildId, slots: slots.length, tracks: live.length,
    starts_at: new Date(startAtMs).toISOString(), ends_at: new Date(slots.at(-1)?.ends_at_ms ?? startAtMs).toISOString() };
}

function requireAdmin(v: Viewer) { if (v.role !== "admin") throw new RepoError("admin only", 403); }

export class MockRepo implements Repo {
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
    if (!latest) return { slots: [], tracks: new Map(), buildId: null };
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
    return { slots, tracks, buildId: latest.build_id };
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
      if (score >= 0.5) hits.push({ kind: "track", id: t.id, title: t.title, subtitle: `${a.name}${t.genre ? " · " + t.genre : ""}`, artist_slug: a.slug, score });
    }
    return hits.sort((x, y) => y.score - x.score || x.title.localeCompare(y.title)).slice(0, 20);
  }
  async createPendingTrack(viewer: Viewer, input: ValidUpload) {
    if (viewer.role === "listener") throw new RepoError("Switch to an artist account to upload", 403);
    const db = load();
    let artist = db.artists.find((a) => a.owner_id === viewer.id);
    if (!artist) {
      artist = { id: crypto.randomUUID(), owner_id: viewer.id, name: viewer.displayName, slug: slugify(viewer.displayName) + "-" + viewer.id.slice(0, 4),
        bio: null, artwork_url: null, socials: {}, published: true, created_at: new Date().toISOString() };
      db.artists.push(artist);
    }
    const id = crypto.randomUUID();
    const objectPath = `${viewer.id}/${id}.mp3`;
    const track: Track = { id, artist_id: artist.id, title: input.title, genre: input.genre, artwork_url: null, duration_s: input.duration_s,
      storage_path: objectPath, status: "pending", ai_made: input.ai_made, suno_paid_plan: input.suno_paid_plan, rights_owner_ok: true,
      is_test_audio: false, rejection_reason: null, takedown_at: null, created_at: new Date().toISOString() };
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
