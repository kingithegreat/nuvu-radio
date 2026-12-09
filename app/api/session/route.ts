import { cookies } from "next/headers";
import { supabaseConfigured } from "@/lib/config";
import { json } from "@/lib/http";
import { DEMO_COOKIE } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Demo mode only: switch between the demo listener / artist / admin accounts. */
export async function POST(req: Request) {
  if (supabaseConfigured()) return json({ error: "Demo sign-in is disabled when Supabase auth is configured" }, 404);
  const { userId } = (await req.json().catch(() => ({}))) as { userId?: string };
  const { DEMO_USERS } = await import("@/lib/data/seed");
  if (!DEMO_USERS.some((u) => u.id === userId)) return json({ error: "Unknown demo user" }, 400);
  (await cookies()).set(DEMO_COOKIE, userId!, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 7 });
  return json({ ok: true });
}

export async function DELETE() {
  if (supabaseConfigured()) {
    const { supabaseServer } = await import("@/lib/supabase/server");
    await (await supabaseServer()).auth.signOut();
  } else {
    (await cookies()).delete(DEMO_COOKIE);
  }
  return json({ ok: true });
}
