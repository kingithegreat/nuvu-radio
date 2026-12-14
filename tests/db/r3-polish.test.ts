import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, dbAvailable, freshDatabase } from "./harness";

const ADMIN = "00000000-0000-4000-8000-0000000004ad";
const A = "00000000-0000-4000-8000-00000000040a";
const B = "00000000-0000-4000-8000-00000000040b";
const A_ARTIST = "dddddddd-0000-4000-8000-000000000041";
const A_CLEAN = "dddddddd-0000-4000-8000-0000000004c1";
const A_EXPLICIT = "dddddddd-0000-4000-8000-0000000004e1";

describe.skipIf(!dbAvailable)("R3 polish migration (explicit slots, consent, account deletion)", () => {
  let db: pg.Client;
  let drop: () => Promise<void>;
  beforeAll(async () => {
    ({ client: db, drop } = await freshDatabase());
    await db.query("insert into auth.users (id, email) values ($1,'adm4@t.nuvu'),($2,'a4@t.nuvu'),($3,'b4@t.nuvu')", [ADMIN, A, B]);
    await db.query("update profiles set role='admin' where id=$1", [ADMIN]);
    await db.query("update profiles set role='artist' where id = any($1)", [[A, B]]);
    await db.query("insert into artists (id, owner_id, name, slug, published) values ($1,$2,'Foxtrot','foxtrot',true)", [A_ARTIST, A]);
    await db.query(`insert into tracks (id, artist_id, title, genre, duration_s, storage_path, status, ai_made, rights_owner_ok, explicit, age_confirmed, terms_accepted_at, terms_version)
      values ($1,$3,'Clean One','Lo-fi',60,'x/c.mp3','approved',false,true,false,true,now(),'2026-12-14'),($2,$3,'Rude One','Trap',60,'x/e.mp3','approved',false,true,true,true,now(),'2026-12-14')`, [A_CLEAN, A_EXPLICIT, A_ARTIST]);
  });
  afterAll(async () => { await drop?.(); });

  it("is additive and idempotent: running it again changes nothing", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../supabase/migrations/20261214100000_polish_r3_explicit_accounts.sql"), "utf8");
    await db.query(sql);
    expect((await db.query("select count(*)::int n from tracks where explicit")).rows[0].n).toBe(1);
    // Round 2 rows (seed) default to clean with no consent record: the live code keeps working before and after.
    expect((await db.query("select explicit, age_confirmed from tracks where id='a0000000-0000-4000-8000-000000000001'")).rows[0]).toEqual({ explicit: false, age_confirmed: null });
  });
  it("explicit_slot_ok mirrors lib/explicit (NZ time, wraps midnight, whole slot inside)", async () => {
    await db.query("delete from explicit_windows");
    await db.query("insert into explicit_windows (label, start_minute, end_minute) values ('After Dark', 1260, 300)");
    const q = async (s: string, e: string) => (await db.query("select public.explicit_slot_ok($1::timestamptz, $2::timestamptz) ok", [s, e])).rows[0].ok;
    expect(await q("2026-12-14T08:00:00Z", "2026-12-14T08:03:00Z")).toBe(true);   // 21:00 NZDT
    expect(await q("2026-12-14T07:59:00Z", "2026-12-14T08:02:00Z")).toBe(false);  // starts 20:59
    expect(await q("2026-12-14T14:00:00Z", "2026-12-14T14:05:00Z")).toBe(true);   // 03:00
    expect(await q("2026-12-14T15:58:00Z", "2026-12-14T16:01:00Z")).toBe(false);  // past 05:00
  });
  it("the schedule refuses an explicit track in a clean slot (trigger), but allows it in an explicit-friendly one", async () => {
    await expect(db.query("insert into schedule (track_id, starts_at, ends_at, build_id) values ($1,'2026-12-14T02:00:00Z','2026-12-14T02:01:00Z',gen_random_uuid())", [A_EXPLICIT]))
      .rejects.toThrow(/explicit-friendly/);
    await db.query("begin");
    await db.query("insert into schedule (track_id, starts_at, ends_at, build_id) values ($1,'2026-12-14T09:00:00Z','2026-12-14T09:01:00Z',gen_random_uuid())", [A_EXPLICIT]);
    await db.query("rollback");
  });
  it("build_daily_schedule never places explicit tracks outside the windows", async () => {
    await db.query("delete from schedule; delete from schedule_builds;");
    await db.query("select public.build_daily_schedule(null, 26, 2, 0, true, 'test')");
    const rows = (await db.query("select s.starts_at, s.ends_at, t.explicit, public.explicit_slot_ok(s.starts_at, s.ends_at) ok from schedule s join tracks t on t.id = s.track_id")).rows;
    expect(rows.length).toBeGreaterThan(100);
    expect(rows.some((r) => r.explicit)).toBe(true);
    expect(rows.filter((r) => r.explicit && !r.ok)).toEqual([]);
  });
  it("removing the window drops future explicit airings; with no window none are built", async () => {
    await db.query("delete from explicit_windows");
    expect((await db.query("select count(*)::int n from schedule s join tracks t on t.id=s.track_id where t.explicit and s.ends_at > now()")).rows[0].n).toBe(0);
    await db.query("select public.build_daily_schedule(null, 12, 2, 0, true, 'test')");
    expect((await db.query("select count(*)::int n from schedule s join tracks t on t.id=s.track_id where t.explicit")).rows[0].n).toBe(0);
  });
  it("artists can't relabel a track after upload; admins can", async () => {
    await expect(as(db, A, () => db.query("update tracks set explicit=false where id=$1", [A_EXPLICIT]))).rejects.toThrow(/only admins/);
    const r = await as(db, ADMIN, () => db.query("update tracks set explicit=false where id=$1 returning explicit", [A_EXPLICIT]));
    expect(r.rows[0].explicit).toBe(false);
  });
  it("explicit-friendly slots: everyone can read them, only admins change them", async () => {
    await db.query("insert into explicit_windows (label, start_minute, end_minute) values ('Late', 1320, 240)");
    expect((await as(db, null, () => db.query("select count(*)::int n from explicit_windows"))).rows[0].n).toBe(1);
    await expect(as(db, A, () => db.query("insert into explicit_windows (label, start_minute, end_minute) values ('Mine', 0, 0)"))).rejects.toThrow(/row-level security/);
    expect((await as(db, A, () => db.query("delete from explicit_windows"))).rowCount).toBe(0);
    const ok = await as(db, ADMIN, () => db.query("insert into explicit_windows (label, start_minute, end_minute) values ('Admin slot', 0, 60) returning id"));
    expect(ok.rowCount).toBe(1);
  });
  it("delete_my_account removes only the caller's account, profile and tracks", async () => {
    await expect(as(db, null, () => db.query("select public.delete_my_account()"))).rejects.toThrow(/permission denied|sign in first/);
    await db.query("begin");
    await db.query("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: A, role: "authenticated" })]);
    const r = await db.query("select public.delete_my_account() res");
    await db.query("commit");
    expect(r.rows[0].res).toEqual({ deleted: true, tracks: 2 });
    expect((await db.query("select count(*)::int n from tracks where artist_id=$1", [A_ARTIST])).rows[0].n).toBe(0);
    expect((await db.query("select count(*)::int n from artists where id=$1", [A_ARTIST])).rows[0].n).toBe(0);
    expect((await db.query("select count(*)::int n from auth.users where id=$1", [A])).rows[0].n).toBe(0);
    expect((await db.query("select count(*)::int n from profiles where id=$1", [B])).rows[0].n).toBe(1);
    expect((await db.query("select count(*)::int n from tracks where id='a0000000-0000-4000-8000-000000000001'")).rows[0].n).toBe(1);
  });
});
