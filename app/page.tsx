import Link from "next/link";
import { Artwork } from "@/components/Artwork";
import { LiveHero } from "@/components/player/LiveHero";
import { UpNext } from "@/components/player/UpNext";
import { SearchForm } from "@/components/SearchForm";
import { getRepo } from "@/lib/data/repo";

export const dynamic = "force-dynamic";

export default async function Home() {
  const artists = await (await getRepo()).listPublicArtists();
  return (
    <main className="container home">
      <div className="home-grid">
        <LiveHero />
        <UpNext />
      </div>
      <section className="card search-card" aria-labelledby="find">
        <h2 id="find" className="section-title">Find an artist or a song</h2>
        <SearchForm />
      </section>
      <section aria-labelledby="artists">
        <h2 id="artists" className="section-title">Artists on Nuvu</h2>
        {artists.length === 0 ? (
          <div className="card">
            <p className="muted">Our first wave of independent artists is going live soon. Want to be one of the first on air? <Link href="/upload">Upload your track</Link>.</p>
          </div>
        ) : (
          <ul className="artist-grid">
            {artists.map((a) => (
              <li key={a.id}>
                <Link href={`/artist/${a.slug}`} className="artist-card">
                  <Artwork seed={a.id} label={a.name} size="md" src={a.artwork_url} />
                  <span className="artist-card-name">{a.emoji ? `${a.emoji} ` : ""}{a.name}</span>
                  <span className="muted small">{a.track_count} track{a.track_count === 1 ? "" : "s"}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="cta card" aria-labelledby="upload-cta">
        <div>
          <h2 id="upload-cta" className="section-title">Make music? Get on air.</h2>
          <p className="muted">Upload an MP3 for free. You keep ownership; we review every track before it plays.</p>
        </div>
        <Link href="/upload" className="btn btn-accent">Upload a track</Link>
      </section>
    </main>
  );
}
