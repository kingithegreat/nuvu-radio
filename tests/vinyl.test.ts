import { describe, expect, it } from "vitest";
import { cleanVinyl, DEFAULT_VINYL, LABEL_COLOURS, labelImageUrl, labelInk, resolveVinyl, validateVinyl, VINYL_COLOURS } from "@/lib/vinyl";

describe("vinyl styles", () => {
  it("accepts allowlisted options and null", () => {
    expect(validateVinyl(null)).toEqual({ ok: true, value: null });
    expect(validateVinyl({ finish: "splatter", colour: "pink", label: "cream", image: "artist", text: "script" }))
      .toEqual({ ok: true, value: { finish: "splatter", colour: "pink", label: "cream", image: "artist", text: "script" } });
  });
  it("rejects arbitrary CSS, unknown keys and unknown values", () => {
    for (const bad of [
      { colour: "red; background:url(x)" }, { colour: "#ff0000" }, { finish: "glow" }, { label: "url(https://x)" },
      { style: "position:fixed" }, { text: "<b>" }, "black", ["black"], 3,
    ]) expect(validateVinyl(bad).ok).toBe(false);
  });
  it("drops junk when reading stored values", () => {
    expect(cleanVinyl({ finish: "coloured", colour: "expression(1)", extra: "x" })).toEqual({ finish: "coloured" });
    expect(cleanVinyl("nope")).toBeNull();
    expect(cleanVinyl({ colour: "constructor" })).toBeNull();
  });
  it("track override beats artist default, field by field, else genre defaults", () => {
    expect(resolveVinyl(null, null)).toEqual(DEFAULT_VINYL);
    expect(resolveVinyl({ finish: "coloured", colour: "red", label: "cream" }, null)).toMatchObject({ finish: "coloured", colour: "red", label: "cream", text: "genre" });
    expect(resolveVinyl({ finish: "coloured", colour: "red" }, { colour: "blue" })).toMatchObject({ finish: "coloured", colour: "blue" });
  });
  it("label image falls back sensibly", () => {
    const s = { ...DEFAULT_VINYL };
    expect(labelImageUrl(s, "/t.png", "/a.png")).toBe("/t.png");
    expect(labelImageUrl(s, null, "/a.png")).toBe("/a.png");
    expect(labelImageUrl({ ...s, image: "artist" }, "/t.png", "/a.png")).toBe("/a.png");
    expect(labelImageUrl({ ...s, image: "none" }, "/t.png", "/a.png")).toBeNull();
  });
  it("every palette colour is a plain hex, and label ink is readable", () => {
    for (const hex of [...Object.values(VINYL_COLOURS), ...Object.values(LABEL_COLOURS).filter(Boolean)]) expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    expect(labelInk(LABEL_COLOURS.cream)).toBe("#14141c");
    expect(labelInk(LABEL_COLOURS.black)).toBe("#ffffff");
  });
});

describe("vinyl in the demo repo", () => {
  it("saves the artist default, applies a track override, and clears it", async () => {
    const { MockRepo } = await import("@/lib/data/mock");
    const { DEMO_USERS } = await import("@/lib/data/seed");
    const artistUser = DEMO_USERS.find((u) => u.role === "artist")!;
    const repo = new MockRepo();
    const viewer = { id: artistUser.id, role: "artist" as const, displayName: artistUser.label };
    const me = await repo.getMyArtist(viewer);
    expect(me).toBeTruthy();
    const tracks = (await repo.listMyTracks(viewer)).filter((t) => t.status === "approved");
    const id = tracks[0]!.id;
    expect((await repo.vinylStyles([id])).size).toBe(0);
    await repo.saveMyVinyl(viewer, { finish: "translucent", colour: "teal" });
    expect((await repo.myVinyl(viewer))?.artist).toEqual({ finish: "translucent", colour: "teal" });
    expect((await repo.vinylStyles([id])).get(id)).toMatchObject({ finish: "translucent", colour: "teal" });
    await repo.setTrackVinyl(viewer, id, { finish: "splatter" });
    expect((await repo.vinylStyles([id])).get(id)).toMatchObject({ finish: "splatter", colour: "teal" });
    await repo.setTrackVinyl(viewer, id, null);
    await repo.saveMyVinyl(viewer, null);
    expect((await repo.vinylStyles([id])).size).toBe(0);
    const listener = DEMO_USERS.find((u) => u.role === "listener")!;
    await expect(repo.setTrackVinyl({ id: listener.id, role: "listener", displayName: "L" }, id, { finish: "black" })).rejects.toThrow();
  });
});
