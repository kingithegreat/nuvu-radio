import Link from "next/link";
import { redirect } from "next/navigation";
import { signInHref } from "@/lib/auth";
import { AdminExtras } from "@/components/AdminExtras";
import { AdminPanel } from "@/components/AdminPanel";
import { getRepo } from "@/lib/data/repo";
import { getNowPlaying } from "@/lib/now-playing";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin · Nuvu Radio", robots: { index: false } };

export default async function Admin() {
  const viewer = await getViewer();
  if (!viewer) redirect(signInHref("/admin"));
  // Server-side lock: no admin data is read for anyone else (every /api/admin route checks the role too, and RLS backs it up).
  if (viewer.role !== "admin") return (
    <main className="container narrow">
      <h1 className="page-title">Admins only</h1>
      <div className="card stack"><p className="muted">You&apos;re signed in as {viewer.displayName}, which isn&apos;t an admin account.</p>
        <div className="chip-row"><Link className="btn btn-primary" href="/">Back to the station</Link><Link className="btn btn-ghost" href="/me">My account</Link></div></div>
    </main>
  );
  const repo = await getRepo();
  const [data, np, summaries, td, windows] = await Promise.all([repo.listAdminTracks(viewer), getNowPlaying(repo), repo.listSummaries(viewer), repo.listTakedowns(viewer), repo.listExplicitWindows()]);
  return (
    <main className="container">
      <h1 className="page-title">Review queue</h1>
      <p className="muted">The auditor only recommends. Nothing reaches rotation without your click. If the auditor is off, uploads simply wait here and the station keeps playing.</p>
      <AdminPanel pending={data.pending} live={data.live} hiddenArtists={data.hiddenArtists.map((a) => ({ id: a.id, name: a.name, slug: a.slug, bio: a.bio }))} upcoming={np.next} windows={windows} />
      <AdminExtras summaries={summaries} requests={td.requests} outbox={td.outbox} />
    </main>
  );
}
