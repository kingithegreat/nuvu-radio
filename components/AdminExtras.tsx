"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { DailySummary, OutboxRow, TakedownRequest } from "@/lib/types";

/** Tiny markdown renderer for the summary (headings, bullets, numbered items, bold). Escapes everything else. */
function Md({ text }: { text: string }) {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/_(.+?)_/g, "<em>$1</em>");
  const out: string[] = [];
  let list: "ul" | "ol" | null = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const line of text.split("\n")) {
    const h = /^(#{1,3}) (.*)/.exec(line); const li = /^- (.*)/.exec(line); const ol = /^\d+\. (.*)/.exec(line);
    if (h) { close(); out.push(`<h${h[1]!.length + 2}>${inline(h[2]!)}</h${h[1]!.length + 2}>`); }
    else if (li) { if (list !== "ul") { close(); out.push("<ul>"); list = "ul"; } out.push(`<li>${inline(li[1]!)}</li>`); }
    else if (ol) { if (list !== "ol") { close(); out.push("<ol>"); list = "ol"; } out.push(`<li>${inline(ol[1]!)}</li>`); }
    else if (line.trim()) { close(); out.push(`<p>${inline(line)}</p>`); }
  }
  close();
  return <div className="md" dangerouslySetInnerHTML={{ __html: out.join("") }} />;
}

export function AdminExtras({ summaries, requests, outbox }: { summaries: DailySummary[]; requests: TakedownRequest[]; outbox: OutboxRow[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  async function generate() {
    const res = await fetch("/api/admin/summary", { method: "POST" });
    setMsg(res.ok ? "Summary generated." : (await res.json()).error);
    router.refresh();
  }
  async function resolve(id: string, action: "remove" | "dismiss") {
    const res = await fetch(`/api/admin/takedowns/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
    setMsg(res.ok ? (action === "remove" ? "Track removed from the station." : "Request dismissed.") : (await res.json()).error);
    router.refresh();
  }
  const latest = summaries[0];
  const open = requests.filter((r) => r.status === "open");
  return (
    <div className="stack">
      {msg ? <p role="status" className="notice">{msg}</p> : null}
      <section className="card" aria-labelledby="summary-h">
        <div className="row-between"><h2 id="summary-h" className="section-title">Daily summary</h2><button className="btn btn-ghost btn-sm" onClick={generate}>Generate now</button></div>
        {latest ? <Md text={latest.markdown} /> : <p className="muted">No summary yet. It's written nightly (00:15 NZ time) or when you click Generate now.</p>}
        {summaries.length > 1 ? <p className="muted small">Earlier: {summaries.slice(1).map((s) => s.summary_date).join(", ")}</p> : null}
      </section>
      <section className="card" aria-labelledby="td-h">
        <h2 id="td-h" className="section-title">Takedown requests {open.length ? <span className="badge badge-pending">{open.length} open</span> : null}</h2>
        {requests.length === 0 ? <p className="muted">None.</p> : (
          <ul className="list">
            {requests.map((r) => (
              <li key={r.id} className="list-row td-row">
                <span className="queue-meta">
                  <span className="queue-title">{r.track_title ?? r.track_ref}</span>
                  <span className="muted small">{r.claimant_name} ({r.relationship}) · {new Date(r.created_at).toLocaleString("en-NZ", { timeZone: "Pacific/Auckland" })} · {r.details.slice(0, 140)}</span>
                </span>
                {r.status === "open" ? (
                  <span className="chip-row">
                    <button className="btn btn-danger btn-sm" onClick={() => resolve(r.id, "remove")} disabled={!r.track_id} title={r.track_id ? "Take the track down now" : "No matching public track"}>Remove track</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => resolve(r.id, "dismiss")}>Dismiss</button>
                  </span>
                ) : <span className={`badge badge-${r.status === "removed" ? "rejected" : "approved"}`}>{r.status}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card" aria-labelledby="ob-h">
        <h2 id="ob-h" className="section-title">Outbox <span className="muted small">(queued, not sent; no email service connected)</span></h2>
        {outbox.length === 0 ? <p className="muted">Empty.</p> : (
          <ul className="list">{outbox.slice(0, 10).map((o) => (
            <li key={o.id} className="list-row"><span className="queue-meta"><span className="queue-title">{o.subject}</span><span className="muted small">to {o.to_address} · {o.status}</span></span></li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}
