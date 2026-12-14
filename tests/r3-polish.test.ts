import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { classifyLinkError, demoSwitcherUsers, friendlyAuthError, friendlyPasswordError, passwordChecks, passwordProblem, safeNext, signInHref } from "@/lib/auth";
import { currentWindow, describeWindow, explicitSlotOk, isExplicitTime, nzMinuteOfDay, slotAllowed, validateWindow, type ExplicitWindow } from "@/lib/explicit";
import { getNowPlaying } from "@/lib/now-playing";
import { buildSchedule } from "@/lib/schedule-builder";
import type { Repo, StationData } from "@/lib/data/repo";
import type { TrackWithArtist, Viewer } from "@/lib/types";

// 2026-12-14 is NZDT (UTC+13): 08:00Z = 21:00 NZ, 16:00Z = 05:00 NZ next day.
const AFTER_DARK: ExplicitWindow = { id: "w1", label: "After Dark", start_minute: 21 * 60, end_minute: 5 * 60 };
const at = (iso: string) => Date.parse(iso);

describe("R3 explicit-friendly slots (lib/explicit)", () => {
  it("reads NZ local time, including daylight saving", () => {
    expect(nzMinuteOfDay(at("2026-12-14T08:00:00Z"))).toBe(21 * 60); // NZDT
    expect(nzMinuteOfDay(at("2026-07-14T09:00:00Z"))).toBe(21 * 60); // NZST (UTC+12)
  });
  it("windows wrap past midnight", () => {
    expect(isExplicitTime([AFTER_DARK], at("2026-12-14T08:30:00Z"))).toBe(true); // 21:30
    expect(isExplicitTime([AFTER_DARK], at("2026-12-14T14:00:00Z"))).toBe(true); // 03:00
    expect(isExplicitTime([AFTER_DARK], at("2026-12-14T02:00:00Z"))).toBe(false); // 15:00
    expect(isExplicitTime([], at("2026-12-14T08:30:00Z"))).toBe(false);
  });
  it("a slot is explicit-friendly only if it fits wholly inside a window", () => {
    expect(explicitSlotOk([AFTER_DARK], at("2026-12-14T08:00:00Z"), at("2026-12-14T08:03:00Z"))).toBe(true);
    expect(explicitSlotOk([AFTER_DARK], at("2026-12-14T07:59:00Z"), at("2026-12-14T08:02:00Z"))).toBe(false); // starts at 20:59
    expect(explicitSlotOk([AFTER_DARK], at("2026-12-14T15:58:00Z"), at("2026-12-14T16:01:00Z"))).toBe(false); // runs past 05:00
    expect(slotAllowed([], false, 0, 60_000)).toBe(true); // clean tracks play anywhere
    expect(slotAllowed([], true, 0, 60_000)).toBe(false); // explicit never plays without a window
  });
  it("start = end means all day; current window reports its end", () => {
    const allDay = { id: "a", label: "All day", start_minute: 0, end_minute: 0 };
    expect(describeWindow(allDay)).toBe("all day");
    expect(explicitSlotOk([allDay], at("2026-12-14T02:00:00Z"), at("2026-12-14T02:05:00Z"))).toBe(true);
    const cw = currentWindow([AFTER_DARK], at("2026-12-14T15:00:00Z"));
    expect(cw?.ends_at).toBe(at("2026-12-14T16:00:00Z"));
    expect(describeWindow(AFTER_DARK)).toBe("9pm to 5am");
  });
  it("validates admin input", () => {
    expect(validateWindow({ label: "After Dark", start: "21:00", end: "05:00" })).toEqual({ ok: true, value: { label: "After Dark", start_minute: 1260, end_minute: 300 } });
    expect(validateWindow({ label: "x", start: "21:00", end: "05:00" }).ok).toBe(false);
    expect(validateWindow({ label: "Late", start: "25:00", end: "05:00" }).ok).toBe(false);
  });
});

