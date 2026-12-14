"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { friendlyPasswordError, passwordProblem } from "@/lib/auth";
import { PasswordField } from "./PasswordField";

/** Step 2 of forgot-password: the reset link signed you in, now choose a new password. */
export function ResetPasswordForm({ email }: { email: string }) {
  const router = useRouter();
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [done, setDone] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(pw, email);
    if (problem) { setError(problem); return; }
    if (pw !== again) { setError("The two passwords don't match."); return; }
    setBusy(true); setError(null);
    try {
      const { supabaseBrowser } = await import("@/lib/supabase/browser");
      const { error: err } = await supabaseBrowser().auth.updateUser({ password: pw });
      if (err) {
        const f = friendlyPasswordError(err, "update");
        setError(f.message); setExpired(f.switchTo === "forgot"); setBusy(false); return;
      }
      setDone(true);
      setTimeout(() => { router.push("/me"); router.refresh(); }, 1200);
    } catch (x) { setError(friendlyPasswordError(x as Error, "update").message); setBusy(false); }
  }

  if (done) return <div className="card stack auth-card"><p className="alert alert-ok" role="status">Password updated. You&apos;re signed in. Taking you to your account…</p><Link className="btn btn-primary" href="/me">Go to my account</Link></div>;
  return (
    <form className="card stack auth-card" onSubmit={save} noValidate>
      {error ? <p className="alert alert-error" role="alert">{error} {expired ? <Link href="/signin?mode=forgot">Send a new link</Link> : null}</p> : null}
      <p className="muted">Choose a new password for <strong className="break">{email}</strong>.</p>
      <PasswordField id="new-password" label="New password" value={pw} onChange={setPw} autoComplete="new-password" email={email} showRules invalid={Boolean(error) && !pw} />
      <PasswordField id="confirm-password" label="Type it again" value={again} onChange={setAgain} autoComplete="new-password" invalid={Boolean(again) && again !== pw} />
      <button className="btn btn-primary btn-lg" type="submit" disabled={busy}>{busy ? "Saving…" : "Save new password"}</button>
    </form>
  );
}
