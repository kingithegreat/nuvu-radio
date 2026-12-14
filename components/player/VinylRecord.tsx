"use client";
import { genreTheme } from "@/lib/genre-theme";

interface VinylRecordProps {
  title: string | null;
  artistName: string | null;
  genre: string | null;
  artworkUrl?: string | null;
  emoji?: string | null;
  spinning: boolean;
}

export function VinylRecord({ title, artistName, genre, artworkUrl, emoji, spinning }: VinylRecordProps) {
  const theme = genreTheme(genre);
  const displayArtist = (artistName || "Nuvu Radio").trim();
  const displayTitle = (title || "Station warming up").replace(/\(test audio\)/i, "").trim();

  return (
    <div
      className={`vinyl${spinning ? " art-spin" : ""}`}
      data-genre={theme.id}
      style={{
        ["--v-primary" as string]: theme.primary,
        ["--v-secondary" as string]: theme.secondary,
        ["--v-accent" as string]: theme.accent,
        ["--v-font" as string]: theme.fontVar,
        ["--v-ls" as string]: theme.letterSpacing,
      }}
      aria-hidden="true"
    >
      <span className="vinyl-grooves" />
      <span className="vinyl-sheen" />
      <span className="vinyl-rim" />
      <div className="vinyl-label">
        <span className="vinyl-stamp">{theme.label}</span>
        {artworkUrl ? (
          <span className="vinyl-avatar">
            <img src={artworkUrl} alt="" loading="lazy" decoding="async" />
            {emoji ? <span className="vinyl-emoji-badge">{emoji}</span> : null}
          </span>
        ) : (
          <span className="vinyl-emblem">{emoji || displayArtist.slice(0, 1).toUpperCase()}</span>
        )}
        <span className="vinyl-artist">{displayArtist}</span>
        <span className="vinyl-track">{displayTitle}</span>
        <span className="vinyl-rpm">NUVU FM · 33⅓</span>
        <span className="vinyl-hole" />
      </div>
    </div>
  );
}