describe("R3 scheduler never puts explicit tracks in clean slots", () => {
  const tracks = [
    { id: "clean-a", genre: "Lo-fi", duration_s: 120 }, { id: "clean-b", genre: "Hip-hop", duration_s: 150 },
    { id: "explicit-x", genre: "Trap", duration_s: 130, explicit: true }, { id: "explicit-y", genre: "Drill", duration_s: 110, explicit: true },
  ];
  const allow = (windows: ExplicitWindow[]) => (t: { explicit?: boolean }, s: number, e: number) => slotAllowed(windows, Boolean(t.explicit), s, e);
  it("explicit tracks only land inside the window across a 24 h build", () => {
    const slots = buildSchedule(tracks, { startAtMs: at("2026-12-14T00:00:00Z"), durationMs: 24 * 36e5, noRepeatWithin: 2, allow: allow([AFTER_DARK]) });
    const explicit = slots.filter((s) => s.track_id.startsWith("explicit"));
    expect(explicit.length).toBeGreaterThan(10);
    for (const s of explicit) expect(explicitSlotOk([AFTER_DARK], s.starts_at_ms, s.ends_at_ms)).toBe(true);
    for (const s of slots.filter((x) => !explicitSlotOk([AFTER_DARK], x.starts_at_ms, x.ends_at_ms))) expect(s.track_id.startsWith("clean")).toBe(true);
  });
  it("with no window, explicit tracks are never scheduled", () => {
    const slots = buildSchedule(tracks, { startAtMs: 0, durationMs: 6 * 36e5, allow: allow([]) });
    expect(slots.some((s) => s.track_id.startsWith("explicit"))).toBe(false);
    expect(slots.length).toBeGreaterThan(50);
  });
  it("only explicit tracks + clean hour = gaps (silence), never an explicit airing", () => {
    const slots = buildSchedule(tracks.filter((t) => t.explicit), { startAtMs: at("2026-12-14T02:00:00Z"), durationMs: 36e5, allow: allow([AFTER_DARK]) });
    expect(slots).toEqual([]);
  });
});

describe("R3 now-playing drops explicit slots that are no longer allowed", () => {
  const track = (id: string, explicit: boolean): TrackWithArtist => ({ id, artist_id: "a", title: id, genre: "Trap", artwork_url: null, duration_s: 60, storage_path: "x.mp3",
    status: "approved", ai_made: false, suno_paid_plan: null, rights_owner_ok: true, is_test_audio: true, rejection_reason: null, takedown_at: null, created_at: "",
    explicit, artist: { id: "a", name: "A", slug: "a", published: true, artwork_url: null, emoji: null } });
  const repoWith = (station: StationData) => ({ mode: "demo", getStation: async () => station }) as unknown as Repo;
  const t0 = at("2026-12-14T02:00:00Z"); // 15:00 NZ, a clean hour
  const slots = [{ track_id: "e1", starts_at_ms: t0, ends_at_ms: t0 + 60_000 }, { track_id: "c1", starts_at_ms: t0 + 60_000, ends_at_ms: t0 + 120_000 }];
  const tracks = new Map([["e1", track("e1", true)], ["c1", track("c1", false)]]);
  it("an explicit track in a clean slot is not served as current or next", async () => {
    const np = await getNowPlaying(repoWith({ slots, tracks, buildId: "b", windows: [AFTER_DARK] }), t0 + 10_000);
    expect(np.current).toBeNull();
    expect(np.next.map((n) => n.id)).not.toContain("e1");
    expect(np.station.explicit_window).toBeNull();
  });
  it("inside the window it plays, with the E flag and the window label", async () => {
    const night = at("2026-12-14T09:00:00Z"); // 22:00 NZ
    const s2 = [{ track_id: "e1", starts_at_ms: night, ends_at_ms: night + 60_000 }];
    const np = await getNowPlaying(repoWith({ slots: s2, tracks, buildId: "b", windows: [AFTER_DARK] }), night + 5_000);
    expect(np.current?.id).toBe("e1");
    expect(np.current?.explicit).toBe(true);
    expect(np.station.explicit_window?.label).toBe("After Dark");
  });
});

