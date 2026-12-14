import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Artwork } from "@/components/Artwork";
import { PlayTrackButton } from "@/components/player/PlayTrackButton";
import { mmss } from "@/components/player/format";
import { ShareButton } from "@/components/ShareButton";
import { ExplicitBadge } from "@/components/ExplicitBadge";
import { TestBadge } from "@/components/TestBadge";
import { getRepo } from "@/lib/data/repo";
import { toPublic } from "@/lib/now-playing";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const t = await (await getRepo()).getPlayableTrack((await params).id, null, false);
  if (!t) return { title: "Not found · Nuvu Radio" };
  const title = `${t.title} by ${t.artist.name}`;
  const description = `Listen to ${t.title} by ${t.artist.name} on Nuvu Radio, the free live station for independent artists.`;
  return { title: `${title} · Nuvu Radio`, description, alternates: { canonical: `/track/${t.id}` },
    openGraph: { title, description, type: "music.song", url: `/track/${t.id}`, siteName: "Nuvu Radio" }, twitter: { card: "summary_large_image", title, description } };
}

/** NR-22: shareable track page. Public tracks only (pending, taken down or unpublished artists are 404). */
export default async function TrackPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await (await getRepo()).getPlayableTrack((await params).id, null, false);
  if (!t) notFound();
  const pub = toPublic(t);
  return (
    <main className="container narrow">
      <article className="track-hero card">
        <Artwork seed={t.id} label={t.title} size="xl" src={t.artwork_url} />
        <div className="stack">
          <p className="eyebrow muted">{t.genre ?? "Track"}{t.duration_s ? ` · ${mmss(Number(t.duration_s))}` : ""}</p>
          <h1 className="page-title">{t.title}{t.explicit ? <> <ExplicitBadge size="md" /></> : null}</h1>
          <p><Link href={`/artist/${t.artist.slug}`}>{t.artist.name}</Link></p>
          {t.is_test_audio ? <TestBadge /> : null}
          {t.explicit ? <p className="muted small">Explicit. Plays on demand after a quick 18+ check, and on the live station only in explicit-friendly slots.</p> : null}
          <div className="chip-row">
            <PlayTrackButton track={pub} />
            <ShareButton path={`/track/${t.id}`} title={`${t.title} by ${t.artist.name}`} />
          </div>
        </div>
      </article>
    </main>
  );
}
