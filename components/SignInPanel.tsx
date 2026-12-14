"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function SignInPanel({ demoUsers, current, next, google = false, magicLinkEnabled = true, initialError = null }: { demoUsers: { id: string; label: string; role: string }[]; current: string | null; next: string; google?: boolean; magicLinkEnabled?: boolean; initialError?: string | null }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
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
    if (error) setStatus("Google sign-in isn't available right now. Use email and password instead.");
  }
  async function passwordSignIn(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || password.length < 6) {
      setStatus("Enter your email and a password (at least 6 characters).");
      return;
    }
    setStatus("Signing in…");
    const { supabaseBrowser } = await import("@/lib/supabase/browser");
    const { error } = await supabaseBrowser().auth.signInWithPassword({ email: email.trim(), password });
    if (error) { setStatus(error.message || "Invalid email or password."); return; }
    router.push(next);
    router.refresh();
  }
  async function passwordSignUp() {
    if (!email.trim() || password.length < 6) {
      setStatus("Enter your email and a password (at least 6 characters) to create an account.");
      return;
    }
    const chosen = username.trim();
    if (chosen && (chosen.length < 2 || chosen.length > 40)) {
      setStatus("Username must be between 2 and 40 characters.");
      return;
    }
    setStatus("Creating account…");
    const { supabaseBrowser } = await import("@/lib/supabase/browser");
    const { data, error } = await supabaseBrowser().auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    if (error) { setStatus(error.message || "Couldn't create account."); return; }
    if (data.session) {
      if (chosen) {
        await fetch("/api/me/username", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: chosen }) }).catch(() => {});
      }
      router.push(next);
      router.refresh();
    } else {
      setStatus("Account created — check your email to confirm, or sign in with your password.");
    }
  }
  async function magicLink() {
    if (!email.trim()) { setStatus("Enter your email first."); return; }
    setStatus("Sending…");
    const { supabaseBrowser } = await import("@/lib/supabase/browser");
    const { error } = await supabaseBrowser().auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}` } });
    setStatus(error ? "Couldn't send the link right now (free email limit is 2/hour). Use Email + Password above instead." : "Check your email for a sign-in link.");
  }

  return (
    <div className="card stack">
      {current ? (
        <p>Signed in as <strong>{current}</strong>. <button className="btn btn-ghost btn-sm" onClick={signOut}>Sign out</button></p>
      ) : null}
      {demo ? (
        <>
          <p className="muted">Demo mode: Supabase isn&apos;t connected yet, so pick a demo account to try each role. Real accounts use email sign-in.</p>
          <div className="role-grid">
            {demoUsers.map((u) => (
              <button key={u.id} className="btn btn-primary" onClick={() => pick(u.id)}>Continue as {u.label}</button>
            ))}
          </div>
        </>
      ) : (
        <div className="stack">
          <form onSubmit={passwordSignIn} className="stack">
            <label htmlFor="email">Email</label>
            <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            <label htmlFor="password">Password</label>
            <input id="password" type="password" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="At least 6 characters" />
            <label htmlFor="username">Username <span className="muted small">(for new accounts — optional)</span></label>
            <input id="username" type="text" maxLength={40} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" placeholder="Your artist or listener name" />
            <div className="role-grid">
              <button className="btn btn-primary" type="submit">Sign in</button>
              <button className="btn btn-ghost" type="button" onClick={passwordSignUp}>Create account</button>
            </div>
            {magicLinkEnabled || google ? <p className="divider-or" aria-hidden="true">or</p> : null}
            {magicLinkEnabled ? <button className="btn btn-ghost" type="button" onClick={magicLink}>Email me a sign-in link</button> : null}
            {google ? (
              <button className="btn btn-ghost btn-google" type="button" onClick={googleSignIn}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
                Continue with Google
              </button>
            ) : null}
          </form>
          {status ? <p role="status" className="muted">{status}</p> : null}
        </div>
      )}
    </div>
  );
}
