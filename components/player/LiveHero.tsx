"use client";
import Link from "next/link";
import { Artwork } from "../Artwork";
import { TestBadge } from "../TestBadge";
import { mmss } from "./format";
import { PauseIcon, PlayIcon, Spinner } from "./Icons";
import { usePlayer } from "./PlayerProvider";

export function LiveHero() {
  const p = usePlayer();
  const cur = p.np?.current ?? null;
  const livePlaying = p.mode === "live" && p.playing;
  const pos = p.mode === "live" ? p.position : cur ? Math.max(0, (p.serverNow() - cur.started_at) / 1000) : 0;
  const pct = cur ? Math.min(100, (pos / cur.duration_s) * 100) : 0;
  return (
    <section className="hero card" aria-labelledby="on-air" data-track-id={cur?.id ?? ""} data-offset={pos.toFixed(1)}>
      <div className="hero-art">
        <div className={`eq${livePlaying ? " eq-on" : ""}`} aria-hidden="true"><i /><i /><i /><i /><i /></div>
        {cur ? <Artwork seed={cur.id} label={cur.title} size="xl" spinning={livePlaying} /> : <span className="art art-xl" aria-hidden="true" />}
      </div>
      <div className="hero-body">
        <p className="eyebrow"><span className="live-pill"><span className="live-dot" />On air</span> <span id="on-air" className="muted">Nuvu Radio · everyone hears this now</span></p>
        <h1 className="hero-title">{cur ? cur.title : "Station warming up"}</h1>
        {cur ? (
          <p className="hero-artist">
            <Link href={`/artist/${cur.artist.slug}`}>{cur.artist.name}</Link>
            {cur.genre ? <span className="chip">{cur.genre}</span> : null}
            {cur.is_test_audio ? <TestBadge /> : null}
          </p>
        ) : <p className="muted">The next track starts in a moment.</p>}
        <div className="hero-progress" role="progressbar" aria-label="Track progress" aria-valuemin={0} aria-valuemax={Math.round(cur?.duration_s ?? 0)} aria-valuenow={Math.round(pos)}>
          <span style={{ width: `${pct}%` }} />
        </div>
        <p className="hero-times muted small"><span suppressHydrationWarning>{mmss(pos)}</span><span>{cur ? mmss(cur.duration_s) : "0:00"}</span></p>
        <button className="btn btn-primary btn-lg" onClick={p.toggleLive}>
          {p.loading && p.mode === "live" ? <Spinner /> : livePlaying ? <PauseIcon /> : <PlayIcon />}
          {livePlaying ? "Pause" : "Tune in live"}
        </button>
        {p.np?.station.looping ? <p className="muted small">Replaying the last schedule until the next build.</p> : null}
      </div>
    </section>
  );
}
