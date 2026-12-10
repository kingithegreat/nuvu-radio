import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, dbAvailable, freshDatabase } from "./harness";

const ADMIN = "00000000-0000-4000-8000-0000000000ad";
const ARTIST_A = "00000000-0000-4000-8000-00000000000a";
const ARTIST_B = "00000000-0000-4000-8000-00000000000b";
const LISTENER = "00000000-0000-4000-8000-00000000000c";
const A_ARTIST = "aaaaaaaa-0000-4000-8000-000000000001";
const B_ARTIST = "bbbbbbbb-0000-4000-8000-000000000001";
const A_TRACK = "aaaaaaaa-0000-4000-8000-0000000000f1";
const B_TRACK = "bbbbbbbb-0000-4000-8000-0000000000f1";
const B_PENDING = "bbbbbbbb-0000-4000-8000-0000000000f2";
const LONGWHITE = "22222222-2222-4222-8222-222222222222";
const LONGWHITE_TRACK = "a0000000-0000-4000-8000-000000000007";

describe.skipIf(!dbAvailable)("RLS (Postgres)", () => {
  let db: pg.Client;
  let drop: () => Promise<void>;

  beforeAll(async () => {
    ({ client: db, drop } = await freshDatabase());
    for (const [id, email] of [[ADMIN, "admin@test.nuvu"], [ARTIST_A, "a@test.nuvu"], [ARTIST_B, "b@test.nuvu"], [LISTENER, "l@test.nuvu"]]) {
      await db.query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
    }
    await db.query("update profiles set role = 'admin' where id = $1", [ADMIN]);
    await db.query("update profiles set role = 'artist' where id = any($1)", [[ARTIST_A, ARTIST_B]]);
    await db.query(`insert into artists (id, owner_id, name, slug, published) values
      ($1, $2, 'Alpha Test Artist', 'alpha-test', true), ($3, $4, 'Bravo Test Artist', 'bravo-test', true)`, [A_ARTIST, ARTIST_A, B_ARTIST, ARTIST_B]);
    await db.query(`insert into tracks (id, artist_id, title, genre, duration_s, storage_path, status, ai_made, rights_owner_ok) values
      ($1, $2, 'Alpha One', 'Lo-fi', 60, 'a/1.mp3', 'approved', false, true),
      ($3, $4, 'Bravo One', 'Drill', 60, 'b/1.mp3', 'approved', false, true),
      ($5, $4, 'Bravo Pending', 'Drill', 60, 'b/2.mp3', 'pending', false, true)`, [A_TRACK, A_ARTIST, B_TRACK, B_ARTIST, B_PENDING]);
  });
  afterAll(async () => { await drop?.(); });

  it("A4: artist A cannot update artist B's track", async () => {
    const res = await as(db, ARTIST_A, () => db.query("update tracks set title = 'hijacked' where id = $1", [B_TRACK]));
    expect(res.rowCount).toBe(0);
    const { rows } = await db.query("select title from tracks where id = $1", [B_TRACK]);
    expect(rows[0].title).toBe("Bravo One");
  });

  it("A4: artist A cannot delete artist B's track", async () => {
    const res = await as(db, ARTIST_A, () => db.query("delete from tracks where id = $1", [B_TRACK]));
    expect(res.rowCount).toBe(0);
    const { rowCount } = await db.query("select 1 from tracks where id = $1", [B_TRACK]);
    expect(rowCount).toBe(1);
  });

  it("A4: artist A cannot edit or delete artist B's artist profile", async () => {
    expect((await as(db, ARTIST_A, () => db.query("update artists set name = 'x' where id = $1", [B_ARTIST]))).rowCount).toBe(0);
    expect((await as(db, ARTIST_A, () => db.query("delete from artists where id = $1", [B_ARTIST]))).rowCount).toBe(0);
  });

  it("A4: artist A cannot move their own track onto artist B", async () => {
    await expect(as(db, ARTIST_A, () => db.query("update tracks set artist_id = $1 where id = $2", [B_ARTIST, A_TRACK]))).rejects.toThrow(/row-level security/);
  });

  it("artist can edit their own track", async () => {
    const res = await as(db, ARTIST_A, () => db.query("update tracks set title = 'Alpha One (edit)' where id = $1", [A_TRACK]));
    expect(res.rowCount).toBe(1);
  });

  it("artist cannot approve their own track (only admins change status)", async () => {
    await expect(as(db, ARTIST_B, () => db.query("update tracks set status = 'approved' where id = $1", [B_PENDING]))).rejects.toThrow(/only admins/);
  });

  it("A2: artist upload lands pending even if it claims approved, and the public cannot see it", async () => {
    await as(db, ARTIST_A, async () => {
      const ins = await db.query(`insert into tracks (artist_id, title, genre, duration_s, storage_path, status, ai_made, rights_owner_ok)
        values ($1, 'Sneaky', 'Lo-fi', 30, 'a/2.mp3', 'approved', false, true) returning status`, [A_ARTIST]);
      expect(ins.rows[0].status).toBe("pending");
    });
    const pub = await as(db, null, () => db.query("select id from tracks where id = $1", [B_PENDING]));
    expect(pub.rowCount).toBe(0);
    const owner = await as(db, ARTIST_B, () => db.query("select id from tracks where id = $1", [B_PENDING]));
    expect(owner.rowCount).toBe(1);
  });

  it("A9 (DB layer): a track cannot be stored without the 'I own 100%' rights confirmation", async () => {
    await expect(as(db, ARTIST_A, () => db.query(`insert into tracks (artist_id, title, storage_path, ai_made, rights_owner_ok)
      values ($1, 'No rights', 'a/3.mp3', false, false)`, [A_ARTIST]))).rejects.toThrow(/tracks_rights_owner_required/);
  });

  it("artist cannot upload under someone else's artist", async () => {
    await expect(as(db, ARTIST_A, () => db.query(`insert into tracks (artist_id, title, storage_path, ai_made, rights_owner_ok)
      values ($1, 'Impostor', 'b/9.mp3', false, true)`, [B_ARTIST]))).rejects.toThrow(/row-level security/);
  });

  it("users cannot make themselves admin", async () => {
    await expect(as(db, LISTENER, () => db.query("update profiles set role = 'admin' where id = $1", [LISTENER]))).rejects.toThrow(/only admins/);
    const ok = await as(db, LISTENER, () => db.query("update profiles set role = 'artist' where id = $1", [LISTENER]));
    expect(ok.rowCount).toBe(1);
  });

  it("only admins write the schedule; only approved tracks can be scheduled", async () => {
    const q = "insert into schedule (track_id, starts_at, ends_at, build_id) values ($1, now(), now() + interval '1 minute', gen_random_uuid())";
    await expect(as(db, ARTIST_A, () => db.query(q, [A_TRACK]))).rejects.toThrow(/row-level security/);
    expect((await as(db, ADMIN, () => db.query(q, [A_TRACK]))).rowCount).toBe(1);
    await expect(as(db, ADMIN, () => db.query(q, [B_PENDING]))).rejects.toThrow(/only approved/);
  });

  it("A3 (DB layer): admin approves -> schedulable; takedown clears upcoming schedule slots and hides it", async () => {
    await as(db, ADMIN, async () => {
      await db.query("update tracks set status = 'approved' where id = $1", [B_PENDING]);
      await db.query("insert into schedule (track_id, starts_at, ends_at, build_id) values ($1, now() + interval '1 minute', now() + interval '2 minutes', gen_random_uuid())", [B_PENDING]);
      expect((await db.query("select 1 from schedule where track_id = $1", [B_PENDING])).rowCount).toBe(1);
      await db.query("update tracks set takedown_at = now(), status = 'rejected', rejection_reason = 'takedown: test' where id = $1", [B_PENDING]);
      expect((await db.query("select 1 from schedule where track_id = $1", [B_PENDING])).rowCount).toBe(0);
    });
  });

  it("public sees only approved tracks of published artists; Longwhite420 placeholder stays hidden (admin-only)", async () => {
    const pubArtists = await as(db, null, () => db.query("select slug from artists order by slug"));
    expect(pubArtists.rows.map((r) => r.slug)).not.toContain("longwhite420");
    expect(pubArtists.rows.map((r) => r.slug)).toContain("streetlight-records");
    const pubTrack = await as(db, null, () => db.query("select 1 from tracks where id = $1", [LONGWHITE_TRACK]));
    expect(pubTrack.rowCount).toBe(0);
    const adminView = await as(db, ADMIN, () => db.query("select published from artists where id = $1", [LONGWHITE]));
    expect(adminView.rows[0].published).toBe(false);
  });

  it("verdicts are hidden from the public and from other artists", async () => {
    await db.query("insert into verdicts (track_id, source, verdict, reasons) values ($1, 'auditor', 'approve', '{ok}')", [B_PENDING]);
    expect((await as(db, ARTIST_A, () => db.query("select 1 from verdicts where track_id = $1", [B_PENDING]))).rowCount).toBe(0);
    expect((await as(db, ARTIST_B, () => db.query("select 1 from verdicts where track_id = $1", [B_PENDING]))).rowCount).toBe(1);
  });

  it("anonymous play logging works for public tracks only (via record_play; direct inserts revoked in R2)", async () => {
    expect((await as(db, null, () => db.query("select record_play($1, 'abc') as ok", [A_TRACK]))).rows[0].ok).toBe(true);
    expect((await as(db, null, () => db.query("select record_play($1, 'abc') as ok", [LONGWHITE_TRACK]))).rows[0].ok).toBe(false);
    await expect(as(db, null, () => db.query("insert into plays (track_id) values ($1)", [A_TRACK]))).rejects.toThrow(/permission denied/);
  });
});
