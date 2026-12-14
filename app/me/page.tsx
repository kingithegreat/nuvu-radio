import Link from "next/link";
import { redirect } from "next/navigation";
import { DeleteAccount, SignOutButton } from "@/components/AccountActions";
import { Artwork } from "@/components/Artwork";
import { ExplicitBadge } from "@/components/ExplicitBadge";
import { signInHref } from "@/lib/auth";
import { getRepo } from "@/lib/data/repo";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "My account · Nuvu Radio", robots: { index: false } };

const STATUS_LABEL = { pending: "Waiting for review", approved: "On air", rejected: "Not approved" } as const;

export default async function Me() {
  const viewer = await getViewer();
  if (!viewer) redirect(signInHref("/me"));
  const repo = await getRepo();
  const [tracks, artist] = await Promise.all([repo.listMyTracks(viewer), repo.getMyArtist(viewer)]);
  const count = (s: string) => tracks.filter((t) => (s === "rejected" ? t.status === "rejected" || t.takedown_at : t.status === s && !t.takedown_at)).length;
  return (
    <main className="container narrow account">
      <h1 className="page-title">My account</h1>
      <section className="card account-head" aria-label="Profile">
        <Artwork seed={artist?.id ?? viewer.id} label={artist?.name ?? viewer.displayName} size="lg" src={artist?.artwork_url ?? null} />
        <div className="account-id">
          <p className="account-name">{artist?.name ?? viewer.displayName}</p>
          <p className="muted small break">{viewer.email ?? "Demo account"} · <span className="badge">{viewer.role}</span></p>
          <div className="chip-row">
            {artist ? <Link href="/me/profile" className="btn btn-ghost btn-sm">Edit profile</Link> : null}
            {artist?.published ? <Link href={`/artist/${artist.slug}`} className="btn btn-ghost btn-sm">View my page</Link> : null}
            {artist ? <Link href="/me/stats" className="btn btn-ghost btn-sm">Plays</Link> : null}
            <SignOutButton className="btn btn-ghost btn-sm" />
          </div>
        </div>
      </section>

      {!artist ? (
        <section className="card cta-card stack" aria-labelledby="setup-h">
          <h2 id="setup-h" className="section-title">Make music? Set up your artist profile</h2>
          <p className="muted">Pick your artist name, add artwork, a short bio and your links. It takes a minute, then you can upload.</p>
          <Link href="/onboarding?next=/upload" className="btn btn-primary">Set up my artist profile</Link>
        </section>
      ) : null}

      <section aria-labelledby="uploads-h">
        <div className="row-between">
          <h2 id="uploads-h" className="section-title">My uploads</h2>
          {artist ? <Link href="/upload" className="btn btn-accent btn-sm">Upload a track</Link> : null}
        </div>
        {tracks.length ? (
          <ul className="status-summary" aria-label="Upload status">
            <li><strong>{count("pending")}</strong> waiting</li>
            <li><strong>{count("approved")}</strong> on air</li>
            <li><strong>{count("rejected")}</strong> not approved</li>
          </ul>
        ) : null}
        {tracks.length === 0 ? (
          <div className="empty card">
            <p className="empty-title">No uploads yet</p>
            <p className="muted">Your tracks show up here with their review status. Every upload is checked before it plays.</p>
            {artist ? <Link href="/upload" className="btn btn-primary">Upload your first track</Link> : null}
          </div>
        ) : (
          <ul className="list">
            {tracks.map((t) => {
              const status = t.takedown_at ? "rejected" : t.status;
              return (
                <li key={t.id} className="list-row">
                  <Artwork seed={t.id} label={t.title} size="sm" />
                  <span className="queue-meta">
                    <span className="queue-title">{t.title} {t.explicit ? <ExplicitBadge /> : null}</span>
                    <span className="muted small">{t.genre} · uploaded {new Date(t.created_at).toLocaleDateString("en-NZ", { day: "numeric", month: "short", year: "numeric" })}</span>
                    {t.rejection_reason ? <span className="small reason">Reason: {t.rejection_reason}</span> : null}
                  </span>
                  <span className={`badge badge-${status}`}>{t.takedown_at ? "Taken down" : STATUS_LABEL[t.status]}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <DeleteAccount trackCount={tracks.length} />
    </main>
  );
}
