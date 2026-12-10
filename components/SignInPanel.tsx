"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function SignInPanel({ demoUsers, current, next }: { demoUsers: { id: string; label: string; role: string }[]; current: string | null; next: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const demo = demoUsers.length > 0;

  async function pick(userId: string) {
    await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId }) });
    router.push(next);
    router.refresh();
  }
  async function signOut() {
    await fetch("/api/session", { method: "DELETE" });
    router.refresh();
  }
  async function magicLink(e: React.FormEvent) {
    e.preventDefault();
    setStatus("Sending…");
    const { supabaseBrowser } = await import("@/lib/supabase/browser");
    const { error } = await supabaseBrowser().auth.signInWithOtp({ email, options: { emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}` } });
    setStatus(error ? "Couldn't send the link. Check the address and try again." : "Check your email for a sign-in link.");
  }

  return (
    <div className="card stack">
      {current ? (
        <p>Signed in as <strong>{current}</strong>. <button className="btn btn-ghost btn-sm" onClick={signOut}>Sign out</button></p>
      ) : null}
      {demo ? (
        <>
          <p className="muted">Demo mode: Supabase isn&apos;t connected yet, so pick a demo account to try each role. Real accounts use an email magic link.</p>
          <div className="role-grid">
            {demoUsers.map((u) => (
              <button key={u.id} className="btn btn-primary" onClick={() => pick(u.id)}>Continue as {u.label}</button>
            ))}
          </div>
        </>
      ) : (
        <form onSubmit={magicLink} className="stack">
          <label htmlFor="email">Email</label>
          <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          <button className="btn btn-primary" type="submit">Email me a sign-in link</button>
          {status ? <p role="status" className="muted">{status}</p> : null}
        </form>
      )}
    </div>
  );
}
