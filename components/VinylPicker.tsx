"use client";
import { useId, useState } from "react";
import { VinylRecord } from "./player/VinylRecord";
import {
  DEFAULT_VINYL, FINISH_LABELS, IMAGE_LABELS, LABEL_COLOURS, LABEL_TEXT_STYLES, TEXT_LABELS, VINYL_COLOURS, VINYL_FINISHES,
  type LabelColour, type VinylColour, type VinylPatch, type VinylStyle,
} from "@/lib/vinyl";

type Props = {
  mode: "artist" | "track";
  /** Saved value for this level (artist default, or the track override). */
  initial: VinylPatch | null;
  /** For track mode: the artist default, shown as the starting point. */
  artistDefault?: VinylPatch | null;
  artistName: string;
  artworkUrl?: string | null;
  emoji?: string | null;
  genre?: string | null;
  title?: string | null;
  /** track mode: called whenever the choice changes (the upload form saves it after the upload). */
  onChange?: (v: VinylPatch | null) => void;
  trackId?: string;
};

export function VinylPicker({ mode, initial, artistDefault = null, artistName, artworkUrl, emoji, genre, title, onChange, trackId }: Props) {
  const uid = useId();
  const base: VinylStyle = { ...DEFAULT_VINYL, ...(mode === "track" ? artistDefault ?? {} : {}) };
  const [useArtist, setUseArtist] = useState(mode === "track" && !initial);
  const [v, setV] = useState<VinylStyle>({ ...base, ...(initial ?? {}) });
  const [saved, setSaved] = useState<string>(JSON.stringify(initial ?? null));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const current: VinylPatch | null = mode === "track" && useArtist ? null : v;
  const dirty = JSON.stringify(current) !== saved;
  const previewStyle: VinylStyle = mode === "track" && useArtist ? base : v;

  function update(patch: Partial<VinylStyle>) {
    const next = { ...v, ...patch };
    setV(next); setMsg(null);
    if (mode === "track") { setUseArtist(false); onChange?.(next); }
  }
  function chooseArtistDefault(on: boolean) {
    setUseArtist(on); setMsg(null);
    onChange?.(on ? null : v);
  }

  async function save(value: VinylPatch | null) {
    setBusy(true); setMsg(null);
    const url = mode === "artist" ? "/api/me/vinyl" : "/api/me/tracks/" + trackId + "/vinyl";
    const res = await fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ vinyl: value }) }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (res?.ok) { setSaved(JSON.stringify(value)); setMsg({ ok: true, text: value ? "Record style saved." : "Back to the default look." }); }
    else setMsg({ ok: false, text: data.error ?? "Couldn't save. Check your connection and try again." });
  }

  const swatch = (hex: string, on: boolean) => ({ background: hex, outline: on ? "3px solid var(--lime)" : undefined });

  return (
    <details className="vinyl-picker card" open={mode === "artist" ? undefined : undefined}>
      <summary className="vinyl-picker-summary">
        <span className="vinyl-picker-title">{mode === "artist" ? "Your record style" : "Record style for this track"}</span>
        <span className="muted small">{mode === "artist" ? "Optional. Customise the vinyl on the live player." : "Optional. Uses your artist style unless you change it here."}</span>
      </summary>
      <div className="vinyl-picker-body">
        <div className="vinyl-picker-preview">
          <VinylRecord size="preview" title={title || "Your track"} artistName={artistName} genre={genre ?? null} artworkUrl={artworkUrl} emoji={emoji}
            spinning style={previewStyle} />
          <p className="muted small">Live preview</p>
        </div>
        <div className="vinyl-picker-controls stack">
          {mode === "track" ? (
            <label className="check"><input type="checkbox" checked={useArtist} onChange={(e) => chooseArtistDefault(e.target.checked)} /> <span>Use my artist record style</span></label>
          ) : null}
          <fieldset className="vinyl-fieldset" disabled={mode === "track" && useArtist}>
            <legend>Vinyl</legend>
            <div className="chip-row" role="radiogroup" aria-label="Vinyl finish">
              {VINYL_FINISHES.map((f) => (
                <button key={f} type="button" role="radio" aria-checked={v.finish === f} className={"bg-chip" + (v.finish === f ? " bg-chip-on" : "")} onClick={() => update({ finish: f })}>{FINISH_LABELS[f]}</button>
              ))}
            </div>
            {v.finish !== "black" ? (
              <div className="swatch-row" role="radiogroup" aria-label="Vinyl colour">
                {(Object.keys(VINYL_COLOURS) as VinylColour[]).map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={v.colour === c} aria-label={"Vinyl colour " + c} className="swatch" style={swatch(VINYL_COLOURS[c], v.colour === c)} onClick={() => update({ colour: c })} />
                ))}
              </div>
            ) : null}
          </fieldset>
          <fieldset className="vinyl-fieldset" disabled={mode === "track" && useArtist}>
            <legend>Label colour</legend>
            <div className="swatch-row" role="radiogroup" aria-label="Label colour">
              {(Object.keys(LABEL_COLOURS) as LabelColour[]).map((c) => (
                <button key={c} type="button" role="radio" aria-checked={v.label === c} aria-label={c === "genre" ? "Genre label colours" : "Label colour " + c}
                  className={"swatch" + (c === "genre" ? " swatch-genre" : "")} style={c === "genre" ? { outline: v.label === c ? "3px solid var(--lime)" : undefined } : swatch(LABEL_COLOURS[c], v.label === c)} onClick={() => update({ label: c })} />
              ))}
            </div>
          </fieldset>
          <fieldset className="vinyl-fieldset vinyl-fieldset-grid" disabled={mode === "track" && useArtist}>
            <div className="field">
              <label htmlFor={uid + "-image"}>Label image</label>
              <select id={uid + "-image"} value={v.image} onChange={(e) => update({ image: e.target.value as VinylStyle["image"] })}>
                {(Object.keys(IMAGE_LABELS) as VinylStyle["image"][]).map((k) => <option key={k} value={k}>{IMAGE_LABELS[k]}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor={uid + "-text"}>Label text</label>
              <select id={uid + "-text"} value={v.text} onChange={(e) => update({ text: e.target.value as VinylStyle["text"] })}>
                {LABEL_TEXT_STYLES.map((k) => <option key={k} value={k}>{TEXT_LABELS[k]}</option>)}
              </select>
            </div>
          </fieldset>
          {mode === "artist" || trackId ? (
            <div className="chip-row">
              <button type="button" className="btn btn-primary" disabled={busy || !dirty} onClick={() => save(current)}>{busy ? "Saving…" : "Save record style"}</button>
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => { setV({ ...DEFAULT_VINYL, ...(mode === "track" ? artistDefault ?? {} : {}) }); if (mode === "track") { setUseArtist(true); onChange?.(null); } void save(null); }}>
                {mode === "artist" ? "Reset to genre look" : "Reset to my artist style"}
              </button>
            </div>
          ) : <p className="muted small">Saved with your upload.</p>}
          {msg ? <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "alert alert-ok" : "alert alert-error"}>{msg.text}</p> : null}
        </div>
      </div>
    </details>
  );
}
