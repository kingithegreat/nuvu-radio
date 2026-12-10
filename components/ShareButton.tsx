"use client";
import { useState } from "react";

/** NR-22: Web Share API where available (phones), copy-link fallback elsewhere. */
export function ShareButton({ path, title, text }: { path: string; title: string; text?: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  async function share() {
    const url = new URL(path, location.origin).toString();
    try {
      if (navigator.share) { await navigator.share({ title, text: text ?? title, url }); return; }
      await navigator.clipboard.writeText(url);
      setMsg("Link copied");
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") { setMsg(url); }
    }
    setTimeout(() => setMsg(null), 4000);
  }
  return (
    <span className="share">
      <button type="button" className="btn btn-ghost btn-sm" onClick={share} data-share-path={path}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" /></svg>
        Share
      </button>
      {msg ? <span role="status" className="muted small share-msg">{msg}</span> : null}
    </span>
  );
}
