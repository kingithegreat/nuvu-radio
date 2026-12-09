import { getRepo } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const viewer = await getViewer();
    if (viewer?.role !== "admin") return json({ error: "Admins only" }, 403);
    const { hours, noRepeatWithin } = (await req.json().catch(() => ({}))) as { hours?: number; noRepeatWithin?: number };
    return json(await (await getRepo()).buildSchedule(viewer, { hours: Number(hours) || undefined, noRepeatWithin: Number(noRepeatWithin) || undefined }));
  } catch (e) {
    return handleError(e);
  }
}
