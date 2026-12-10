import type { Artist, Profile, Track } from "../types";

// Demo-mode seed. Mirrors supabase/seed.sql. Every track is generated TEST AUDIO (no Streetlight/Suno music).
export const DEMO_USERS: (Profile & { label: string })[] = [
  { id: "00000000-0000-4000-8000-00000000d001", role: "listener", display_name: "Demo Listener", label: "Listener" },
  { id: "00000000-0000-4000-8000-00000000d002", role: "artist", display_name: "Demo Artist", label: "Artist" },
  { id: "00000000-0000-4000-8000-00000000d003", role: "admin", display_name: "Demo Admin", label: "Admin" },
];

const at = "2026-12-10T00:00:00.000Z";
export const SEED_ARTISTS: Artist[] = [
  { id: "11111111-1111-4111-8111-111111111111", owner_id: null, name: "Streetlight Records", slug: "streetlight-records",
    bio: "Seed artist (Aden). Placeholder profile — every track here is generated TEST AUDIO, not Streetlight music.", artwork_url: null, socials: {}, published: true, created_at: at },
  { id: "22222222-2222-4222-8222-222222222222", owner_id: null, name: "Longwhite420", slug: "longwhite420",
    bio: "Placeholder seed artist. UNPUBLISHED until Longwhite420 confirms he owns his masters and signs the artist licence.", artwork_url: null, socials: {}, published: false, created_at: at },
  { id: "33333333-3333-4333-8333-333333333333", owner_id: "00000000-0000-4000-8000-00000000d002", name: "Demo Artist", slug: "demo-artist",
    bio: "Demo-mode artist account for trying the upload flow.", artwork_url: null, socials: {}, published: true, created_at: at },
];

const t = (n: number, artist: string, title: string, genre: string, duration: number): Track => ({
  id: `a0000000-0000-4000-8000-00000000000${n}`, artist_id: artist, title, genre, artwork_url: null, duration_s: duration,
  storage_path: `test-audio/nuvu-test-0${n}.mp3`, status: "approved", ai_made: false, suno_paid_plan: null, rights_owner_ok: true,
  is_test_audio: true, rejection_reason: null, takedown_at: null, created_at: at,
});
const SL = "11111111-1111-4111-8111-111111111111";
export const SEED_TRACKS: Track[] = [
  t(1, SL, "Low Glow (Test Audio)", "Lo-fi", 48),
  t(2, SL, "Night Bus Hum (Test Audio)", "Hip-hop", 52),
  t(3, SL, "Signal Bloom (Test Audio)", "Electronic", 44),
  t(4, SL, "Corner Static (Test Audio)", "R&B", 50),
  t(5, SL, "Tide Line (Test Audio)", "Ambient", 56),
  t(6, SL, "Pulse Check (Test Audio)", "Drill", 46),
  t(7, "22222222-2222-4222-8222-222222222222", "Placeholder Tone (Test Audio)", "Hip-hop", 40),
];
