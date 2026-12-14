import { SignInPanel, type AuthMode } from "@/components/SignInPanel";
import { demoSwitcherUsers, safeNext, SIGN_IN_ERRORS, type SignInError } from "@/lib/auth";
import { supabaseConfigured } from "@/lib/config";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in · Nuvu Radio", robots: { index: false } };

export default async function SignIn({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; mode?: string }> }) {
  const viewer = await getViewer();
  const params = await searchParams;
  const next = safeNext(params.next, "/");
  const error = params.error && params.error in SIGN_IN_ERRORS ? SIGN_IN_ERRORS[params.error as SignInError] : null;
  const mode: AuthMode = params.mode === "signup" || params.mode === "forgot" ? params.mode : params.error === "reset" ? "forgot" : "signin";
  return (
    <main className="container narrow auth-page">
      <h1 className="page-title">{viewer ? "You're signed in" : mode === "signup" ? "Create your Nuvu account" : "Sign in to Nuvu"}</h1>
      {!viewer ? <p className="muted">Artists sign in to upload tracks and see how they&apos;re doing. Listening never needs an account.</p> : null}
      <SignInPanel demoUsers={await demoSwitcherUsers()} current={viewer ? { name: viewer.displayName, role: viewer.role } : null} next={next}
        google={supabaseConfigured() && process.env.NEXT_PUBLIC_GOOGLE_AUTH === "on"}
        magicLinkEnabled={process.env.NEXT_PUBLIC_MAGIC_LINK_AUTH !== "off"}
        initialError={error} initialMode={mode} />
    </main>
  );
}