describe("R3 login helpers", () => {
  it("password rules for new passwords (sign-up / reset)", () => {
    expect(passwordProblem("")).toMatch(/Choose a password/);
    expect(passwordProblem("abc12")).toMatch(/8 characters/);
    expect(passwordProblem("abcdefgh")).toMatch(/letter and one number/);
    expect(passwordProblem("12345678")).toMatch(/letter and one number/);
    expect(passwordProblem("aden2026x", "aden2026x@example.com")).toMatch(/email/);
    expect(passwordProblem("streetlight42", "aden@example.com")).toBeNull();
    expect(passwordProblem("a1".repeat(40))).toMatch(/72/);
    expect(passwordChecks("streetlight42").every((c) => c.ok)).toBe(true);
  });
  it("password errors from Supabase become plain English with a next step", () => {
    expect(friendlyPasswordError({ message: "Invalid login credentials", status: 400, code: "invalid_credentials" }, "signin").message).toMatch(/don't match.*reset your password/);
    const dup = friendlyPasswordError({ message: "User already registered", status: 422, code: "user_already_exists" }, "signup");
    expect(dup.switchTo).toBe("signin");
    expect(friendlyPasswordError({ message: "Password should be at least 6 characters.", code: "weak_password" }, "signup").message).toMatch(/too easy to guess/);
    expect(friendlyPasswordError({ message: "New password should be different from the old password.", code: "same_password" }, "update").message).toMatch(/different/);
    expect(friendlyPasswordError({ message: "Auth session missing!" }, "update").switchTo).toBe("forgot");
    expect(friendlyPasswordError({ message: "Request rate limit reached", status: 429, code: "over_request_rate_limit" }, "signin").message).toMatch(/Too many attempts/);
    expect(friendlyPasswordError({ message: "Failed to fetch" }, "signin").message).toMatch(/connection/);
    expect(friendlyPasswordError(null, "signup").message).toMatch(/Couldn't create/);
  });
  it("reset email rate limit says your password still works", () => {
    const r = friendlyAuthError({ message: "email rate limit exceeded", status: 429, code: "over_email_send_rate_limit" }, "reset");
    expect(r.message).toMatch(/few emails an hour.*still sign in/);
    expect(r.retryAfterS).toBe(60);
  });
  it("safeNext only allows same-site paths and never loops back into auth", () => {
    expect(safeNext("/me")).toBe("/me");
    expect(safeNext("/artist/x?y=1")).toBe("/artist/x?y=1");
    for (const bad of ["//evil.com", "https://evil.com", "/\\evil.com", "javascript:alert(1)", "/signin?next=/me", "/auth/callback", "", null, "/a\nb"]) expect(safeNext(bad, "/")).toBe("/");
    expect(signInHref("/upload")).toBe("/signin?next=%2Fupload");
    expect(signInHref("//evil.com", "expired")).toBe("/signin?next=%2F&error=expired");
  });
  it("classifies expired / used / cancelled links", () => {
    expect(classifyLinkError({ error: "access_denied", error_code: "otp_expired", error_description: "Email link is invalid or has expired" })).toBe("expired");
    expect(classifyLinkError({ error: "x", error_description: "Token has already been used" })).toBe("used");
    expect(classifyLinkError({ error: "access_denied" })).toBe("denied");
    expect(classifyLinkError({})).toBeNull();
  });
  it("turns Supabase's email rate limit into a plain message with a wait time", () => {
    const a = friendlyAuthError({ message: "For security purposes, you can only request this after 42 seconds.", status: 429 });
    expect(a).toEqual({ message: "For security, wait 42 seconds before asking for another email.", retryAfterS: 42 });
    const b = friendlyAuthError({ message: "email rate limit exceeded", status: 429, code: "over_email_send_rate_limit" });
    expect(b.retryAfterS).toBe(60);
    expect(b.message).toMatch(/Wait a few minutes/);
    expect(friendlyAuthError({ message: "Token has expired or is invalid" }).message).toMatch(/expired/);
    expect(friendlyAuthError({ message: "Failed to fetch" }).message).toMatch(/connection/);
    expect(friendlyAuthError(null).message).toMatch(/Try again/);
  });
});

describe("R3 demo role switcher can never show when Supabase is configured", () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  it("lists the demo accounts only in demo mode", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", ""); vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect((await demoSwitcherUsers()).map((u) => u.role)).toEqual(["listener", "artist", "admin"]);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co"); vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-test");
    expect(await demoSwitcherUsers()).toEqual([]);
  });
  it("POST /api/session refuses demo sign-in when Supabase is configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co"); vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-test");
    const { POST } = await import("@/app/api/session/route");
    const res = await POST(new Request("http://x/api/session", { method: "POST", body: JSON.stringify({ userId: "00000000-0000-4000-8000-00000000d003" }) }));
    expect(res.status).toBe(404);
  });
  it("/auth/callback sends expired links back to sign-in, keeping where the user was going", async () => {
    const { GET } = await import("@/app/auth/callback/route");
    const res = await GET(new Request("http://x/auth/callback?next=%2Fme&error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://x/signin?next=%2Fme&error=expired");
    const evil = await GET(new Request("http://x/auth/callback?next=//evil.com"));
    expect(new URL(evil.headers.get("location")!).host).toBe("x");
  });
});

