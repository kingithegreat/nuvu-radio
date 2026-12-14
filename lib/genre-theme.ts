export interface GenreTheme {
  id: string;
  label: string;
  primary: string;
  secondary: string;
  accent: string;
  fontVar: string;
  letterSpacing: string;
}

const THEMES: Record<string, GenreTheme> = {
  "hip-hop": {
    id: "hip-hop",
    label: "HIP-HOP",
    primary: "#ffb703",
    secondary: "#fb5607",
    accent: "#ff006e",
    fontVar: "var(--font-hiphop), Impact, sans-serif",
    letterSpacing: "0.06em",
  },
  drill: {
    id: "drill",
    label: "DRILL",
    primary: "#38bdf8",
    secondary: "#1d4ed8",
    accent: "#e2e8f0",
    fontVar: "var(--font-hiphop), Impact, sans-serif",
    letterSpacing: "0.08em",
  },
  trap: {
    id: "trap",
    label: "TRAP",
    primary: "#c026d3",
    secondary: "#7c3aed",
    accent: "#fb7185",
    fontVar: "var(--font-hiphop), Impact, sans-serif",
    letterSpacing: "0.07em",
  },
  "r&b": {
    id: "rnb",
    label: "R&B",
    primary: "#f472b6",
    secondary: "#9d174d",
    accent: "#fde68a",
    fontVar: "var(--font-soul), Georgia, serif",
    letterSpacing: "0.02em",
  },
  soul: {
    id: "soul",
    label: "SOUL",
    primary: "#f59e0b",
    secondary: "#b45309",
    accent: "#fef08a",
    fontVar: "var(--font-soul), Georgia, serif",
    letterSpacing: "0.02em",
  },
  "lo-fi": {
    id: "lofi",
    label: "LO-FI",
    primary: "#a78bfa",
    secondary: "#f472b6",
    accent: "#fde68a",
    fontVar: "var(--font-lofi), cursive",
    letterSpacing: "0.01em",
  },
  electronic: {
    id: "electronic",
    label: "ELECTRONIC",
    primary: "#22d3ee",
    secondary: "#6366f1",
    accent: "#c8ff3d",
    fontVar: "var(--font-electro), monospace",
    letterSpacing: "0.09em",
  },
  ambient: {
    id: "ambient",
    label: "AMBIENT",
    primary: "#2dd4bf",
    secondary: "#0284c7",
    accent: "#a5f3fc",
    fontVar: "var(--font-electro), monospace",
    letterSpacing: "0.1em",
  },
  pop: {
    id: "pop",
    label: "POP",
    primary: "#ff4f8b",
    secondary: "#fb923c",
    accent: "#fde047",
    fontVar: "var(--font-display), system-ui, sans-serif",
    letterSpacing: "-0.01em",
  },
  reggae: {
    id: "reggae",
    label: "REGGAE",
    primary: "#22c55e",
    secondary: "#eab308",
    accent: "#ef4444",
    fontVar: "var(--font-rock), Impact, sans-serif",
    letterSpacing: "0.08em",
  },
  rock: {
    id: "rock",
    label: "ROCK",
    primary: "#ef4444",
    secondary: "#b91c1c",
    accent: "#f97316",
    fontVar: "var(--font-rock), Impact, sans-serif",
    letterSpacing: "0.08em",
  },
};

const DEFAULT_THEME: GenreTheme = {
  id: "other",
  label: "NUVU FM",
  primary: "#8b5cff",
  secondary: "#ff4f8b",
  accent: "#c8ff3d",
  fontVar: "var(--font-display), system-ui, sans-serif",
  letterSpacing: "0.02em",
};

export function genreTheme(genre: string | null | undefined): GenreTheme {
  if (!genre) return DEFAULT_THEME;
  return THEMES[genre.trim().toLowerCase()] ?? { ...DEFAULT_THEME, label: genre.toUpperCase() };
}
