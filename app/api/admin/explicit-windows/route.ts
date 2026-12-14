import { getRepo } from "@/lib/data/repo";
import { validateWindow } from "@/lib/explicit";
import { handleError, json } from "@/lib/http";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";

/** R3: admins mark explicit-friendly time slots on the live station (NZ time). */
export async function POST(req: Request) {
  try {
    const viewer = await getViewer();
    if (viewer?.role !== "admin") return json({ error: "Admins only" }, 403);
    const v = validateWindow(await req.json().catch(() => ({})));
    if (!v.ok) return json({ error: v.error }, 400);
    return json({ window: await (await getRepo()).addExplicitWindow(viewer, v.value) }, 201);
  } catch (e) {
    return handleError(e);
  }
}
