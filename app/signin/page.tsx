import { SignInPanel } from "@/components/SignInPanel";
import { supabaseConfigured } from "@/lib/config";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in · Nuvu Radio" };

export default async function SignIn({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const viewer = await getViewer();
  const params = await searchParams;
  const next = params.next;
  const users = supabaseConfigured() ? [] : (await import("@/lib/data/seed")).DEMO_USERS.map((u) => ({ id: u.id, label: u.label, role: u.role }));
  return (
    <main className="container narrow">
      <h1 className="page-title">Sign in</h1>
      <SignInPanel demoUsers={users} current={viewer?.displayName ?? null} next={next?.startsWith("/") ? next : "/"}
        google={supabaseConfigured() && process.env.NEXT_PUBLIC_GOOGLE_AUTH === "on"}
        magicLinkEnabled={process.env.NEXT_PUBLIC_MAGIC_LINK_AUTH !== "off"}
        initialError={params.error === "link" ? "That sign-in link expired or was opened in a different browser. Sign in with your email and password instead." : null} />
    </main>
  );
}
