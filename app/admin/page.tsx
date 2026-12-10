import { redirect } from "next/navigation";
import { AdminExtras } from "@/components/AdminExtras";
import { AdminPanel } from "@/components/AdminPanel";
import { getRepo } from "@/lib/data/repo";
import { getNowPlaying } from "@/lib/now-playing";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin · Nuvu Radio" };

export default async function Admin() {
  const viewer = await getViewer();
  if (!viewer) redirect("/signin?next=/admin");
  if (viewer.role !== "admin") return <main className="container"><h1 className="page-title">Admins only</h1></main>;
  const repo = await getRepo();
  const [data, np, summaries, td] = await Promise.all([repo.listAdminTracks(viewer), getNowPlaying(repo), repo.listSummaries(viewer), repo.listTakedowns(viewer)]);
  return (
    <main className="container">
      <h1 className="page-title">Review queue</h1>
      <p className="muted">The auditor only recommends. Nothing reaches rotation without your click. If the auditor is off, uploads simply wait here and the station keeps playing.</p>
      <AdminPanel pending={data.pending} live={data.live} hiddenArtists={data.hiddenArtists.map((a) => ({ id: a.id, name: a.name, slug: a.slug, bio: a.bio }))} upcoming={np.next} />
      <AdminExtras summaries={summaries} requests={td.requests} outbox={td.outbox} />
    </main>
  );
}
