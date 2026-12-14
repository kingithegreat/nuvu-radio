"use client";
import Link from "next/link";
import { genreTheme } from "@/lib/genre-theme";
import { ExplicitBadge } from "../ExplicitBadge";
import { TestBadge } from "../TestBadge";
import { STATUS_TEXT } from "./PlayerBar";
import { mmss } from "./format";
import { PauseIcon, PlayIcon, Spinner } from "./Icons";
import { usePlayer } from "./PlayerProvider";
import { VinylRecord } from "./VinylRecord";

export function LiveHero() {
  const p = usePlayer();
  const cur = p.np?.current ?? null;
  const livePlaying = p.mode === "live" && p.playing;
  const pos = p.mode === "live" ? p.position : cur ? Math.max(0, (p.serverNow() - cur.started_at) / 1000) : 0;
  const pct = cur ? Math.min(100, (pos / cur.duration_s) * 100) : 0;
  const theme = genreTheme(cur?.genre);
  // Empty catalogue (fresh station): nothing on air and nothing queued. Invite artists instead of a dead play button.
  const empty = Boolean(p.np) && !cur && (p.np?.next.length ?? 0) === 0;
  if (empty) {
    return (
      <section className="hero card hero-empty" aria-labelledby="on-air">
        <div className="hero-art">
          <div className="eq" aria-hidden="true"><i /><i /><i /><i /><i /></div>
          <span className="art art-xl art-empty" aria-hidden="true" />
        </div>
        <div className="hero-body">
          <p className="eyebrow"><span className="live-pill live-pill-idle"><span className="live-dot" />Warming up</span> <span id="on-air" className="muted">Nuvu Radio</span></p>
          <h1 className="hero-title">The station is warming up</h1>
          <p className="hero-empty-copy">Our first independent artists are being reviewed right now. Upload your track and you could be one of the first voices on air.</p>
          <div className="chip-row">
            <Link href="/upload" className="btn btn-primary btn-lg">Upload your track</Link>
            <Link href="/licence" className="btn btn-ghost">How it works</Link>
          </div>
          <p className="muted small">Listening is always free. Check back soon, the first tracks go live as soon as they&apos;re approved.</p>
        </div>
      </section>
    );
  }
  return (
    <section
      className="hero card hero-themed"
      aria-labelledby="on-air"
      data-track-id={cur?.id ?? ""}
      data-offset={pos.toFixed(1)}
      style={{
        ["--v-primary" as string]: theme.primary,
        ["--v-secondary" as string]: theme.secondary,
        ["--v-accent" as string]: theme.accent,
        ["--v-font" as string]: theme.fontVar,
        ["--v-ls" as string]: theme.letterSpacing,
      }}
    >
      <div className="hero-art">
        <div className={`eq${livePlaying ? " eq-on" : ""}`} aria-hidden="true"><i /><i /><i /><i /><i /></div>
        <VinylRecord
          title={cur?.title ?? null}
          artistName={cur?.artist.name ?? null}
          genre={cur?.genre ?? null}
          artworkUrl={cur?.artist.artwork_url ?? null}
          trackArtworkUrl={cur?.artwork_url ?? null}
          style={cur?.vinyl ?? null}
          emoji={cur?.artist.emoji ?? null}
          spinning={livePlaying}
        />
      </div>
      <div className="hero-body">
        <p className="eyebrow"><span className="live-pill"><span className="live-dot" />On air</span> <span id="on-air" className="muted">Nuvu Radio · everyone hears this now</span>
          {p.np?.station.explicit_window ? <span className="chip chip-explicit" title="Explicit tracks can play until this slot ends">{p.np.station.explicit_window.label} · 18+</span> : null}</p>
        <h1 className="hero-title hero-title-genre">{cur ? cur.title : "Station warming up"}{cur?.explicit ? <> <ExplicitBadge size="md" /></> : null}</h1>
        {cur ? (
          <p className="hero-artist">
            {cur.artist.artwork_url ? <img className="hero-mini-avatar" src={cur.artist.artwork_url} alt="" /> : null}
            <Link href={`/artist/${cur.artist.slug}`}>
              {cur.artist.emoji ? `${cur.artist.emoji} ` : ""}{cur.artist.name}
            </Link>
            {cur.genre ? <span className="chip chip-genre">{cur.genre}</span> : null}
            {cur.is_test_audio ? <TestBadge /> : null}
          </p>
        ) : <p className="muted">{p.np ? "The next track starts in a moment." : "Tuning the station…"}</p>}
        <div className={`wave-bars${livePlaying ? " wave-bars-on" : ""}`} aria-hidden="true">
          <i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i />
        </div>
        <div className="hero-progress" role="progressbar" aria-label="Track progress" aria-valuemin={0} aria-valuemax={Math.round(cur?.duration_s ?? 0)} aria-valuenow={Math.round(pos)}>
          <span style={{ width: `${pct}%` }} />
        </div>
        <p className="hero-times muted small"><span suppressHydrationWarning>{mmss(pos)}</span><span>{cur ? mmss(cur.duration_s) : "0:00"}</span></p>
        <button className="btn btn-primary btn-lg" onClick={p.toggleLive} aria-busy={(p.mode === "live" && (p.loading || p.status === "reconnecting")) || undefined}>
          {p.mode === "live" && (p.loading || p.status === "connecting" || p.status === "reconnecting") ? <Spinner /> : livePlaying ? <PauseIcon /> : <PlayIcon />}
          {p.mode === "live" && STATUS_TEXT[p.status] ? STATUS_TEXT[p.status] : livePlaying ? "Pause" : "Tune in live"}
        </button>
        {p.np?.station.looping ? <p className="muted small">Replaying the last schedule until the next build.</p> : null}
      </div>
    </section>
  );
}
