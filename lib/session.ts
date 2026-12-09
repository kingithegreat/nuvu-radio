import { cookies } from "next/headers";
import { supabaseConfigured } from "./config";
import type { Role, Viewer } from "./types";

export const DEMO_COOKIE = "nuvu_demo_user";

/** Current signed-in user: Supabase auth in production, or the demo-mode role switcher when Supabase is not configured. */
export async function getViewer(): Promise<Viewer | null> {
  if (!supabaseConfigured()) {
    const id = (await cookies()).get(DEMO_COOKIE)?.value;
    if (!id) return null;
    const { DEMO_USERS } = await import("./data/seed");
    const u = DEMO_USERS.find((x) => x.id === id);
    return u ? { id: u.id, role: u.role, displayName: u.display_name ?? u.label } : null;
  }
  const { supabaseServer } = await import("./supabase/server");
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  if (!data.user) return null;
  const { data: profile } = await sb.from("profiles").select("role, display_name").eq("id", data.user.id).maybeSingle();
  return { id: data.user.id, role: ((profile?.role as Role) ?? "listener"), displayName: profile?.display_name || data.user.email?.split("@")[0] || "Listener", email: data.user.email };
}
