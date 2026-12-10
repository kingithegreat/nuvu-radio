import Link from "next/link";
import { redirect } from "next/navigation";
import { getRepo } from "@/lib/data/repo";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "My tracks · Nuvu Radio" };

export default async function Me() {
  const viewer = await getViewer();
  if (!viewer) redirect("/signin?next=/me");
  const tracks = await (await getRepo()).listMyTracks(viewer);
  return (
    <main className="container narrow">
      <h1 className="page-title">My tracks</h1>
      <p className="muted">Signed in as {viewer.displayName} ({viewer.role}). <Link href="/signin">Switch account</Link></p>
      <nav aria-label="My account" className="chip-row">
        <Link href="/me/profile" className="nav-chip">Edit profile</Link>
        <Link href="/me/stats" className="nav-chip">Plays</Link>
        <Link href="/upload" className="nav-chip">Upload</Link>
      </nav>
      {tracks.length === 0 ? <p className="muted">No uploads yet. <Link href="/upload">Upload your first track</Link>.</p> : (
        <ul className="list">
          {tracks.map((t) => (
            <li key={t.id} className="list-row">
              <span className="queue-meta">
                <span className="queue-title">{t.title}</span>
                <span className="muted small">{t.genre} · uploaded {new Date(t.created_at).toLocaleDateString("en-NZ")}{t.rejection_reason ? ` · ${t.rejection_reason}` : ""}</span>
              </span>
              <span className={`badge badge-${t.status}`}>{t.takedown_at ? "taken down" : t.status}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
