import { getRepo } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const viewer = await getViewer();
    if (viewer?.role !== "admin") return json({ error: "Admins only" }, 403);
    await (await getRepo()).deleteExplicitWindow(viewer, (await ctx.params).id);
    return json({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
