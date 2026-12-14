// NR-17 artist profile validation. Mirrors the SQL checks (valid_socials, bio length) so errors show inline.
export const SOCIALS = ["instagram", "tiktok", "youtube", "soundcloud", "spotify", "bandcamp", "x", "website"] as const;
export type SocialKey = (typeof SOCIALS)[number];
export const SOCIAL_LABELS: Record<SocialKey, string> = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", soundcloud: "SoundCloud", spotify: "Spotify", bandcamp: "Bandcamp", x: "X", website: "Website" };
const URL_RE = /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[^\s<>"]*)?$/;
export const ARTWORK_MAX_BYTES = 2 * 1024 * 1024;
export const ARTWORK_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export const ARTIST_EMOJIS = ["🎤", "🔥", "🎧", "🎹", "🎸", "🥁", "⚡", "🌙", "🌊", "💎", "👑", "🛸", "🌴", "🎶", "🖤", "✨"] as const;

export interface ProfilePatch { name: string; bio: string | null; emoji?: string | null; socials: Partial<Record<SocialKey, string>> }

export function validateProfile(input: unknown): { ok: true; value: ProfilePatch } | { ok: false; errors: Record<string, string> } {
  const o = (input ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const name = typeof o.name === "string" ? o.name.trim() : "";
  if (name.length < 2 || name.length > 80) errors.name = "Name must be 2 to 80 characters.";
  const bioRaw = typeof o.bio === "string" ? o.bio.trim() : "";
  if (bioRaw.length > 600) errors.bio = "Keep the bio under 600 characters.";
  const emojiRaw = typeof o.emoji === "string" ? o.emoji.trim() : "";
  if (emojiRaw.length > 16) errors.emoji = "Pick a single emoji.";
  const socials: Partial<Record<SocialKey, string>> = {};
  const s = (o.socials ?? {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(s)) {
    if (!(SOCIALS as readonly string[]).includes(k)) { errors["socials." + k] = "Unknown link type."; continue; }
    const url = typeof v === "string" ? v.trim() : "";
    if (!url) continue;
    if (url.length > 200 || !URL_RE.test(url)) errors["socials." + k] = "Use a full https:// link.";
    else socials[k as SocialKey] = url;
  }
  const value: ProfilePatch = { name, bio: bioRaw || null, socials };
  if (o.emoji !== undefined) value.emoji = emojiRaw || null;
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

export function sniffImage(bytes: Uint8Array): (typeof ARTWORK_TYPES)[number] | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp";
  return null;
}
