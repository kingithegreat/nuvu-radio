"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { EMAIL_RE, friendlyAuthError, friendlyPasswordError, passwordProblem, RESEND_COOLDOWN_S, classifyLinkError, SIGN_IN_ERRORS } from "@/lib/auth";
import { PasswordField } from "./PasswordField";

type Current = { name: string; role: string } | null;
export type AuthMode = "signin" | "signup" | "forgot";
type Step = AuthMode | "forgot-sent" | "link" | "link-sent";

/**
 * Email + password sign-in (the live method), sign-up, and forgot/reset password via Supabase's reset email.
 * The email-link option only shows when NEXT_PUBLIC_MAGIC_LINK_AUTH isn't "off"; Google only with NEXT_PUBLIC_GOOGLE_AUTH=on.
 */
export function SignInPanel({ demoUsers, current, next, google = false, magicLinkEnabled = false, initialError = null, initialMode = "signin" }: {
  demoUsers: { id: string; label: string; role: string }[]; current: Current; next: string; google?: boolean; magicLinkEnabled?: boolean;
  initialError?: string | null; initialMode?: AuthMode;
}) {
  const router = useRouter();
  const [step, setStep] = useState<Step>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<null | "go" | "google" | "demo" | "out">(null);
  const [error, setError] = useState<string | null>(initialError);
  const [fieldErr, setFieldErr] = useState<{ email?: boolean; password?: boolean }>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const errRef = useRef<HTMLParagraphElement>(null);
  const demo = demoUsers.length > 0;

  useEffect(() => {
    if (location.hash.includes("error")) {
      const h = new URLSearchParams(location.hash.slice(1));
      const kind = classifyLinkError({ error: h.get("error"), error_code: h.get("error_code"), error_description: h.get("error_description") });
      if (kind) setError(initialMode === "forgot" ? SIGN_IN_ERRORS.reset : SIGN_IN_ERRORS[kind]);
      history.replaceState(null, "", location.pathname + location.search);
    }
  }, [initialMode]);
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);
  useEffect(() => { if (error) errRef.current?.focus(); }, [error]);

  const callback = (to: string) => location.origin + "/auth/callback?next=" + encodeURIComponent(to);
  function go(to = next) { router.push(to); router.refresh(); }
  function switchTo(s: Step) { setStep(s); setError(null); setNotice(null); setFieldErr({}); setCode(""); }
  function fail(message: string, fields: { email?: boolean; password?: boolean } = {}) { setError(message); setFieldErr(fields); setBusy(null); }
  // Typing a fix clears the error that pointed at the password.
  function onPassword(v: string) { setPassword(v); if (fieldErr.password) { setError(null); setFieldErr({}); } }
  async function sb() { return (await import("@/lib/supabase/browser")).supabaseBrowser(); }
  function checkEmail(): string | null {
    const addr = email.trim();
    if (!EMAIL_RE.test(addr)) { fail(addr ? "That email address doesn't look right. Check it and try again." : "Enter your email address.", { email: true }); return null; }
    return addr;
  }

  async function pick(userId: string) {
    setBusy("demo");
    const res = await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId }) });
    if (!res.ok) return fail("Couldn't switch account. Try again.");
    go();
  }
  async function signOut() {
    setBusy("out");
    await fetch("/api/session", { method: "DELETE" }).catch(() => null);
    if (!demo) await (await sb()).auth.signOut().catch(() => null);
    setBusy(null);
    router.refresh();
  }
  async function googleSignIn() {
    setBusy("google"); setError(null);
    try {
      const { error: e } = await (await sb()).auth.signInWithOAuth({ provider: "google", options: { redirectTo: callback(next) } });
      if (e) fail(SIGN_IN_ERRORS.google);
    } catch { fail(SIGN_IN_ERRORS.google); }
  }
  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    const addr = checkEmail(); if (!addr) return;
    if (!password) return fail("Enter your password.", { password: true });
    setBusy("go"); setError(null);
    try {
      const { error: err } = await (await sb()).auth.signInWithPassword({ email: addr, password });
      if (err) { const f = friendlyPasswordError(err, "signin"); return fail(f.message, { password: true }); }
      go();
    } catch (x) { fail(friendlyPasswordError(x as Error, "signin").message); }
  }
  async function signUp(e: React.FormEvent) {
    e.preventDefault();
    const addr = checkEmail(); if (!addr) return;
    const problem = passwordProblem(password, addr);
    if (problem) return fail(problem, { password: true });
    const chosen = username.trim();
    if (chosen && (chosen.length < 2 || chosen.length > 40)) return fail("Usernames are 2 to 40 characters. Or leave it blank and pick one later.");
    setBusy("go"); setError(null);
    // New accounts set up their artist profile next, then carry on to where they were going.
    const after = "/onboarding?next=" + encodeURIComponent(next === "/" ? "/upload" : next);
    try {
      const { data, error: err } = await (await sb()).auth.signUp({ email: addr, password, options: { emailRedirectTo: callback(after) } });
      if (err) {
        const f = friendlyPasswordError(err, "signup");
        if (f.switchTo === "signin") { setStep("signin"); setPassword(""); }
        return fail(f.message, f.switchTo ? {} : { password: true });
      }
      // Supabase hides "already registered" when email confirmation is on: a user with no identities means the email is taken.
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        setStep("signin"); setPassword("");
        return fail("There's already an account with that email. Sign in instead, or reset your password if you've forgotten it.");
      }
      if (data.session) {
        if (chosen) await fetch("/api/me/username", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: chosen }) }).catch(() => null);
        return go(after);
      }
      setBusy(null); setStep("signin"); setPassword("");
      setNotice("Account created. Check your email to confirm it, then sign in here.");
    } catch (x) { fail(friendlyPasswordError(x as Error, "signup").message); }
  }
  async function sendReset(e?: React.FormEvent) {
    e?.preventDefault();
    const addr = checkEmail(); if (!addr) return;
    if (cooldown > 0) return;
    setBusy("go"); setError(null); setNotice(null);
    try {
      const { error: err } = await (await sb()).auth.resetPasswordForEmail(addr, { redirectTo: callback("/reset-password") });
      if (err) {
        const f = friendlyAuthError(err, "reset");
        if (f.retryAfterS) setCooldown(f.retryAfterS);
        return fail(f.message);
      }
      setBusy(null); setCooldown(RESEND_COOLDOWN_S);
      if (step === "forgot-sent") setNotice("Sent again. Use the link in the newest email.");
      setStep("forgot-sent");
    } catch (x) { fail(friendlyAuthError(x as Error, "reset").message); }
  }
  async function sendLink(e?: React.FormEvent) {
    e?.preventDefault();
    const addr = checkEmail(); if (!addr) return;
    if (cooldown > 0) return;
    setBusy("go"); setError(null); setNotice(null);
    try {
      const { error: err } = await (await sb()).auth.signInWithOtp({ email: addr, options: { emailRedirectTo: callback(next) } });
      if (err) { const f = friendlyAuthError(err, "link"); if (f.retryAfterS) setCooldown(f.retryAfterS); return fail(f.message); }
      setBusy(null); setCooldown(RESEND_COOLDOWN_S);
      if (step === "link-sent") setNotice("New email sent. Use the newest link or code.");
      setStep("link-sent");
    } catch (x) { fail(friendlyAuthError(x as Error, "link").message); }
  }
  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    const token = code.replace(/\s/g, "");
    if (!/^\d{6}$/.test(token)) return fail("Enter the 6-digit code from the email.");
    setBusy("go"); setError(null);
    try {
      const { error: err } = await (await sb()).auth.verifyOtp({ email: email.trim(), token, type: "email" });
      if (err) return fail(friendlyAuthError(err).message);
      go();
    } catch (x) { fail(friendlyAuthError(x as Error).message); }
  }

  if (current) {
    return (
      <div className="card stack auth-card">
        <p>Signed in as <strong>{current.name}</strong> <span className="badge">{current.role}</span></p>
        <div className="chip-row">
          <Link className="btn btn-primary" href={next === "/" ? "/me" : next}>{next === "/" ? "Go to my account" : "Continue"}</Link>
          <button className="btn btn-ghost" onClick={signOut} disabled={busy === "out"}>{busy === "out" ? "Signing out…" : "Sign out"}</button>
        </div>
        {demo ? <DemoPicker users={demoUsers} onPick={pick} busy={busy === "demo"} label="Switch demo account" /> : null}
      </div>
    );
  }

  const errorBox = error ? <p className="alert alert-error" role="alert" tabIndex={-1} ref={errRef}>{error}</p> : null;
  const noticeBox = notice ? <p className="alert alert-ok" role="status">{notice}</p> : null;
  const emailField = (help?: string) => (
    <div className="field">
      <label htmlFor="email">Email</label>
      <input id="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required
        value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={fieldErr.email || undefined} aria-describedby={help ? "email-help" : undefined} />
      {help ? <p id="email-help" className="muted small">{help}</p> : null}
    </div>
  );

  if (demo) {
    return (
      <div className="card stack auth-card">
        {errorBox}
        <p className="muted">Demo mode: Supabase isn&apos;t connected yet, so pick a demo account to try each role. Real accounts sign in with email and password.</p>
        <DemoPicker users={demoUsers} onPick={pick} busy={busy === "demo"} />
      </div>
    );
  }

  return (
    <div className="card stack auth-card">
      {step === "signin" || step === "signup" ? (
        <div className="auth-tabs" role="group" aria-label="Sign in or create an account">
          <button type="button" className={step === "signin" ? "is-active" : ""} aria-pressed={step === "signin"} onClick={() => switchTo("signin")}>Sign in</button>
          <button type="button" className={step === "signup" ? "is-active" : ""} aria-pressed={step === "signup"} onClick={() => switchTo("signup")}>Create account</button>
        </div>
      ) : null}
      {errorBox}
      {noticeBox}

      {step === "signin" ? (
        <form onSubmit={signIn} className="stack" noValidate>
          {emailField()}
          <PasswordField id="password" label="Password" value={password} onChange={onPassword} autoComplete="current-password" invalid={fieldErr.password} />
          <button className="btn btn-primary btn-lg" type="submit" disabled={busy === "go"}>{busy === "go" ? "Signing in…" : "Sign in"}</button>
          <button type="button" className="link-btn" onClick={() => switchTo("forgot")}>Forgot your password?</button>
        </form>
      ) : null}

      {step === "signup" ? (
        <form onSubmit={signUp} className="stack" noValidate>
          {emailField()}
          <div className="field">
            <label htmlFor="username">Username <span className="muted small">(optional)</span></label>
            <input id="username" type="text" maxLength={40} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" placeholder="Your artist or listener name" />
          </div>
          <PasswordField id="new-password" label="Choose a password" value={password} onChange={onPassword} autoComplete="new-password" email={email} showRules invalid={fieldErr.password} />
          <button className="btn btn-primary btn-lg" type="submit" disabled={busy === "go"}>{busy === "go" ? "Creating your account…" : "Create account"}</button>
          <p className="muted small">By creating an account you agree to the <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy</Link> policy.</p>
        </form>
      ) : null}

      {step === "forgot" ? (
        <form onSubmit={sendReset} className="stack" noValidate>
          <h2 className="section-title">Reset your password</h2>
          {emailField("We'll email you a link to choose a new password. Open it in this browser.")}
          <button className="btn btn-primary btn-lg" type="submit" disabled={busy === "go" || cooldown > 0}>
            {busy === "go" ? "Sending…" : cooldown > 0 ? "Try again in " + cooldown + "s" : "Email me a reset link"}
          </button>
          <button type="button" className="link-btn" onClick={() => switchTo("signin")}>Back to sign in</button>
        </form>
      ) : null}

      {step === "forgot-sent" ? (
        <div className="stack" aria-live="polite">
          <div className="sent-head">
            <span className="sent-icon" aria-hidden="true">✉</span>
            <div>
              <h2 className="section-title">Check your email</h2>
              <p className="muted">If there&apos;s an account for <strong className="break">{email.trim()}</strong>, a reset link is on its way. It works once, for an hour. Open it in this browser.</p>
            </div>
          </div>
          <div className="chip-row">
            <button className="btn btn-ghost" type="button" onClick={() => sendReset()} disabled={busy === "go" || cooldown > 0}>
              {busy === "go" ? "Sending…" : cooldown > 0 ? "Resend in " + cooldown + "s" : "Resend email"}
            </button>
            <button className="btn btn-ghost" type="button" onClick={() => switchTo("signin")}>Back to sign in</button>
          </div>
          <p className="muted small">Can&apos;t see it? Check spam or promotions. Our free email service only sends a few emails an hour.</p>
        </div>
      ) : null}

      {step === "link" ? (
        <form onSubmit={sendLink} className="stack" noValidate>
          <h2 className="section-title">Email me a sign-in link</h2>
          {emailField("We'll send a sign-in link and a 6-digit code. No password needed.")}
          <button className="btn btn-primary btn-lg" type="submit" disabled={busy === "go" || cooldown > 0}>
            {busy === "go" ? "Sending…" : cooldown > 0 ? "Try again in " + cooldown + "s" : "Send the link"}
          </button>
          <button type="button" className="link-btn" onClick={() => switchTo("signin")}>Sign in with a password instead</button>
        </form>
      ) : null}

      {step === "link-sent" ? (
        <div className="stack" aria-live="polite">
          <h2 className="section-title">Check your email</h2>
          <p className="muted">We sent a sign-in link and a 6-digit code to <strong className="break">{email.trim()}</strong>.</p>
          <form onSubmit={verifyCode} className="stack" noValidate>
            <div className="field">
              <label htmlFor="otp-code">6-digit code</label>
              <input id="otp-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={7} placeholder="123456"
                className="otp-input" value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ""))} autoFocus />
            </div>
            <button className="btn btn-primary btn-lg" type="submit" disabled={busy === "go"}>{busy === "go" ? "Checking…" : "Sign in with code"}</button>
          </form>
          <div className="chip-row">
            <button className="btn btn-ghost" type="button" onClick={() => sendLink()} disabled={busy === "go" || cooldown > 0}>{cooldown > 0 ? "Resend in " + cooldown + "s" : "Resend email"}</button>
            <button className="btn btn-ghost" type="button" onClick={() => switchTo("signin")}>Back to sign in</button>
          </div>
        </div>
      ) : null}

      {(step === "signin" || step === "signup") && (magicLinkEnabled || google) ? (
        <>
          <p className="divider-or" aria-hidden="true">or</p>
          {magicLinkEnabled ? <button className="btn btn-ghost" type="button" onClick={() => (EMAIL_RE.test(email.trim()) ? sendLink() : switchTo("link"))} disabled={busy === "go" || cooldown > 0}>Email me a sign-in link</button> : null}
          {google ? (
            <button className="btn btn-ghost btn-google" type="button" onClick={googleSignIn} disabled={busy === "google"}>
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
              {busy === "google" ? "Opening Google…" : "Continue with Google"}
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function DemoPicker({ users, onPick, busy, label }: { users: { id: string; label: string; role: string }[]; onPick: (id: string) => void; busy: boolean; label?: string }) {
  return (
    <div className="stack" data-testid="demo-switcher">
      {label ? <p className="small muted">{label}</p> : null}
      <div className="role-grid">
        {users.map((u) => <button key={u.id} className="btn btn-primary" onClick={() => onPick(u.id)} disabled={busy}>Continue as {u.label}</button>)}
      </div>
    </div>
  );
}
