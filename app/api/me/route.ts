import { cookies } from "next/headers";
import { supabaseConfigured } from "@/lib/config";
import { getRepo } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { DEMO_COOKIE, getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";

/** R3: self-service account deletion. The body must say {"confirm":"DELETE"} so a stray request can't wipe an account. */
export async function DELETE(req: Request) {
  try {
    const viewer = await getViewer();
    if (!viewer) return json({ error: "Sign in first" }, 401);
    const body = (await req.json().catch(() => ({}))) as { confirm?: unknown };
    if (body.confirm !== "DELETE") return json({ error: "Type DELETE to confirm" }, 400);
    const result = await (await getRepo()).deleteMyAccount(viewer);
    if (!supabaseConfigured()) (await cookies()).delete(DEMO_COOKIE);
    return json({ ok: true, ...result });
  } catch (e) {
    return handleError(e);
  }
}
