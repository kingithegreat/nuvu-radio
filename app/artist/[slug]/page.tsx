import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ShareButton } from "@/components/ShareButton";
import { SOCIAL_LABELS, SOCIALS } from "@/lib/profile";
import { Artwork } from "@/components/Artwork";
import { PlayTrackButton } from "@/components/player/PlayTrackButton";
import { mmss } from "@/components/player/format";
import { ExplicitBadge } from "@/components/ExplicitBadge";
import { TestBadge } from "@/components/TestBadge";
import { getRepo } from "@/lib/data/repo";
import { toPublic } from "@/lib/now-playing";
import { getViewer } from "@/lib/session";
import { isPublicTrack } from "@/lib/visibility";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const a = await (await getRepo()).getArtistBySlug((await params).slug, null);
  if (!a?.published) return { title: "Not found · Nuvu Radio", robots: { index: false } };
  const description = a.bio?.slice(0, 160) || `${a.name} on Nuvu Radio, the free live station for independent artists.`;
  return { title: `${a.name} · Nuvu Radio`, description, alternates: { canonical: `/artist/${a.slug}` },
    openGraph: { title: a.name, description, type: "profile", url: `/artist/${a.slug}`, siteName: "Nuvu Radio" }, twitter: { card: "summary_large_image", title: a.name, description } };
}

export default async function ArtistPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const viewer = await getViewer();
  const repo = await getRepo();
  const artist = await repo.getArtistBySlug(slug, viewer);
  if (!artist) notFound(); // unpublished artists (e.g. Longwhite420 placeholder) are 404 for the public
  const tracks = await repo.listArtistTracks(artist.id, viewer);
  return (
    <main className="container">
      {!artist.published ? <p className="draft-banner" role="note"><strong>Hidden artist (admin-only view).</strong> Unpublished until consent and the artist licence are confirmed. The public gets a 404 here.</p> : null}
      <header className="artist-head">
        <Artwork seed={artist.id} label={artist.name} size="lg" src={artist.artwork_url} />
        <div className="stack-sm">
          <p className="eyebrow muted">Artist</p>
          <h1 className="page-title">{artist.emoji ? `${artist.emoji} ` : ""}{artist.name}</h1>
          {artist.bio ? <p className="muted">{artist.bio}</p> : null}
          {Object.keys(artist.socials ?? {}).length ? (
            <ul className="social-links" aria-label={`${artist.name} links`}>
              {SOCIALS.filter((k) => artist.socials?.[k]).map((k) => (
                <li key={k}><a href={artist.socials[k]} rel="noopener noreferrer nofollow" target="_blank">{SOCIAL_LABELS[k]}</a></li>
              ))}
            </ul>
          ) : null}
          {artist.published ? <ShareButton path={`/artist/${artist.slug}`} title={`${artist.name} on Nuvu Radio`} /> : null}
        </div>
      </header>
      <section aria-labelledby="tracks">
        <h2 id="tracks" className="section-title">Tracks</h2>
        {tracks.length === 0 ? <div className="empty card"><p className="empty-title">No tracks on air yet</p><p className="muted">New uploads appear here once they&apos;re approved.</p></div> : (
          <ul className="list">
            {tracks.map((t) => {
              const pub = isPublicTrack(t, artist);
              return (
                <li key={t.id} id={`t-${t.id}`} className="list-row">
                  {pub ? <PlayTrackButton track={toPublic({ ...t, artist: { id: artist.id, name: artist.name, slug: artist.slug, published: artist.published, artwork_url: artist.artwork_url, emoji: artist.emoji ?? null } })} /> : <span className="icon-btn icon-btn-off" aria-hidden="true">·</span>}
                  <span className="queue-meta">
                    <span className="queue-title-row">{pub ? <a className="queue-title track-link" href={`/track/${t.id}`}>{t.title}</a> : <span className="queue-title">{t.title}</span>}{t.explicit ? <ExplicitBadge /> : null}</span>
                    <span className="muted small">{t.genre}{t.duration_s ? ` · ${mmss(Number(t.duration_s))}` : ""}</span>
                  </span>
                  {t.is_test_audio ? <TestBadge /> : null}
                  {t.status !== "approved" || t.takedown_at ? <span className={`badge badge-${t.status}`}>{t.takedown_at ? "Taken down" : t.status}</span> : null}
                </li>
              );
            })}
          </ul>
        )}
        <p className="muted small">On-demand plays stream HLS where your browser supports it, with an MP3 fallback.</p>
      </section>
    </main>
  );
}
