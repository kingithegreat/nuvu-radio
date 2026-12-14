import Link from "next/link";
import { Artwork } from "@/components/Artwork";
import { ExplicitBadge } from "@/components/ExplicitBadge";
import { SearchForm } from "@/components/SearchForm";
import { GENRES } from "@/lib/config";
import { getRepo } from "@/lib/data/repo";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Search · Nuvu Radio" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = ((await searchParams).q ?? "").slice(0, 80);
  const hits = q ? await (await getRepo()).search(q, await getViewer()) : [];
  const artists = hits.filter((h) => h.kind === "artist");
  const tracks = hits.filter((h) => h.kind === "track");
  return (
    <main className="container">
      <h1 className="page-title">Search</h1>
      <SearchForm defaultValue={q} />
      {q ? <p className="muted" role="status">{hits.length} result{hits.length === 1 ? "" : "s"} for “{q}”</p> : null}
      {artists.length ? (
        <section aria-labelledby="r-artists">
          <h2 id="r-artists" className="section-title">Artists</h2>
          <ul className="list">
            {artists.map((h) => (
              <li key={h.id}><Link className="list-row" href={`/artist/${h.artist_slug}`}><Artwork seed={h.id} label={h.title} size="sm" /><span className="queue-meta"><span className="queue-title">{h.title}</span><span className="muted small truncate">{h.subtitle}</span></span></Link></li>
            ))}
          </ul>
        </section>
      ) : null}
      {tracks.length ? (
        <section aria-labelledby="r-tracks">
          <h2 id="r-tracks" className="section-title">Tracks</h2>
          <ul className="list">
            {tracks.map((h) => (
              <li key={h.id}><Link className="list-row" href={`/artist/${h.artist_slug}#t-${h.id}`}><Artwork seed={h.id} label={h.title} size="sm" /><span className="queue-meta"><span className="queue-title-row"><span className="queue-title">{h.title}</span>{h.explicit ? <ExplicitBadge /> : null}</span><span className="muted small truncate">{h.subtitle}</span></span></Link></li>
            ))}
          </ul>
        </section>
      ) : null}
      {q && !hits.length ? <div className="empty card"><p className="empty-title">No matches for “{q}”</p><p className="muted">Check the spelling or try a genre.</p></div> : null}
      {!q || !hits.length ? (
        <nav aria-label="Browse by genre" className="genre-row">
          {GENRES.filter((g) => g !== "Other").map((g) => <Link key={g} className="chip chip-link" href={`/search?q=${encodeURIComponent(g)}`}>{g}</Link>)}
        </nav>
      ) : null}
    </main>
  );
}
