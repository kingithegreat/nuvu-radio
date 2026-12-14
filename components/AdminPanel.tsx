"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { describeWindow, type ExplicitWindow } from "@/lib/explicit";
import type { PendingItem, PublicTrack, TrackWithArtist } from "@/lib/types";
import { ExplicitBadge } from "./ExplicitBadge";

function VerdictView({ item }: { item: PendingItem }) {
  const v = item.verdicts.find((x) => x.source === "auditor");
  if (!v) return <p className="muted small">Auditor hasn&apos;t run yet. The upload waits safely in this queue.</p>;
  const fp = v.fingerprint as { fingerprint_sha256?: string; acoustid_lookup?: string; error?: string } | null;
  return (
    <div className="verdict">
      <span className={`badge badge-v-${v.verdict}`}>Auditor: {v.verdict}</span>
      <dl className="metrics">
        <div><dt>Loudness</dt><dd>{v.loudness_lufs ?? "n/a"} LUFS</dd></div>
        <div><dt>Peak</dt><dd>{v.peak_db ?? "n/a"} dBFS</dd></div>
        <div><dt>Silence</dt><dd>{v.silence_s ?? "n/a"} s</dd></div>
        <div><dt>Decode</dt><dd>{v.decode_ok ? "ok" : "failed"}</dd></div>
        <div><dt>Fingerprint</dt><dd>{fp?.fingerprint_sha256 ? fp.fingerprint_sha256.slice(0, 10) + "…" : fp?.error ?? "n/a"} (AcoustID {fp?.acoustid_lookup ?? "off"})</dd></div>
      </dl>
      <ul className="small">{v.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      {v.tags.length ? <p className="small muted">Tags: {v.tags.join(", ")}</p> : null}
    </div>
  );
}

export function AdminPanel({ pending, live, hiddenArtists, upcoming, windows }: { pending: PendingItem[]; live: TrackWithArtist[]; hiddenArtists: { id: string; name: string; slug: string; bio: string | null }[]; upcoming: (PublicTrack & { starts_at: number })[]; windows: ExplicitWindow[] }) {
  const router = useRouter();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [hours, setHours] = useState(6);
  const [norepeat, setNorepeat] = useState(4);
  const [win, setWin] = useState({ label: "After Dark", start: "21:00", end: "05:00" });
  async function addWindow(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/explicit-windows", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(win) });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? "Explicit-friendly slot added. Rebuild the schedule to use it." : data.error ?? "Couldn't add that slot");
    router.refresh();
  }
  async function removeWindow(id: string) {
    const res = await fetch(`/api/admin/explicit-windows/${id}`, { method: "DELETE" });
    setMsg(res.ok ? "Slot removed. Explicit tracks scheduled in it were taken off the schedule." : (await res.json().catch(() => ({}))).error ?? "Couldn't remove it");
    router.refresh();
  }

  async function act(id: string, action: "approve" | "reject" | "takedown" | "mark-explicit" | "mark-clean") {
    const res = await fetch(`/api/admin/tracks/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, reason: reasons[id] ?? "" }) });
    const data = await res.json();
    setMsg(res.ok ? `Track ${action === "approve" ? "approved — build the schedule to put it on air" : action === "reject" ? "rejected" : action === "mark-explicit" ? "marked explicit: it now only airs in explicit-friendly slots" : action === "mark-clean" ? "marked clean" : "taken down and removed from the schedule"}.` : data.error);
    router.refresh();
  }
  async function build() {
    const res = await fetch("/api/admin/schedule", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hours, noRepeatWithin: norepeat }) });
    const data = await res.json();
    setMsg(res.ok ? `Schedule built: ${data.slots} slots from ${data.tracks} approved tracks, ${new Date(data.starts_at).toLocaleTimeString("en-NZ")} → ${new Date(data.ends_at).toLocaleTimeString("en-NZ")}.` : data.error);
    router.refresh();
  }

  return (
    <div className="admin stack">
      {msg ? <p className="toast" role="status">{msg}</p> : null}
      <section aria-labelledby="pending-h">
        <h2 id="pending-h" className="section-title">Pending review ({pending.length})</h2>
        {pending.length === 0 ? <p className="muted">Queue is empty.</p> : pending.map((t) => (
          <article key={t.id} className="card admin-item" data-track-id={t.id}>
            <header>
              <h3>{t.title} {t.explicit ? <ExplicitBadge /> : null}</h3>
              <p className="muted small">{t.artist.name} · {t.genre} · AI-made: {t.ai_made ? "yes" : "no"}{t.ai_made ? ` · Suno/Udio paid plan: ${t.suno_paid_plan === null ? "not Suno/Udio" : t.suno_paid_plan ? "yes" : "no"}` : ""}</p>
            </header>
            <audio controls preload="none" src={`/api/audio/${t.id}?preview=1`} aria-label={`Preview ${t.title}`} />
            <div className="verdict">
              <span className={`badge ${t.rights_proof_note ? "badge-approved" : "badge-pending"}`}>
                Proof of rights: {t.rights_proof_type ?? "not provided"}
              </span>
              {t.rights_proof_note ? (
                <p className="small" style={{ marginTop: "8px" }}>{t.rights_proof_note}</p>
              ) : (
                <p className="field-warn small" style={{ marginTop: "8px" }}>No written proof of rights attached — verify with the artist before approving.</p>
              )}
              {t.rights_proof_url ? (
                <p className="small"><a href={t.rights_proof_url} target="_blank" rel="noopener noreferrer nofollow">Open proof link ↗</a></p>
              ) : null}
              {t.rights_signature ? (
                <p className="muted small">Signed by: <strong>{t.rights_signature}</strong></p>
              ) : null}
            </div>
            <VerdictView item={t} />
            <label className="sr-only" htmlFor={`r-${t.id}`}>Reason</label>
            <input id={`r-${t.id}`} placeholder="Reason (required to reject)" value={reasons[t.id] ?? ""} onChange={(e) => setReasons({ ...reasons, [t.id]: e.target.value })} />
            <div className="row">
              <button className="btn btn-accent" onClick={() => act(t.id, "approve")}>Approve</button>
              <button className="btn btn-ghost" onClick={() => act(t.id, "reject")} disabled={!reasons[t.id]?.trim()}>Reject</button>
              <button className="btn btn-ghost" onClick={() => act(t.id, t.explicit ? "mark-clean" : "mark-explicit")}>{t.explicit ? "Mark clean" : "Mark explicit"}</button>
            </div>
          </article>
        ))}
      </section>

      <section className="card" aria-labelledby="sched-h">
        <h2 id="sched-h" className="section-title">Schedule builder</h2>
        <p className="muted small">Balances genres and never repeats a track within N slots. Starts after the current track so nobody gets cut off.</p>
        <div className="row">
          <label>Hours <input type="number" min={1} max={12} value={hours} onChange={(e) => setHours(Number(e.target.value))} /></label>
          <label>No repeat within <input type="number" min={1} max={20} value={norepeat} onChange={(e) => setNorepeat(Number(e.target.value))} /></label>
          <button className="btn btn-primary" onClick={build}>Build schedule</button>
        </div>
        <h3 className="small muted">Next on air</h3>
        <ol className="small">{upcoming.map((u) => <li key={`${u.id}-${u.starts_at}`}>{new Date(u.starts_at).toLocaleTimeString("en-NZ")} · {u.title} {u.explicit ? <ExplicitBadge /> : null} · {u.artist.name}</li>)}</ol>
      </section>

      <section className="card" aria-labelledby="explicit-h">
        <h2 id="explicit-h" className="section-title">Explicit-friendly slots</h2>
        <p className="muted small">Explicit tracks only air inside these daily time slots (NZ time), behind an 18+ check. Outside them the station is clean, and the schedule builder never puts an explicit track there.</p>
        {windows.length === 0 ? <p className="muted">No explicit-friendly slots yet, so explicit tracks won&apos;t air on the live station.</p> : (
          <ul className="list">{windows.map((w) => (
            <li key={w.id} className="list-row"><span className="queue-meta"><span className="queue-title">{w.label}</span><span className="muted small">{describeWindow(w)} NZ time</span></span>
              <button className="btn btn-ghost btn-sm" onClick={() => removeWindow(w.id)} aria-label={`Remove ${w.label}`}>Remove</button></li>
          ))}</ul>
        )}
        <form className="row window-form" onSubmit={addWindow}>
          <label>Name <input value={win.label} onChange={(e) => setWin({ ...win, label: e.target.value })} maxLength={60} /></label>
          <label>From <input type="time" value={win.start} onChange={(e) => setWin({ ...win, start: e.target.value })} /></label>
          <label>To <input type="time" value={win.end} onChange={(e) => setWin({ ...win, end: e.target.value })} /></label>
          <button className="btn btn-primary" type="submit">Add slot</button>
        </form>
      </section>

      <section aria-labelledby="live-h">
        <h2 id="live-h" className="section-title">Live tracks ({live.length})</h2>
        <ul className="list">
          {live.map((t) => (
            <li key={t.id} className="list-row admin-live-row">
              <span className="queue-meta"><span className="queue-title">{t.title} {t.explicit ? <ExplicitBadge /> : null}</span><span className="muted small">{t.artist.name}{t.artist.published ? "" : " · artist hidden"}</span></span>
              <button className="btn btn-ghost btn-sm" onClick={() => act(t.id, t.explicit ? "mark-clean" : "mark-explicit")} aria-label={`${t.explicit ? "Mark clean" : "Mark explicit"}: ${t.title}`}>{t.explicit ? "Clean" : "E"}</button>
              <label className="sr-only" htmlFor={`td-${t.id}`}>Takedown reason</label>
              <input id={`td-${t.id}`} className="input-sm" placeholder="Takedown reason" value={reasons[t.id] ?? ""} onChange={(e) => setReasons({ ...reasons, [t.id]: e.target.value })} />
              <button className="btn btn-danger btn-sm" onClick={() => act(t.id, "takedown")} disabled={!reasons[t.id]?.trim()}>Take down</button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="hidden-h">
        <h2 id="hidden-h" className="section-title">Hidden artists ({hiddenArtists.length})</h2>
        <p className="muted small">Unpublished: not in search, schedule or public pages until consent is confirmed.</p>
        <ul className="list">{hiddenArtists.map((a) => <li key={a.id} className="list-row"><span className="queue-meta"><Link className="queue-title" href={`/artist/${a.slug}`}>{a.name}</Link><span className="muted small">{a.bio}</span></span><span className="badge">unpublished</span></li>)}</ul>
      </section>
    </div>
  );
}
