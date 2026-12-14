import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, dbAvailable, freshDatabase } from "./harness";

const A = "00000000-0000-4000-8000-00000000050a";
const B = "00000000-0000-4000-8000-00000000050b";
const A_ARTIST = "dddddddd-0000-4000-8000-000000000051";
const A_TRACK = "dddddddd-0000-4000-8000-0000000005c1";

describe.skipIf(!dbAvailable)("Vinyl styles migration (per-artist default, per-track override)", () => {
  let db: pg.Client;
  let drop: () => Promise<void>;
  beforeAll(async () => {
    ({ client: db, drop } = await freshDatabase());
    await db.query("insert into auth.users (id, email) values ($1,'a5@t.nuvu'),($2,'b5@t.nuvu')", [A, B]);
    await db.query("update profiles set role='artist' where id = any($1)", [[A, B]]);
    await db.query("insert into artists (id, owner_id, name, slug, published) values ($1,$2,'Golf','golf-v',true)", [A_ARTIST, A]);
    await db.query(`insert into tracks (id, artist_id, title, genre, duration_s, storage_path, status, ai_made, rights_owner_ok)
      values ($1,$2,'Golf One','Soul',60,'x/g.mp3','approved',false,true)`, [A_TRACK, A_ARTIST]);
  });
  afterAll(async () => { await drop?.(); });

  it("is additive and idempotent: existing rows stay NULL (= genre defaults)", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../supabase/migrations/20261214110000_vinyl_styles.sql"), "utf8");
    await db.query(sql);
    await db.query(sql);
    const cols = (await db.query("select table_name, is_nullable, data_type from information_schema.columns where column_name='vinyl' and table_schema='public' order by table_name")).rows;
    expect(cols).toEqual([
      { table_name: "artists", is_nullable: "YES", data_type: "jsonb" },
      { table_name: "tracks", is_nullable: "YES", data_type: "jsonb" },
    ]);
    expect((await db.query("select vinyl from artists where id=$1", [A_ARTIST])).rows[0].vinyl).toBeNull();
    expect((await db.query("select vinyl from tracks where id=$1", [A_TRACK])).rows[0].vinyl).toBeNull();
  });
  it("shape checks reject non-objects and oversized values", async () => {
    await expect(db.query("update artists set vinyl='[]'::jsonb where id=$1", [A_ARTIST])).rejects.toThrow(/artists_vinyl_shape/);
    await expect(db.query(`update tracks set vinyl=$2::jsonb where id=$1`, [A_TRACK, JSON.stringify({ x: "a".repeat(400) })])).rejects.toThrow(/tracks_vinyl_shape/);
    await db.query("update artists set vinyl='{\"finish\":\"splatter\"}'::jsonb where id=$1", [A_ARTIST]);
    expect((await db.query("select vinyl from artists where id=$1", [A_ARTIST])).rows[0].vinyl).toEqual({ finish: "splatter" });
  });
  it("owners can set their own style; another artist cannot touch it", async () => {
    const own = await as(db, A, async () => {
      const r1 = await db.query("update artists set vinyl='{\"label\":\"cream\"}'::jsonb where id=$1", [A_ARTIST]);
      const r2 = await db.query("update tracks set vinyl='{\"finish\":\"translucent\"}'::jsonb where id=$1", [A_TRACK]);
      return [r1.rowCount, r2.rowCount];
    });
    const other = await as(db, B, async () => {
      const r1 = await db.query("update artists set vinyl='{\"label\":\"black\"}'::jsonb where id=$1", [A_ARTIST]);
      const r2 = await db.query("update tracks set vinyl='{\"finish\":\"coloured\"}'::jsonb where id=$1", [A_TRACK]);
      return [r1.rowCount, r2.rowCount];
    });
    expect(other).toEqual([0, 0]);
    expect(own).toEqual([1, 1]);
  });
});
