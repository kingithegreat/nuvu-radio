import { getRepo } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";

/** NR-20 one-click: remove the matched track (leaves rotation immediately) or dismiss the request. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const viewer = await getViewer();
    if (viewer?.role !== "admin") return json({ error: "Admins only" }, 403);
    const { action } = (await req.json().catch(() => ({}))) as { action?: string };
    if (action !== "remove" && action !== "dismiss") return json({ error: "Unknown action" }, 400);
    await (await getRepo()).resolveTakedown(viewer, (await ctx.params).id, action);
    return json({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
