"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Artwork } from "../Artwork";
import { ExplicitBadge } from "../ExplicitBadge";
import { mmss } from "./format";
import { PauseIcon, PlayIcon, Spinner } from "./Icons";
import { usePlayer, type PlayStatus } from "./PlayerProvider";

export const STATUS_TEXT: Partial<Record<PlayStatus, string>> = { connecting: "Tuning in…", buffering: "Buffering…", reconnecting: "Reconnecting…", offline: "Offline" };

export function PlayerBar() {
  const p = usePlayer();
  const [open, setOpen] = useState(false);
  const live = p.mode === "live";
  const track = live ? p.np?.current ?? null : p.ondemand;
  const duration = track?.duration_s ?? 0;
  const pct = duration ? Math.min(100, (p.position / duration) * 100) : 0;
  const busy = p.loading || p.status === "connecting" || p.status === "reconnecting";
  const statusText = STATUS_TEXT[p.status];
  const onPlay = live ? p.toggleLive : () => p.ondemand && p.playOnDemand(p.ondemand);
  return (
    <>
      <section className={`player-bar${p.playing ? " is-playing" : ""}`} aria-label="Player">
        <div className="player-progress" style={{ width: `${pct}%` }} />
        <div className="container player-row">
          <button className="player-open" onClick={() => setOpen(true)} aria-label="Open now playing" aria-haspopup="dialog">
            {track ? <Artwork seed={track.id} label={track.title} size="sm" src={track.artwork_url} /> : <span className="art art-sm" aria-hidden="true" />}
          </button>
          <div className="player-meta">
            <p className="player-title">
              {live ? <LivePill on={p.playing} /> : <span className="badge">On demand</span>}
              <span className="truncate">{track ? track.title : p.np && p.np.next.length === 0 ? "Warming up · first tracks soon" : "Station warming up"}</span>
              {track?.explicit ? <ExplicitBadge /> : null}
            </p>
            <p className="player-sub truncate">
              {statusText ? <span className="player-status" role="status">{statusText}</span> : track ? <Link href={`/artist/${track.artist.slug}`}>{track.artist.name}</Link> : "Nuvu Radio"}
              {track && !statusText ? <span className="muted"> · <span className="tabular">{mmss(p.position)} / {mmss(duration)}</span></span> : null}
            </p>
          </div>
          {!live ? <button className="btn btn-ghost btn-sm back-live" onClick={p.backToLive}><span className="live-dot" aria-hidden="true" />Live</button> : null}
          <button className="play-btn" onClick={onPlay} aria-label={p.playing ? "Pause" : live ? "Play the live station" : "Play"} aria-busy={busy || undefined}>
            {busy ? <Spinner /> : p.playing ? <PauseIcon /> : <PlayIcon />}
          </button>
        </div>
        {p.message ? <p className="player-msg" role="status">{p.message}</p> : null}
      </section>
      <NowPlayingSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function LivePill({ on }: { on: boolean }) {
  return <span className={`live-pill${on ? "" : " live-pill-idle"}`}><span className="live-dot" aria-hidden="true" />Live</span>;
}

/** Full-screen "now playing" on phones (and a centred card on desktop): big artwork, track, artist, progress, play. */
function NowPlayingSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const p = usePlayer();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  const live = p.mode === "live";
  const track = live ? p.np?.current ?? null : p.ondemand;
  const duration = track?.duration_s ?? 0;
  const pct = duration ? Math.min(100, (p.position / duration) * 100) : 0;
  const next = live ? p.np?.next?.[0] : null;
  const busy = p.loading || p.status === "connecting" || p.status === "reconnecting";
  return (
    <dialog ref={ref} className="sheet" aria-label="Now playing" onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="sheet-inner">
        <div className="sheet-top">
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close now playing">Close</button>
          {live ? <LivePill on={p.playing} /> : <span className="badge">On demand</span>}
        </div>
        <div className="sheet-art">{track ? <Artwork seed={track.id} label={track.title} size="xl" src={track.artwork_url} spinning={p.playing && live} /> : <span className="art art-xl" aria-hidden="true" />}</div>
        <h2 className="sheet-title">{track?.title ?? "Station warming up"} {track?.explicit ? <ExplicitBadge size="md" /> : null}</h2>
        {track ? <p className="sheet-artist"><Link href={`/artist/${track.artist.slug}`} onClick={onClose}>{track.artist.name}</Link>{track.genre ? <span className="chip">{track.genre}</span> : null}</p> : null}
        <div className="hero-progress" role="progressbar" aria-label="Track progress" aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(p.position)}><span style={{ width: `${pct}%` }} /></div>
        <p className="hero-times muted small"><span className="tabular">{mmss(p.position)}</span><span>{STATUS_TEXT[p.status] ?? (live ? "Everyone hears this now" : "")}</span><span className="tabular">{mmss(duration)}</span></p>
        <button className="play-btn play-btn-xl" onClick={live ? p.toggleLive : () => p.ondemand && p.playOnDemand(p.ondemand)} aria-label={p.playing ? "Pause" : "Play"} aria-busy={busy || undefined}>
          {busy ? <Spinner /> : p.playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        {!live ? <button className="btn btn-ghost" onClick={p.backToLive}>Back to live</button> : null}
        {next ? <p className="muted small sheet-next">Up next: <strong>{next.title}</strong> · {next.artist.name}</p> : null}
      </div>
    </dialog>
  );
}
