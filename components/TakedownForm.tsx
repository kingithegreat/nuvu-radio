"use client";
import { useState } from "react";
import { RELATIONSHIPS } from "@/lib/takedown";

export function TakedownForm({ initialRef = "" }: { initialRef?: string }) {
  const [f, setF] = useState({ track_ref: initialRef, claimant_name: "", claimant_email: "", relationship: "", details: "", good_faith: false, website: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [err, setErr] = useState<string | null>(null);
  const [limit, setLimit] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending"); setErr(null); setLimit(null);
    const res = await fetch("/api/takedown", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(f) }).catch(() => null);
    if (!res) { setErr("Can't reach Nuvu. Check your connection and try again."); setState("idle"); return; }
    const data = await res.json().catch(() => ({}));
    // 429 = takedown rate limit (hardening-r3). Explain it calmly and point to email as the fallback.
    if (res.status === 429) { setLimit(data.error ?? "Too many requests from here. Try again later."); setState("idle"); return; }
    if (!res.ok) { setErrors(data.errors ?? {}); setErr(data.error ?? "Couldn't send"); setState("idle"); return; }
    setState("done");
  }
  if (state === "done") return <div className="card" role="status"><h2 className="section-title">Request received</h2><p>Thanks. An admin will review it, usually within 48 hours. If the track is yours, it comes off the station with one click.</p></div>;
  const E = (k: string) => (errors[k] ? <p className="field-error">{errors[k]}</p> : null);
  return (
    <form className="card stack" onSubmit={submit} noValidate>
      <div className="field"><label htmlFor="track_ref">Track link or exact title</label><input id="track_ref" value={f.track_ref} onChange={set("track_ref")} placeholder="https://…/track/… or title" />{E("track_ref")}</div>
      <div className="field"><label htmlFor="claimant_name">Your name</label><input id="claimant_name" value={f.claimant_name} onChange={set("claimant_name")} autoComplete="name" />{E("claimant_name")}</div>
      <div className="field"><label htmlFor="claimant_email">Your email</label><input id="claimant_email" type="email" value={f.claimant_email} onChange={set("claimant_email")} autoComplete="email" />{E("claimant_email")}</div>
      <div className="field"><label htmlFor="relationship">Your connection to the work</label>
        <select id="relationship" value={f.relationship} onChange={set("relationship")}><option value="">Choose one</option>{RELATIONSHIPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>{E("relationship")}</div>
      <div className="field"><label htmlFor="details">What&apos;s wrong?</label><textarea id="details" rows={4} value={f.details} onChange={set("details")} />{E("details")}</div>
      <div className="hp" aria-hidden="true"><label htmlFor="website">Website</label><input id="website" tabIndex={-1} autoComplete="off" value={f.website} onChange={set("website")} /></div>
      <label className="check"><input type="checkbox" checked={f.good_faith} onChange={set("good_faith")} /> <span>I believe in good faith that this use isn&apos;t authorised, and the details above are accurate.</span></label>{E("good_faith")}
      {limit ? <div className="alert alert-limit" role="alert"><strong>Please wait before sending another request</strong><p>{limit}</p></div> : null}
      {err ? <p className="alert alert-error" role="alert">{err}</p> : null}
      <button className="btn btn-primary" type="submit" disabled={state === "sending"}>{state === "sending" ? "Sending…" : "Send takedown request"}</button>
    </form>
  );
}
