"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function SignInPanel({ demoUsers, current, next, google = false, initialError = null }: { demoUsers: { id: string; label: string; role: string }[]; current: string | null; next: string; google?: boolean; initialError?: string | null }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [status, setStatus] = useState<string | null>(initialError);
  const demo = demoUsers.length > 0;

  async function pick(userId: string) {
    await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId }) });
    router.push(next);
    router.refresh();
  }
  async function signOut() {
    if (demo) await fetch("/api/session", { method: "DELETE" });
    else await (await import("@/lib/supabase/browser")).supabaseBrowser().auth.signOut();
    router.refresh();
  }
  // NR-16: Google sign-in next to the magic link (Supabase Auth OAuth; needs Aden's Google OAuth client to go live).
  async function googleSignIn() {
    setStatus("Opening Google…");
    const { supabaseBrowser } = await import("@/lib/supabase/browser");
    const { error } = await supabaseBrowser().auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}` } });
    if (error) setStatus("Google sign-in isn't available right now. Use the email link instead.");
  }
  async function magicLink(e: React.FormEvent) {
    e.preventDefault();
    setStatus("Sending…");
    const { supabaseBrowser } = await import("@/lib/supabase/browser");
    const { error } = await supabaseBrowser().auth.signInWithOtp({ email, options: { emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}` } });
    if (error) {
      setStatus("Couldn't send the link. Check the address or wait a bit if you hit the email limit.");
    } else {
      setSent(true);
      setStatus("Check your email for a sign-in link or 6-digit code.");
    }
  }
  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    setStatus("Checking code…");
    const { supabaseBrowser } = await import("@/lib/supabase/browser");
    const { error } = await supabaseBrowser().auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "email" });
    if (error) { setStatus("That code didn't work or expired. Check the latest email."); return; }
    router.push(next);
    router.refresh();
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
        <div className="stack">
          <form onSubmit={magicLink} className="stack">
            <label htmlFor="email">Email</label>
            <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            <button className="btn btn-primary" type="submit">Email me a sign-in link</button>
            {google ? (
              <>
                <p className="divider-or" aria-hidden="true">or</p>
                <button className="btn btn-ghost btn-google" type="button" onClick={googleSignIn}>
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
                  Continue with Google
                </button>
              </>
            ) : null}
          </form>
          {sent ? (
            <form onSubmit={verifyCode} className="stack">
              <label htmlFor="otp-code">Or enter the 6-digit code from the email</label>
              <input id="otp-code" type="text" inputMode="numeric" autoComplete="one-time-code" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} required />
              <button className="btn btn-ghost" type="submit">Sign in with code</button>
            </form>
          ) : null}
          {status ? <p role="status" className="muted">{status}</p> : null}
        </div>
      )}
    </div>
  );
}
