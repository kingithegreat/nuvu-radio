"use client";
import Link from "next/link";
import { Artwork } from "../Artwork";
import { ExplicitBadge } from "../ExplicitBadge";
import { mmss } from "./format";
import { usePlayer } from "./PlayerProvider";

export function UpNext() {
  const p = usePlayer();
  const next = p.np?.next ?? [];
  const now = p.serverNow();
  return (
    <section className="card upnext" aria-labelledby="up-next">
      <h2 id="up-next" className="section-title">Up next</h2>
      {next.length === 0 ? <p className="muted empty-inline">{!p.np ? "Loading the schedule…" : p.np.current ? "The schedule is being built. The station keeps playing the last one meanwhile." : <>Nothing queued yet. Approved tracks land here first. <Link href="/upload">Got a track?</Link></>}</p> : (
        <ol className="queue">
          {next.map((t, i) => (
            <li key={`${t.id}-${t.starts_at}`} className="queue-item">
              <span className="queue-num" aria-hidden="true">{i + 1}</span>
              <Artwork seed={t.id} label={t.title} size="sm" src={t.artwork_url} />
              <span className="queue-meta">
                <span className="queue-title-row"><span className="truncate queue-title">{t.title}</span>{t.explicit ? <ExplicitBadge /> : null}</span>
                <span className="truncate muted small"><Link href={`/artist/${t.artist.slug}`}>{t.artist.name}</Link>{t.genre ? ` · ${t.genre}` : ""}</span>
              </span>
              <span className="queue-time small" suppressHydrationWarning>{t.starts_at > now ? `in ${mmss((t.starts_at - now) / 1000)}` : "now"}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
