"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function UsernameForm({ current }: { current: string }) {
  const router = useRouter();
  const [username, setUsername] = useState(current);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    const trimmed = username.trim();
    if (trimmed.length < 2 || trimmed.length > 40) {
      setErr("Username must be between 2 and 40 characters.");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/me/username", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: trimmed }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setErr(data.error ?? "Could not save username.");
      return;
    }
    setUsername(data.username ?? trimmed);
    setMsg("Username saved.");
    router.refresh();
  }

  return (
    <form className="card stack" onSubmit={save}>
      <h2 className="section-title">Username</h2>
      <div className="field">
        <label htmlFor="account-username">Display name</label>
        <input id="account-username" value={username} onChange={(e) => setUsername(e.target.value)} minLength={2} maxLength={40} required />
        <p className="muted small">Shown in your account menu and used as your default artist name on your first upload.</p>
      </div>
      {err ? <p className="field-error" role="alert">{err}</p> : null}
      {msg ? <p className="toast" role="status">{msg}</p> : null}
      <div>
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save username"}
        </button>
      </div>
    </form>
  );
}
