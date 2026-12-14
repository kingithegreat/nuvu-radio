/** Which backend is wired. Blank Supabase env -> demo mode (in-memory data + bundled test audio). */
export function supabaseConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}
export function appMode(): "demo" | "supabase" {
  return supabaseConfigured() ? "supabase" : "demo";
}
export const STATION_NAME = "Nuvu Radio";
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // Supabase free-tier per-file limit
export const MAX_PENDING_PER_ARTIST = 3;
export const MAX_TRACKS_PER_ARTIST = 10;
export const GENRES = ["Hip-hop", "R&B", "Drill", "Trap", "Lo-fi", "Electronic", "Ambient", "Pop", "Reggae", "Rock", "Soul", "Other"] as const;
export const TAKEDOWN_EMAIL = process.env.NEXT_PUBLIC_TAKEDOWN_EMAIL || "takedown@nuvu-radio.invalid";
