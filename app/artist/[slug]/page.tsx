import { notFound } from "next/navigation";
import { Artwork } from "@/components/Artwork";
import { PlayTrackButton } from "@/components/player/PlayTrackButton";
import { mmss } from "@/components/player/format";
import { TestBadge } from "@/components/TestBadge";
import { getRepo } from "@/lib/data/repo";
import { toPublic } from "@/lib/now-playing";
import { getViewer } from "@/lib/session";
import { isPublicTrack } from "@/lib/visibility";

export const dynamic = "force-dynamic";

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
        <Artwork seed={artist.id} label={artist.name} size="lg" />
        <div>
          <p className="eyebrow muted">Artist</p>
          <h1 className="page-title">{artist.name}</h1>
          {artist.bio ? <p className="muted">{artist.bio}</p> : null}
        </div>
      </header>
      <section aria-labelledby="tracks">
        <h2 id="tracks" className="section-title">Tracks</h2>
        {tracks.length === 0 ? <p className="muted">No tracks on air yet.</p> : (
          <ul className="list">
            {tracks.map((t) => {
              const pub = isPublicTrack(t, artist);
              return (
                <li key={t.id} id={`t-${t.id}`} className="list-row">
                  {pub ? <PlayTrackButton track={toPublic({ ...t, artist: { id: artist.id, name: artist.name, slug: artist.slug, published: artist.published } })} /> : <span className="icon-btn icon-btn-off" aria-hidden="true">·</span>}
                  <span className="queue-meta">
                    <span className="queue-title">{t.title}</span>
                    <span className="muted small">{t.genre}{t.duration_s ? ` · ${mmss(Number(t.duration_s))}` : ""}</span>
                  </span>
                  {t.is_test_audio ? <TestBadge /> : null}
                  {t.status !== "approved" || t.takedown_at ? <span className={`badge badge-${t.status}`}>{t.takedown_at ? "Taken down" : t.status}</span> : null}
                </li>
              );
            })}
          </ul>
        )}
        <p className="muted small">On-demand plays stream a progressive MP3 (HLS is planned for a later phase).</p>
      </section>
    </main>
  );
}
