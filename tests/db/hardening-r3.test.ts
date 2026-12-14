import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, dbAvailable, freshDatabase } from "./harness";

const ADMIN = "00000000-0000-4000-8000-0000000004ad";
const A = "00000000-0000-4000-8000-00000000040a";
const B = "00000000-0000-4000-8000-00000000040b";
const A_ARTIST = "dddddddd-0000-4000-8000-000000000004";
const B_ARTIST = "eeeeeeee-0000-4000-8000-000000000004";

describe.skipIf(!dbAvailable)("Round 3 hardening (Postgres)", () => {
  let db: pg.Client;
  let drop: () => Promise<void>;
  beforeAll(async () => {
    ({ client: db, drop } = await freshDatabase());
    await db.query("insert into auth.users (id, email) values ($1,'adm4@t.nuvu'),($2,'a4@t.nuvu'),($3,'b4@t.nuvu')", [ADMIN, A, B]);
    await db.query("update profiles set role='admin' where id=$1", [ADMIN]);
    await db.query("update profiles set role='artist' where id = any($1)", [[A, B]]);
    await db.query("insert into artists (id, owner_id, name, slug, published) values ($1,$2,'Foxtrot','foxtrot',true),($3,$4,'Golf','golf',true)", [A_ARTIST, A, B_ARTIST, B]);
  });
  afterAll(async () => { await drop?.(); });

  /** Like harness.as(), but COMMITS (the quota tests need earlier inserts to stay). Same role + JWT claims. */
  async function asKeep<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
    await db.query("begin");
    try {
      await db.query("set local role " + (uid ? "authenticated" : "anon"));
      await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(uid ? { sub: uid, role: "authenticated" } : { role: "anon" })]);
      const out = await fn();
      await db.query("commit");
      return out;
    } catch (e) { await db.query("rollback"); throw e; }
  }

  let n = 0;
  const newTrack = (artist: string, uid: string | null) =>
    asKeep(uid, () => db.query(`insert into tracks (artist_id, title, storage_path, ai_made, rights_owner_ok) values ($1, 'T' || $2::text, 'q/' || $2::text || '.mp3', false, true) returning id`, [artist, ++n]));
  const clear = () => db.query("delete from tracks where artist_id = any($1)", [[A_ARTIST, B_ARTIST]]);
  const setLimit = (k: string, v: string | null) => v === null ? db.query("delete from app_settings where key=$1", [k])
    : db.query("insert into app_settings (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value", [k, v]);

  // ---- 1. search_path ----
  it("guard triggers have a fixed search_path", async () => {
    const r = await db.query(`select proname, proconfig from pg_proc where pronamespace = 'public'::regnamespace
      and proname in ('guard_profile_role','guard_track_status','guard_track_hls','guard_artist_profile')`);
    expect(r.rowCount).toBe(4);
    for (const row of r.rows) expect(row.proconfig, row.proname).toContain("search_path=public");
  });

  // ---- 2. who can call what ----
  const canExec = async (role: string, fn: string) => (await db.query("select has_function_privilege($1, $2, 'execute') ok", [role, fn])).rows[0].ok as boolean;
  it("clients can no longer call internal trigger/helper functions", async () => {
    for (const fn of ["handle_new_user()", "guard_profile_role()", "guard_track_status()", "takedown_clears_schedule()", "guard_schedule_track()",
      "tracks_search_refresh()", "artists_search_cascade()", "guard_track_hls()", "guard_artist_profile()", "takedown_to_outbox()",
      "guard_track_quota()", "guard_upload_quota()", "guard_takedown_rate()", "app_limit(text, bigint)"]) {
      for (const role of ["anon", "authenticated"]) expect(await canExec(role, "public." + fn), role + " " + fn).toBe(false);
    }
  });
  it("functions the app or RLS needs are still callable", async () => {
    for (const fn of ["is_admin()", "owns_artist(uuid)", "record_play(uuid, text)", "search_catalog(text, integer)"]) {
      for (const role of ["anon", "authenticated"]) expect(await canExec(role, "public." + fn), role + " " + fn).toBe(true);
    }
    for (const fn of ["build_daily_schedule(date, integer, integer, integer, boolean, text)", "artist_track_stats(uuid)", "resolve_takedown(uuid, text)", "generate_daily_summary(date)"]) {
      expect(await canExec("authenticated", "public." + fn), "authenticated " + fn).toBe(true);
      expect(await canExec("service_role", "public." + fn), "service_role " + fn).toBe(true);
      expect(await canExec("anon", "public." + fn), "anon " + fn).toBe(false);
    }
  });
  it("revoked trigger functions still fire for API callers (guards and search keep working)", async () => {
    await clear();
    const ins = await newTrack(A_ARTIST, A);
    expect(ins.rowCount).toBe(1);
    await expect(as(db, A, () => db.query("update tracks set status='approved' where id=$1", [ins.rows[0].id]))).rejects.toThrow(/only admins/);
    await expect(as(db, A, () => db.query("update profiles set role='admin' where id=$1", [A]))).rejects.toThrow(/only admins/);
    expect((await db.query("select search from tracks where id=$1", [ins.rows[0].id])).rows[0].search).not.toBeNull();
  });

  // ---- 3. policies + indexes ----
  it("no RLS policy calls auth.uid() bare (all wrapped in a select)", async () => {
    const r = await db.query("select policyname, coalesce(qual,'') || ' ' || coalesce(with_check,'') as expr from pg_policies where schemaname='public'");
    for (const p of r.rows) {
      const bare = (p.expr.match(/auth\.uid\(\)/g) ?? []).length;
      const wrapped = (p.expr.match(/SELECT auth\.uid\(\)/gi) ?? []).length;
      expect(bare, p.policyname).toBe(wrapped);
    }
  });
  it("every foreign key in public has an index that starts with its columns", async () => {
    const r = await db.query(`select c.conname, c.conrelid::regclass::text tbl from pg_constraint c where c.contype='f' and c.connamespace='public'::regnamespace
      and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and (i.indkey::int2[])[0:array_length(c.conkey,1)-1] = c.conkey)`);
    expect(r.rows).toEqual([]);
  });

  // ---- 4. upload quota ----
  it("an artist can have 5 tracks waiting; the 6th is refused with a quota message", async () => {
    await clear();
    for (let i = 0; i < 5; i++) expect((await newTrack(A_ARTIST, A)).rowCount).toBe(1);
    await expect(newTrack(A_ARTIST, A)).rejects.toThrow(/^quota: you already have 5 tracks waiting/);
    expect((await newTrack(B_ARTIST, B)).rowCount).toBe(1); // another artist is unaffected
  });
  it("approving a track frees a waiting slot; the 20-track cap counts live + waiting but not rejected", async () => {
    await clear();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await newTrack(A_ARTIST, A)).rows[0].id);
    await db.query("update tracks set status='approved' where artist_id=$1", [A_ARTIST]);
    for (let i = 0; i < 5; i++) await newTrack(A_ARTIST, A); // 10 live+waiting
    await db.query("update tracks set status='approved' where artist_id=$1", [A_ARTIST]);
    for (let i = 0; i < 5; i++) await newTrack(A_ARTIST, A); // 15
    await db.query("update tracks set status='approved' where artist_id=$1", [A_ARTIST]);
    for (let i = 0; i < 5; i++) await newTrack(A_ARTIST, A); // 20
    await db.query("update tracks set status='approved' where artist_id=$1", [A_ARTIST]);
    await expect(newTrack(A_ARTIST, A)).rejects.toThrow(/^quota: you have reached the limit of 20 tracks/);
    await db.query("update tracks set status='rejected' where id=$1", [ids[0]]);
    expect((await newTrack(A_ARTIST, A)).rowCount).toBe(1);
  });
  it("admins are not limited by the track quota", async () => {
    await clear();
    for (let i = 0; i < 7; i++) expect((await newTrack(A_ARTIST, ADMIN)).rowCount).toBe(1);
  });
  it("site-wide waiting cap stops sign-up floods", async () => {
    await clear();
    await setLimit("quota_pending_global", "2");
    await newTrack(A_ARTIST, A);
    await newTrack(B_ARTIST, B);
    await expect(newTrack(A_ARTIST, A)).rejects.toThrow(/review queue is full/);
    await setLimit("quota_pending_global", null);
  });
  it("limits can be changed in app_settings without a migration", async () => {
    await clear();
    await setLimit("quota_pending_per_artist", "1");
    await newTrack(A_ARTIST, A);
    await expect(newTrack(A_ARTIST, A)).rejects.toThrow(/already have 1 tracks/);
    await setLimit("quota_pending_per_artist", "not-a-number"); // junk values fall back to the default (5)
    expect((await newTrack(A_ARTIST, A)).rowCount).toBe(1);
    await setLimit("quota_pending_per_artist", null);
  });
  it("storage quota: 100 MB of MP3 per artist across live + waiting tracks", async () => {
    await clear();
    const mb = (x: number) => x * 1048576;
    const up = (uid: string, track: string, bytes: number) =>
      asKeep(uid, () => db.query("insert into uploads (track_id, uploader_id, original_filename, size_bytes, mime) values ($1,$2,'x.mp3',$3,'audio/mpeg')", [track, uid, bytes]));
    const t1 = (await newTrack(A_ARTIST, A)).rows[0].id, t2 = (await newTrack(A_ARTIST, A)).rows[0].id, t3 = (await newTrack(A_ARTIST, A)).rows[0].id;
    expect((await up(A, t1, mb(50))).rowCount).toBe(1);
    expect((await up(A, t2, mb(50))).rowCount).toBe(1); // exactly 100 MB
    await expect(up(A, t3, mb(1))).rejects.toThrow(/^quota: this upload would take you over your 100 MB/);
    await db.query("update tracks set status='rejected' where id=$1", [t1]); // rejected audio stops counting
    expect((await up(A, t3, mb(20))).rowCount).toBe(1);
  });

  // ---- 5. takedown rate limit ----
  const takedown = (email: string, uid: string | null = null) =>
    asKeep(uid, () => db.query(`insert into takedown_requests (track_ref, claimant_name, claimant_email, relationship, details, good_faith)
      values ('Some Track', 'Claimant', $1, 'owner', 'This is my song, please remove it.', true)`, [email]));
  it("takedown: 3 per email per hour (case-insensitive), then rate_limited; other emails still work", async () => {
    await db.query("delete from takedown_requests");
    await takedown("Owner@Example.com"); await takedown("owner@example.com"); await takedown("OWNER@example.com", A);
    await expect(takedown("owner@example.com")).rejects.toThrow(/^rate_limited:/);
    expect((await takedown("someone.else@example.com")).rowCount).toBe(1);
  });
  it("takedown: older requests stop counting after an hour", async () => {
    await db.query("update takedown_requests set created_at = now() - interval '2 hours'");
    expect((await takedown("owner@example.com")).rowCount).toBe(1);
  });
  it("takedown: site-wide hourly cap, and the admin can still resolve requests", async () => {
    await db.query("delete from takedown_requests");
    await setLimit("takedown_global_hour", "2");
    await takedown("a@example.com"); await takedown("b@example.com");
    await expect(takedown("c@example.com")).rejects.toThrow(/very busy/);
    await setLimit("takedown_global_hour", null);
    const open = await db.query("select id from takedown_requests limit 1");
    const r = await as(db, ADMIN, () => db.query("select public.resolve_takedown($1, 'dismiss')", [open.rows[0].id]));
    expect(r.rowCount).toBe(1);
  });
});
