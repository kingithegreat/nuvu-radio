import Link from "next/link";
import { ResetPasswordForm } from "@/components/ResetPasswordForm";
import { supabaseConfigured } from "@/lib/config";

export const dynamic = "force-dynamic";
export const metadata = { title: "Choose a new password · Nuvu Radio", robots: { index: false } };

/** Where the password reset email lands (via /auth/callback, which signs the user in for this one step). */
export default async function ResetPassword() {
  let email: string | null = null;
  if (supabaseConfigured()) {
    const { supabaseServer } = await import("@/lib/supabase/server");
    const { data } = await (await supabaseServer()).auth.getUser();
    email = data.user?.email ?? null;
  }
  return (
    <main className="container narrow auth-page">
      <h1 className="page-title">Choose a new password</h1>
      {!supabaseConfigured() ? (
        <div className="card stack"><p className="muted">Demo mode doesn&apos;t use passwords. Pick a demo account on the sign-in page instead.</p><Link className="btn btn-primary" href="/signin">Go to sign in</Link></div>
      ) : email ? <ResetPasswordForm email={email} /> : (
        <div className="card stack">
          <p className="alert alert-error" role="alert">This reset link has expired, was already used, or was opened in a different browser.</p>
          <p className="muted">Ask for a new link and open it in this browser. Links work once, for an hour.</p>
          <Link className="btn btn-primary" href="/signin?mode=forgot">Send a new reset link</Link>
        </div>
      )}
    </main>
  );
}
