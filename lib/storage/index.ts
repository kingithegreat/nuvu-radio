// Storage adapter (plan §2 said R2; R2 needs a card on file even on the free tier, so it is NOT wired).
// Default: Supabase Storage (free tier). Demo mode: local disk under .data/storage.
export interface UploadTarget { method: "PUT"; url: string; headers: Record<string, string> }
export type Playback = { kind: "redirect"; url: string } | { kind: "file"; path: string };

export interface StorageAdapter {
  readonly driver: "supabase" | "local";
  createUploadTarget(objectPath: string): Promise<UploadTarget>;
  playback(objectPath: string, ttlSeconds: number): Promise<Playback>;
  /** Small text objects (HLS playlists). */
  readText(objectPath: string): Promise<string | null>;
  /** URLs a browser can fetch for the given objects (signed in Supabase mode). */
  publicUrls(objectPaths: string[], ttlSeconds: number, routeFor: (objectPath: string) => string): Promise<string[]>;
}

/** Bundled CC0/generated test audio (and its HLS) is served statically from /public/test-audio in every mode. */
export function bundledTestAudio(objectPath: string): string | null {
  return /^test-audio\/[a-z0-9-]+\.mp3$/.test(objectPath) ? "/" + objectPath : null;
}

export async function getStorage(): Promise<StorageAdapter> {
  const driver = process.env.STORAGE_DRIVER || (process.env.NEXT_PUBLIC_SUPABASE_URL ? "supabase" : "local");
  if (driver === "supabase") {
    const { SupabaseStorage } = await import("./supabase");
    return new SupabaseStorage();
  }
  if (driver !== "local") throw new Error(`Unsupported STORAGE_DRIVER "${driver}" (r2 is intentionally not wired: needs a card on file)`);
  const { LocalStorage } = await import("./local");
  return new LocalStorage();
}
