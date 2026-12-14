import { getRepo } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { getViewer } from "@/lib/session";
import { UUID_RE } from "@/lib/summary";
import { validateVinyl } from "@/lib/vinyl";

export const dynamic = "force-dynamic";

/** Optional per-track record style override. Only the owning artist (or an admin) can change it (RLS in Supabase mode). */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const viewer = await getViewer();
    if (!viewer) return json({ error: "Sign in first" }, 401);
    const { id } = await params;
    if (!UUID_RE.test(id)) return json({ error: "Track not found" }, 404);
    const body = (await req.json().catch(() => ({}))) as { vinyl?: unknown };
    const v = validateVinyl(body.vinyl);
    if (!v.ok) return json({ error: v.error }, 400);
    await (await getRepo()).setTrackVinyl(viewer, id, v.value);
    return json({ vinyl: v.value });
  } catch (e) {
    return handleError(e);
  }
}
