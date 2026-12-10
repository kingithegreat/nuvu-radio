import { SignInPanel } from "@/components/SignInPanel";
import { supabaseConfigured } from "@/lib/config";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in · Nuvu Radio" };

export default async function SignIn({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const viewer = await getViewer();
  const next = (await searchParams).next;
  const users = supabaseConfigured() ? [] : (await import("@/lib/data/seed")).DEMO_USERS.map((u) => ({ id: u.id, label: u.label, role: u.role }));
  return (
    <main className="container narrow">
      <h1 className="page-title">Sign in</h1>
      <SignInPanel demoUsers={users} current={viewer?.displayName ?? null} next={next?.startsWith("/") ? next : "/"}
        google={supabaseConfigured() && process.env.NEXT_PUBLIC_GOOGLE_AUTH === "on"} />
    </main>
  );
}
