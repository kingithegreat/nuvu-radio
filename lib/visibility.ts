import type { Artist, Track, Viewer } from "./types";

/** Mirrors the tracks RLS policy: public = approved, not taken down, artist published. */
export function isPublicTrack(t: Pick<Track, "status" | "takedown_at">, artist: Pick<Artist, "published"> | undefined): boolean {
  return t.status === "approved" && !t.takedown_at && Boolean(artist?.published);
}
export function canSeeTrack(t: Track, artist: Artist | undefined, viewer: Viewer | null): boolean {
  if (isPublicTrack(t, artist)) return true;
  if (!viewer) return false;
  return viewer.role === "admin" || (artist?.owner_id === viewer.id);
}
export function canSeeArtist(a: Artist, viewer: Viewer | null): boolean {
  return a.published || viewer?.role === "admin" || (viewer !== null && a.owner_id === viewer.id);
}
