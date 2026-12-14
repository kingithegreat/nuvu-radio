import { getRepo, type AdminAction } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const viewer = await getViewer();
    if (viewer?.role !== "admin") return json({ error: "Admins only" }, 403);
    const { action, reason } = (await req.json().catch(() => ({}))) as { action?: AdminAction; reason?: string };
    if (!action || !["approve", "reject", "takedown", "mark-explicit", "mark-clean"].includes(action)) return json({ error: "Unknown action" }, 400);
    const why = typeof reason === "string" ? reason.trim().slice(0, 300) : "";
    if ((action === "reject" || action === "takedown") && !why) return json({ error: "A reason is required" }, 400);
    const track = await (await getRepo()).adminAction(viewer, (await ctx.params).id, action, why || null);
    return json({ track: { id: track.id, status: track.status, takedown_at: track.takedown_at, explicit: Boolean(track.explicit) } });
  } catch (e) {
    return handleError(e);
  }
}
