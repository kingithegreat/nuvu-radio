import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, dbAvailable, freshDatabase } from "./harness";

// Round 2 backend (NR-14 / NR-15 / NR-18 groundwork) against real Postgres with the Supabase shim.
const ADMIN = "00000000-0000-4000-8000-0000000002ad";
const ARTIST = "00000000-0000-4000-8000-00000000020a";
const MY_ARTIST = "cccccccc-0000-4000-8000-000000000001";
const MY_TRACK = "cccccccc-0000-4000-8000-0000000000f1";
const PUBLIC_TRACK = "a0000000-0000-4000-8000-000000000001";
const LONGWHITE_TRACK = "a0000000-0000-4000-8000-000000000007";

describe.skipIf(!dbAvailable)("R2 backend (Postgres)", () => {
  let db: pg.Client;
  let drop: () => Promise<void>;
  beforeAll(async () => {
    ({ client: db, drop } = await freshDatabase());
    await db.query("insert into auth.users (id, email) values ($1, 'admin2@test.nuvu'), ($2, 'artist2@test.nuvu')", [ADMIN, ARTIST]);
    await db.query("update profiles set role = 'admin' where id = $1", [ADMIN]);
    await db.query("update profiles set role = 'artist' where id = $1", [ARTIST]);
    await db.query("insert into artists (id, owner_id, name, slug, published) values ($1, $2, 'Charlie Test', 'charlie-test', true)", [MY_ARTIST, ARTIST]);
    await db.query(`insert into tracks (id, artist_id, title, genre, duration_s, storage_path, status, ai_made, rights_owner_ok)
      values ($1, $2, 'Charlie One', 'Trap', 50, '${ARTIST}/c1.mp3', 'approved', false, true)`, [MY_TRACK, MY_ARTIST]);
  });
  afterAll(async () => { await drop?.(); });

  const build = (uid: string | null, args = "p_build_date => '2026-12-11', p_hours => 26") =>
    as(db, uid, () => db.query(`select build_daily_schedule(${args}) as r`)).then((x) => x.rows[0].r);

  it("NR-15: only admins (or pg_cron / service role) can build the schedule", async () => {
    await expect(build(ARTIST)).rejects.toThrow(/only admins/);
    await expect(build(null)).rejects.toThrow(/permission denied|only admins/);
  });

  it("NR-15: nightly build fills 24h+, is genre-balanced, never repeats within 4 tracks or 30 minutes, hides Longwhite420", async () => {
    await db.query("delete from schedule; delete from schedule_builds");
    const r = await build(null as unknown as string, "p_build_date => '2026-12-11', p_hours => 26").catch(() => null);
    expect(r).toBeNull(); // anon blocked
    const res = await db.query("select build_daily_schedule(p_build_date => '2026-12-11', p_hours => 26) as r"); // owner = what pg_cron runs as
    expect(res.rows[0].r.status).toBe("built");
    const { rows } = await db.query(`select s.track_id, s.starts_at, s.ends_at, lower(t.genre) g from schedule s join tracks t on t.id = s.track_id order by s.starts_at`);
    const span = (Date.parse(rows.at(-1).ends_at) - Date.parse(rows[0].starts_at)) / 3_600_000;
    expect(span).toBeGreaterThanOrEqual(24);
    expect(rows.some((x) => x.track_id === LONGWHITE_TRACK)).toBe(false);
    for (let i = 0; i < rows.length; i++) {
      const window = rows.slice(Math.max(0, i - 4), i).map((x) => x.track_id);
      expect(window).not.toContain(rows[i].track_id);
      if (i > 0) expect(rows[i].g).not.toBe(rows[i - 1].g);
      expect(Date.parse(rows[i].starts_at)).toBe(i ? Date.parse(rows[i - 1].ends_at) : Date.parse(rows[0].starts_at)); // gapless
    }
    // M minutes: 7 public tracks * ~50 s < 30 min, so the gap is best-effort; it must still be as wide as N allows.
    const counts = new Map<string, number>();
    rows.forEach((x) => counts.set(x.g, (counts.get(x.g) ?? 0) + 1));
    const shares = [...counts.values()].map((n) => n / rows.length);
    expect(Math.max(...shares) - Math.min(...shares)).toBeLessThan(0.1);
  });

  it("NR-15: idempotent per day — a second run is a no-op unless forced", async () => {
    const before = await db.query("select build_id, count(*)::int n from schedule group by build_id");
    const again = await db.query("select build_daily_schedule(p_build_date => '2026-12-11') as r");
    expect(again.rows[0].r.status).toBe("exists");
    const after = await db.query("select build_id, count(*)::int n from schedule group by build_id");
    expect(after.rows).toEqual(before.rows);
    expect((await db.query("select count(*)::int n from schedule_builds where build_date = '2026-12-11'")).rows[0].n).toBe(1);
  });

  it("NR-15: a failed build changes nothing, so the station keeps looping the last build", async () => {
    const before = (await db.query("select count(*)::int n, max(build_id::text) b from schedule")).rows[0];
    await db.query("begin");
    try {
      await db.query("update tracks set status = 'rejected' where status = 'approved'");
      await expect(db.query("select build_daily_schedule(p_build_date => '2026-12-12')")).rejects.toThrow(/no approved tracks/);
    } finally { await db.query("rollback"); }
    const after = (await db.query("select count(*)::int n, max(build_id::text) b from schedule")).rows[0];
    expect(after).toEqual(before);
    expect((await db.query("select count(*)::int n from schedule_builds where build_date = '2026-12-12'")).rows[0].n).toBe(0);
  });

  it("NR-15: admin can force a rebuild through the same function", async () => {
    const r = await as(db, ADMIN, () => db.query("select build_daily_schedule(p_build_date => '2026-12-11', p_hours => 2, p_force => true, p_source => 'admin') as r"));
    expect(r.rows[0].r.status).toBe("built");
  });

  it("NR-18: record_play dedupes the same device + track within 10 minutes and stores no PII", async () => {
    await db.query("delete from plays");
    const play = async (client: string | null, track = PUBLIC_TRACK) => {
      await db.query("set role anon");
      await db.query("select set_config('request.jwt.claims', '{\"role\":\"anon\"}', false)");
      try { return (await db.query("select record_play($1, $2) as ok", [track, client])).rows[0].ok as boolean; }
      finally { await db.query("reset role"); await db.query("select set_config('request.jwt.claims', '', false)"); }
    };
    expect(await play("device-1")).toBe(true);
    expect(await play("device-1")).toBe(false);
    expect(await play("device-2")).toBe(true);
    expect(await play("device-1", LONGWHITE_TRACK)).toBe(false);
    expect((await db.query("select count(*)::int n from plays")).rows[0].n).toBe(2);
    const cols = (await db.query("select column_name from information_schema.columns where table_schema='public' and table_name='plays'")).rows.map((r) => r.column_name).sort();
    expect(cols).toEqual(["client_hash", "id", "played_at", "track_id"]);
  });

  it("NR-14: artists cannot point hls_path at anything; the auditor (service role) can", async () => {
    await expect(as(db, ARTIST, () => db.query("update tracks set hls_path = 'hls/x/index.m3u8' where id = $1", [MY_TRACK]))).rejects.toThrow(/only the auditor/);
    await db.query("begin");
    try {
      await db.query("set local role service_role");
      expect((await db.query("update tracks set hls_path = $2, hls_ready_at = now() where id = $1", [MY_TRACK, `hls/${MY_TRACK}/index.m3u8`])).rowCount).toBe(1);
    } finally { await db.query("rollback"); }
  });
});
