"use client";
import type { CSSProperties } from "react";
import { genreTheme } from "@/lib/genre-theme";
import { DEFAULT_VINYL, LABEL_COLOURS, VINYL_COLOURS, labelImageUrl, labelInk, type VinylStyle } from "@/lib/vinyl";

interface VinylRecordProps {
  title: string | null;
  artistName: string | null;
  genre: string | null;
  /** Artist profile picture (Aden's vinyl shows it on the label by default). */
  artworkUrl?: string | null;
  /** Track artwork, used on the label when the style asks for artwork and the track has one. */
  trackArtworkUrl?: string | null;
  emoji?: string | null;
  spinning: boolean;
  /** Resolved custom style; null/undefined keeps the genre defaults. */
  style?: VinylStyle | null;
  size?: "hero" | "preview";
}

export function VinylRecord({ title, artistName, genre, artworkUrl, trackArtworkUrl, emoji, spinning, style, size = "hero" }: VinylRecordProps) {
  const theme = genreTheme(genre);
  const v = style ?? DEFAULT_VINYL;
  const custom = Boolean(style);
  const displayArtist = (artistName || "Nuvu Radio").trim();
  const displayTitle = (title || "Station warming up").replace(/\(test audio\)/i, "").trim();
  const image = labelImageUrl(v, trackArtworkUrl, artworkUrl);
  const labelHex = v.label === "genre" ? null : LABEL_COLOURS[v.label];
  const ink = labelHex ? labelInk(labelHex) : "#ffffff";
  const vars: Record<string, string> = {
    "--v-primary": theme.primary,
    "--v-secondary": theme.secondary,
    "--v-accent": theme.accent,
    "--v-font": theme.fontVar,
    "--v-ls": theme.letterSpacing,
    "--vx-colour": VINYL_COLOURS[v.colour],
  };
  if (labelHex) { vars["--vx-label"] = labelHex; vars["--vx-ink"] = ink; }
  const minimal = v.text === "minimal";

  return (
    <div
      className={"vinyl vinyl-v2" + (size === "preview" ? " vinyl-preview" : "")}
      data-genre={theme.id}
      data-finish={custom || v.finish !== "black" ? v.finish : "black"}
      data-spinning={spinning ? "true" : "false"}
      data-text={v.text}
      style={vars as CSSProperties}
      aria-hidden="true"
    >
      <div className="vinyl-rotor">
        <span className="vinyl-disc" />
        <span className="vinyl-grooves" />
        <span className="vinyl-rim" />
        <div className={"vinyl-label" + (image ? " vinyl-label-image" : "") + (labelHex ? " vinyl-label-custom" : "")}>
          {image ? <img className="vinyl-label-art" src={image} alt="" decoding="async" /> : null}
          {image ? <span className="vinyl-label-shade" /> : null}
          <div className="vinyl-label-face">
            {!image && !minimal ? (
              <span className="vinyl-face-top">
                <span className="vinyl-stamp">{theme.label}</span>
                <span className="vinyl-emblem">{emoji || displayArtist.slice(0, 1).toUpperCase()}</span>
              </span>
            ) : null}
            {!minimal ? (
              <span className="vinyl-face-bottom">
                <span className="vinyl-artist">{displayArtist}</span>
                <span className="vinyl-track">{displayTitle}</span>
                {!image ? <span className="vinyl-rpm">NUVU FM · 33⅓</span> : null}
              </span>
            ) : null}
            {image && emoji ? <span className="vinyl-emoji-badge vinyl-emoji-onlabel">{emoji}</span> : null}
          </div>
          <span className="vinyl-hole" />
        </div>
      </div>
      <span className="vinyl-sheen" />
      <span className="vinyl-edge" />
    </div>
  );
}
