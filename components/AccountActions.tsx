"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/** Signs out on the server (clears the Supabase or demo cookie) and in the browser, then goes home. */
export function SignOutButton({ className = "btn btn-ghost" }: { className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function out() {
    setBusy(true);
    await fetch("/api/session", { method: "DELETE" }).catch(() => null);
    if (process.env.NEXT_PUBLIC_SUPABASE_URL) await (await import("@/lib/supabase/browser")).supabaseBrowser().auth.signOut().catch(() => null);
    router.push("/");
    router.refresh();
  }
  return <button type="button" className={className} onClick={out} disabled={busy}>{busy ? "Signing out…" : "Sign out"}</button>;
}

/** Danger zone: delete account after typing DELETE in a confirmation dialog. */
export function DeleteAccount({ trackCount }: { trackCount: number }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { const d = dialog.current; const onClose = () => { setTyped(""); setError(null); }; d?.addEventListener("close", onClose); return () => d?.removeEventListener("close", onClose); }, []);
  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (typed !== "DELETE") return;
    setBusy(true); setError(null);
    const res = await fetch("/api/me", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) }).catch(() => null);
    if (!res?.ok) { setBusy(false); setError((await res?.json().catch(() => null))?.error ?? "Couldn't delete your account. Try again."); return; }
    if (process.env.NEXT_PUBLIC_SUPABASE_URL) await (await import("@/lib/supabase/browser")).supabaseBrowser().auth.signOut().catch(() => null);
    router.push("/?deleted=1");
    router.refresh();
  }
  return (
    <section className="card danger-zone" aria-labelledby="danger-h">
      <h2 id="danger-h" className="section-title">Delete account</h2>
      <p className="muted small">Removes your sign-in, your artist profile and {trackCount === 1 ? "your 1 track" : `all ${trackCount} of your tracks`} (audio and artwork included). They come off air straight away. This can&apos;t be undone.</p>
      <button type="button" className="btn btn-danger" onClick={() => dialog.current?.showModal()}>Delete my account…</button>
      <dialog ref={dialog} className="modal" aria-labelledby="del-title">
        <form method="dialog" onSubmit={confirm} className="stack">
          <h2 id="del-title" className="section-title">Delete your account?</h2>
          <p>This permanently deletes your account, artist profile and {trackCount === 1 ? "1 track" : `${trackCount} tracks`}. Takedown records are kept without your track.</p>
          <div className="field">
            <label htmlFor="del-confirm">Type <strong>DELETE</strong> to confirm</label>
            <input id="del-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
          </div>
          {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
          <div className="chip-row">
            <button type="submit" className="btn btn-danger" disabled={typed !== "DELETE" || busy}>{busy ? "Deleting…" : "Delete forever"}</button>
            <button type="button" className="btn btn-ghost" onClick={() => dialog.current?.close()} autoFocus>Keep my account</button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
