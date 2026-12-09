import Link from "next/link";
import { Artwork } from "@/components/Artwork";
import { SearchForm } from "@/components/SearchForm";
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
              <li key={h.id}><Link className="list-row" href={`/artist/${h.artist_slug}#t-${h.id}`}><Artwork seed={h.id} label={h.title} size="sm" /><span className="queue-meta"><span className="queue-title">{h.title}</span><span className="muted small">{h.subtitle}</span></span></Link></li>
            ))}
          </ul>
        </section>
      ) : null}
      {q && !hits.length ? <p className="muted">Nothing yet. Check the spelling or try a genre like “lo-fi”.</p> : null}
    </main>
  );
}
