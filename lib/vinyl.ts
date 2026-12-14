// Vinyl record customisation (per artist, optional per-track override).
// Only allowlisted ids are ever stored or rendered; colours are looked up here, so no user text reaches CSS.

export const VINYL_FINISHES = ["black", "coloured", "translucent", "splatter"] as const;
export type VinylFinish = (typeof VINYL_FINISHES)[number];

/** Coloured / translucent / splatter discs. Muted, saturated pressing colours. */
export const VINYL_COLOURS = {
  red: "#d62839",
  orange: "#f3722c",
  yellow: "#f9c74f",
  green: "#2a9d5c",
  teal: "#1f9e9a",
  blue: "#2563eb",
  purple: "#7c3aed",
  pink: "#ec4899",
  white: "#e8e6f0",
  clear: "#c9d6ea",
} as const;
export type VinylColour = keyof typeof VINYL_COLOURS;

export const LABEL_COLOURS = {
  genre: "",            // keep the genre label colours (default)
  cream: "#f1e3c4",
  white: "#f6f5fb",
  black: "#16161f",
  red: "#c62828",
  orange: "#e8712b",
  yellow: "#f2c230",
  green: "#2e8b57",
  blue: "#2b59c3",
  purple: "#7b4bd6",
  pink: "#e7548f",
} as const;
export type LabelColour = keyof typeof LABEL_COLOURS;

export const LABEL_IMAGES = ["artwork", "artist", "none"] as const;
export type LabelImage = (typeof LABEL_IMAGES)[number];

export const LABEL_TEXT_STYLES = ["genre", "classic", "bold", "script", "mono", "minimal"] as const;
export type LabelTextStyle = (typeof LABEL_TEXT_STYLES)[number];

export interface VinylStyle {
  finish: VinylFinish;
  colour: VinylColour;
  label: LabelColour;
  image: LabelImage;
  text: LabelTextStyle;
}
export type VinylPatch = Partial<VinylStyle>;

export const DEFAULT_VINYL: VinylStyle = { finish: "black", colour: "purple", label: "genre", image: "artwork", text: "genre" };

export const FINISH_LABELS: Record<VinylFinish, string> = { black: "Classic black", coloured: "Coloured", translucent: "Translucent", splatter: "Splatter" };
export const TEXT_LABELS: Record<LabelTextStyle, string> = { genre: "Genre style", classic: "Classic serif", bold: "Bold display", script: "Script", mono: "Mono", minimal: "Artwork only" };
export const IMAGE_LABELS: Record<LabelImage, string> = { artwork: "Track artwork, else profile picture", artist: "Profile picture", none: "No image" };

const has = (o: object, k: unknown) => typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k);

/** Keep only known keys with allowlisted values. Anything else is dropped. */
export function cleanVinyl(input: unknown): VinylPatch | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>;
  const out: VinylPatch = {};
  if (has(VINYL_FINISHES_SET, o.finish)) out.finish = o.finish as VinylFinish;
  if (has(VINYL_COLOURS, o.colour)) out.colour = o.colour as VinylColour;
  if (has(LABEL_COLOURS, o.label)) out.label = o.label as LabelColour;
  if (has(LABEL_IMAGES_SET, o.image)) out.image = o.image as LabelImage;
  if (has(LABEL_TEXT_STYLES_SET, o.text)) out.text = o.text as LabelTextStyle;
  return Object.keys(out).length ? out : null;
}
const VINYL_FINISHES_SET = Object.fromEntries(VINYL_FINISHES.map((k) => [k, 1]));
const LABEL_IMAGES_SET = Object.fromEntries(LABEL_IMAGES.map((k) => [k, 1]));
const LABEL_TEXT_STYLES_SET = Object.fromEntries(LABEL_TEXT_STYLES.map((k) => [k, 1]));

/** Strict check for writes: every provided key must be allowlisted. null clears the setting. */
export function validateVinyl(input: unknown): { ok: true; value: VinylPatch | null } | { ok: false; error: string } {
  if (input === null || input === undefined) return { ok: true, value: null };
  if (typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "Bad record style" };
  const o = input as Record<string, unknown>;
  const allowed: Record<string, object> = { finish: VINYL_FINISHES_SET, colour: VINYL_COLOURS, label: LABEL_COLOURS, image: LABEL_IMAGES_SET, text: LABEL_TEXT_STYLES_SET };
  for (const [k, v] of Object.entries(o)) {
    if (!Object.prototype.hasOwnProperty.call(allowed, k)) return { ok: false, error: "Unknown record option" };
    if (v === null || v === undefined) continue;
    if (!has(allowed[k]!, v)) return { ok: false, error: "That record option isn't available" };
  }
  return { ok: true, value: cleanVinyl(o) };
}

/** Track override wins over the artist default, field by field; anything unset falls back to the genre look. */
export function resolveVinyl(artist: unknown, track: unknown): VinylStyle {
  return { ...DEFAULT_VINYL, ...(cleanVinyl(artist) ?? {}), ...(cleanVinyl(track) ?? {}) };
}

/** Label image URL for a style: track artwork, then the artist picture (depending on the choice). */
export function labelImageUrl(style: VinylStyle, trackArt: string | null | undefined, artistArt: string | null | undefined): string | null {
  if (style.image === "none") return null;
  if (style.image === "artist") return artistArt ?? null;
  return trackArt ?? artistArt ?? null;
}

/** Text colour that stays readable on a label colour. */
export function labelInk(hex: string | undefined): "#ffffff" | "#14141c" {
  const m = /^#([0-9a-f]{6})$/i.exec(hex ?? "");
  if (!hex || !m) return "#ffffff";
  const n = parseInt(m[1]!, 16);
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.4 ? "#14141c" : "#ffffff";
}
