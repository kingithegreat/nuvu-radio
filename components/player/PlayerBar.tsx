"use client";
import Link from "next/link";
import { Artwork } from "../Artwork";
import { mmss } from "./format";
import { PauseIcon, PlayIcon, Spinner } from "./Icons";
import { usePlayer } from "./PlayerProvider";

export function PlayerBar() {
  const p = usePlayer();
  const live = p.mode === "live";
  const track = live ? p.np?.current ?? null : p.ondemand;
  const duration = track?.duration_s ?? 0;
  const pct = duration ? Math.min(100, (p.position / duration) * 100) : 0;
  return (
    <section className="player-bar" aria-label="Player">
      <div className="player-progress" style={{ width: `${pct}%` }} />
      <div className="container player-row">
        {track ? <Artwork seed={track.id} label={track.title} size="sm" /> : <span className="art art-sm" aria-hidden="true" />}
        <div className="player-meta">
          <p className="player-title">
            {live ? <span className="live-pill"><span className="live-dot" />Live</span> : <span className="badge">On demand</span>}
            <span className="truncate">{track ? track.title : "Station warming up"}</span>
          </p>
          <p className="player-sub truncate">
            {track ? <Link href={`/artist/${track.artist.slug}`}>{track.artist.name}</Link> : "Nuvu Radio"}
            {track ? <span className="muted"> · {mmss(p.position)} / {mmss(duration)}</span> : null}
          </p>
        </div>
        {!live ? <button className="btn btn-ghost btn-sm" onClick={p.backToLive}>Back to live</button> : null}
        <button className="play-btn" onClick={live ? p.toggleLive : () => p.ondemand && p.playOnDemand(p.ondemand)}
          aria-label={p.playing ? "Pause" : live ? "Play the live station" : "Play"}>
          {p.loading ? <Spinner /> : p.playing ? <PauseIcon /> : <PlayIcon />}
        </button>
      </div>
      {p.message ? <p className="player-msg" role="status">{p.message}</p> : null}
    </section>
  );
}
