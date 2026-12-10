import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, dbAvailable, freshDatabase } from "./harness";

const ADMIN = "00000000-0000-4000-8000-0000000003ad";
const A = "00000000-0000-4000-8000-00000000030a";
const B = "00000000-0000-4000-8000-00000000030b";
const A_ARTIST = "dddddddd-0000-4000-8000-000000000001";
const B_ARTIST = "eeeeeeee-0000-4000-8000-000000000001";
const A_TRACK = "dddddddd-0000-4000-8000-0000000000f1";
const LONGWHITE = "22222222-2222-4222-8222-222222222222";

describe.skipIf(!dbAvailable)("R2 features (Postgres RLS)", () => {
  let db: pg.Client;
  let drop: () => Promise<void>;
  beforeAll(async () => {
    ({ client: db, drop } = await freshDatabase());
    await db.query("insert into auth.users (id, email) values ($1,'adm3@t.nuvu'),($2,'a3@t.nuvu'),($3,'b3@t.nuvu')", [ADMIN, A, B]);
    await db.query("update profiles set role='admin' where id=$1", [ADMIN]);
    await db.query("update profiles set role='artist' where id = any($1)", [[A, B]]);
    await db.query("insert into artists (id, owner_id, name, slug, published) values ($1,$2,'Delta','delta',true),($3,$4,'Echo','echo',true)", [A_ARTIST, A, B_ARTIST, B]);
    await db.query("insert into tracks (id, artist_id, title, genre, duration_s, storage_path, status, ai_made, rights_owner_ok) values ($1,$2,'Delta One','Lo-fi',60,'x/d1.mp3','approved',false,true)", [A_TRACK, A_ARTIST]);
  });
  afterAll(async () => { await drop?.(); });

  // ---- NR-17 ----
  it("NR-17: artist edits own bio/artwork/socials", async () => {
    const r = await as(db, A, () => db.query("update artists set bio='new', artwork_url='https://cdn.example.org/a.png', socials='{\"instagram\":\"https://instagram.com/delta\"}' where id=$1 returning bio", [A_ARTIST]));
    expect(r.rows[0].bio).toBe("new");
  });
  it("NR-17: artist A cannot edit artist B's profile (RLS)", async () => {
    expect((await as(db, A, () => db.query("update artists set bio='hijack' where id=$1", [B_ARTIST]))).rowCount).toBe(0);
    expect((await db.query("select bio from artists where id=$1", [B_ARTIST])).rows[0].bio).toBeNull();
  });
  it("NR-17: nobody but admins can edit the hidden Longwhite420 profile or publish it", async () => {
    expect((await as(db, A, () => db.query("update artists set published=true where id=$1", [LONGWHITE]))).rowCount).toBe(0);
    expect((await db.query("select published from artists where id=$1", [LONGWHITE])).rows[0].published).toBe(false);
  });
  it("NR-17: artists cannot self-publish, change slug or hand the profile to someone else", async () => {
    await expect(as(db, A, () => db.query("update artists set slug='stolen' where id=$1", [A_ARTIST]))).rejects.toThrow(/only admins/);
    await expect(as(db, A, () => db.query("update artists set published=false where id=$1", [A_ARTIST]))).rejects.toThrow(/only admins/);
    await expect(as(db, A, () => db.query("update artists set owner_id=$2 where id=$1", [A_ARTIST, B]))).rejects.toThrow(/only admins|row-level/);
  });
  it("NR-17: socials must be https links to known networks", async () => {
    await expect(as(db, A, () => db.query("update artists set socials='{\"instagram\":\"javascript:alert(1)\"}' where id=$1", [A_ARTIST]))).rejects.toThrow(/artists_socials_valid/);
    await expect(as(db, A, () => db.query("update artists set socials='{\"myspace\":\"https://myspace.com/x\"}' where id=$1", [A_ARTIST]))).rejects.toThrow(/artists_socials_valid/);
  });

  // ---- NR-18 ----
  it("NR-18: stats only for your own artist; plays per track over 7/30 days", async () => {
    await db.query("insert into plays (track_id, client_hash, played_at) values ($1,'d1',now()),($1,'d2',now()-interval '10 days'),($1,'d3',now()-interval '40 days')", [A_TRACK]);
    const mine = await as(db, A, () => db.query("select * from artist_track_stats($1)", [A_ARTIST]));
    expect(mine.rows[0]).toMatchObject({ title: "Delta One", plays_7d: "1", plays_30d: "2", plays_total: "3" });
    expect((await as(db, B, () => db.query("select * from artist_track_stats($1)", [A_ARTIST]))).rowCount).toBe(0);
    await expect(as(db, null, () => db.query("select * from artist_track_stats($1)", [A_ARTIST]))).rejects.toThrow(/permission denied/);
    expect((await as(db, A, () => db.query("select * from plays"))).rowCount).toBe(0); // raw plays never exposed to artists
  });

  // ---- NR-20 ----
  it("NR-20: anyone can file a takedown; it queues an outbox row to the placeholder address; only admins can read them", async () => {
    await db.query("begin");
    try {
      await db.query("set local role anon");
      await db.query("select set_config('request.jwt.claims', '{\"role\":\"anon\"}', true)");
      await db.query(`insert into takedown_requests (track_id, track_ref, claimant_name, claimant_email, relationship, details, good_faith)
        values ($1, 'Delta One', 'Claimant', 'c@example.org', 'owner', 'Not licensed for broadcast.', true)`, [A_TRACK]);
      await db.query("commit");
    } catch (e) { await db.query("rollback"); throw e; }
    const ob = await db.query("select to_address, status, kind from outbox");
    expect(ob.rows).toEqual([{ to_address: "takedown@nuvu-radio.invalid", status: "queued", kind: "takedown" }]);
    await expect(as(db, null, () => db.query("select * from takedown_requests"))).rejects.toThrow(/permission denied/);
    expect((await as(db, A, () => db.query("select * from takedown_requests"))).rowCount).toBe(0);
    expect((await as(db, A, () => db.query("select * from outbox"))).rowCount).toBe(0);
    expect((await as(db, ADMIN, () => db.query("select * from takedown_requests"))).rowCount).toBe(1);
  });
  it("NR-20: anon can't file a pre-resolved request", async () => {
    await expect(as(db, null, () => db.query(`insert into takedown_requests (track_ref, claimant_name, claimant_email, relationship, details, good_faith, status)
      values ('x y z','Claimant','c@example.org','owner','Not licensed for broadcast.',true,'removed')`))).rejects.toThrow(/row-level/);
  });
  it("NR-20: only admins resolve; one-click remove takes the track down and clears it from the schedule", async () => {
    const id = (await db.query("select id from takedown_requests limit 1")).rows[0].id;
    await db.query("insert into schedule (track_id, starts_at, ends_at, build_id) values ($1, now()+interval '1 hour', now()+interval '61 minutes', gen_random_uuid())", [A_TRACK]);
    await expect(as(db, A, () => db.query("select resolve_takedown($1,'remove')", [id]))).rejects.toThrow(/admin only/);
    await db.query("begin");
    await db.query("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: ADMIN, role: "authenticated" })]);
    await db.query("select resolve_takedown($1,'remove')", [id]);
    await db.query("commit");
    const t = (await db.query("select status, takedown_at is not null td from tracks where id=$1", [A_TRACK])).rows[0];
    expect(t).toEqual({ status: "rejected", td: true });
    expect((await db.query("select count(*)::int n from schedule where track_id=$1 and ends_at > now()", [A_TRACK])).rows[0].n).toBe(0);
    expect((await db.query("select status from takedown_requests where id=$1", [id])).rows[0].status).toBe("removed");
  });

  // ---- NR-19 ----
  it("NR-19: daily summary row + markdown; admin/cron only", async () => {
    await expect(as(db, A, () => db.query("select generate_daily_summary()"))).rejects.toThrow(/admin only/);
    const r = (await db.query("select generate_daily_summary() r")).rows[0].r; // what pg_cron runs
    expect(r.markdown).toMatch(/# Nuvu Radio daily summary/);
    expect(r.markdown).toMatch(/Takedown requests: 1 new, 0 open/);
    expect((await as(db, ADMIN, () => db.query("select summary_date from daily_summaries"))).rowCount).toBe(1);
    expect((await as(db, A, () => db.query("select * from daily_summaries"))).rowCount).toBe(0);
    const again = (await db.query("select generate_daily_summary() r")).rows[0].r; // idempotent per day (upsert)
    expect(again.summary_date).toBe(r.summary_date);
    expect((await db.query("select count(*)::int n from daily_summaries")).rows[0].n).toBe(1);
  });
});