describe("R3 demo repo: explicit labels, onboarding and account deletion", () => {
  let dir: string;
  const listener: Viewer = { id: "00000000-0000-4000-8000-00000000d001", role: "listener", displayName: "Demo Listener" };
  const admin: Viewer = { id: "00000000-0000-4000-8000-00000000d003", role: "admin", displayName: "Demo Admin" };
  beforeAll(() => { dir = mkdtempSync(path.join(tmpdir(), "nuvu-r3-")); vi.stubEnv("NUVU_DATA_DIR", dir); });
  afterAll(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });
  it("listeners must set up an artist profile before uploading, then can upload with the consent record", async () => {
    const { MockRepo } = await import("@/lib/data/mock");
    const repo = new MockRepo();
    const upload = { title: "Night Drive", genre: "Trap", filename: "a.mp3", size_bytes: 1000, mime: "audio/mpeg" as const, duration_s: 60, rights_owner_ok: true as const,
      ai_made: false, suno_paid_plan: null, age_confirmed: true as const, terms_accepted: true as const, terms_version: "2026-12-14", explicit: true,
      rights_proof_type: "original" as const, rights_proof_note: "Recorded at home, original beat and vocals.", rights_proof_url: null, rights_signature: "Night Owl" };
    await expect(repo.createPendingTrack(listener, upload)).rejects.toThrow(/artist profile/);
    const artist = await repo.createMyArtist(listener, { name: "Night Owl", bio: "hi", socials: {} });
    expect(artist.owner_id).toBe(listener.id);
    await expect(repo.createMyArtist(listener, { name: "Again", bio: null, socials: {} })).rejects.toThrow(/already/);
    const { track } = await repo.createPendingTrack(listener, upload);
    expect({ e: track.explicit, a: track.age_confirmed, v: track.terms_version, s: track.status }).toEqual({ e: true, a: true, v: "2026-12-14", s: "pending" });
  });
  it("admins manage explicit-friendly slots; removing one prunes explicit airings", async () => {
    const { MockRepo } = await import("@/lib/data/mock");
    const repo = new MockRepo();
    const before = await repo.listExplicitWindows();
    expect(before.map((w) => w.label)).toEqual(["After Dark"]);
    await expect(repo.addExplicitWindow(listener, { label: "x", start_minute: 0, end_minute: 60 })).rejects.toThrow(/admin/);
    for (const w of before) await repo.deleteExplicitWindow(admin, w.id);
    await repo.buildSchedule(admin, { hours: 12 });
    const st = await repo.getStation();
    expect(st.slots.some((s) => st.tracks.get(s.track_id)?.explicit)).toBe(false);
  });
  it("deleting an account removes the artist profile and every track", async () => {
    const { MockRepo } = await import("@/lib/data/mock");
    const repo = new MockRepo();
    const res = await repo.deleteMyAccount(listener);
    expect(res.tracks).toBe(1);
    expect(await repo.getMyArtist(listener)).toBeNull();
    expect(await repo.listMyTracks(listener)).toEqual([]);
  });
});

describe("R3 password reset callback", () => {
  it("failed reset links go to the forgot-password form, never to an open redirect", async () => {
    const { GET } = await import("@/app/auth/callback/route");
    const res = await GET(new Request("http://localhost/auth/callback?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&next=/reset-password"));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname + new URL(res.headers.get("location")!).search).toBe("/signin?mode=forgot&error=reset");
    const res2 = await GET(new Request("http://localhost/auth/callback?type=recovery&error=access_denied&next=//evil.com"));
    expect(new URL(res2.headers.get("location")!).host).toBe("localhost");
  });
});
