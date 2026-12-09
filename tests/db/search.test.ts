import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, dbAvailable, freshDatabase } from "./harness";

describe.skipIf(!dbAvailable)("search_catalog (FTS + pg_trgm)", () => {
  let db: pg.Client;
  let drop: () => Promise<void>;
  beforeAll(async () => { ({ client: db, drop } = await freshDatabase()); });
  afterAll(async () => { await drop?.(); });

  it("A5: 'stretlight' (typo) returns Streetlight Records and its tracks", async () => {
    const { rows } = await as(db, null, () => db.query("select kind, title, artist_slug, score from search_catalog('stretlight')"));
    console.log("A5 search_catalog('stretlight') ->", JSON.stringify(rows.slice(0, 4)));
    expect(rows[0]).toMatchObject({ kind: "artist", title: "Streetlight Records" });
    expect(rows.filter((r) => r.kind === "track" && r.artist_slug === "streetlight-records").length).toBeGreaterThanOrEqual(6);
  });

  it("finds by genre and title, typo tolerant", async () => {
    const g = await as(db, null, () => db.query("select title from search_catalog('ambiant')"));
    expect(g.rows.map((r) => r.title)).toContain("Tide Line (Test Audio)");
    const t = await as(db, null, () => db.query("select title from search_catalog('nigth bus')"));
    expect(t.rows[0]?.title).toBe("Night Bus Hum (Test Audio)");
  });

  it("never returns the unpublished Longwhite420 placeholder to the public", async () => {
    const { rows } = await as(db, null, () => db.query("select title from search_catalog('longwhite')"));
    expect(rows).toHaveLength(0);
  });
});
