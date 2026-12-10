import Link from "next/link";
import { redirect } from "next/navigation";
import { getRepo } from "@/lib/data/repo";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Stats · Nuvu Radio" };

export default async function Stats() {
  const viewer = await getViewer();
  if (!viewer) redirect("/signin?next=/me/stats");
  const { artist, rows } = await (await getRepo()).myStats(viewer);
  const sum = (k: "plays_7d" | "plays_30d" | "plays_total") => rows.reduce((a, r) => a + r[k], 0);
  return (
    <main className="container narrow">
      <h1 className="page-title">Your plays</h1>
      <p className="muted">Anonymous counts: no names, emails or IP addresses. The same device replaying a track within 10 minutes counts once.</p>
      {!artist ? <p className="muted">No artist profile yet. <Link href="/upload">Upload a track</Link>.</p> : (
        <>
          <dl className="stat-cards">
            <div className="card"><dt>Last 7 days</dt><dd data-stat="7d">{sum("plays_7d")}</dd></div>
            <div className="card"><dt>Last 30 days</dt><dd data-stat="30d">{sum("plays_30d")}</dd></div>
            <div className="card"><dt>All time</dt><dd data-stat="total">{sum("plays_total")}</dd></div>
          </dl>
          <div className="table-wrap">
            <table className="stats-table">
              <caption className="sr-only">Plays per track</caption>
              <thead><tr><th scope="col">Track</th><th scope="col">7 days</th><th scope="col">30 days</th><th scope="col">All time</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.track_id}><th scope="row">{r.title}{r.status !== "approved" ? <span className={`badge badge-${r.status}`}>{r.status}</span> : null}</th><td>{r.plays_7d}</td><td>{r.plays_30d}</td><td>{r.plays_total}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}
