import { getRepo } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";

/** NR-19: (re)generate today's daily summary row. Nightly it's pg_cron (Supabase) or the Vercel cron route (demo). */
export async function POST() {
  try {
    const viewer = await getViewer();
    if (viewer?.role !== "admin") return json({ error: "Admins only" }, 403);
    return json(await (await getRepo()).generateSummary(viewer));
  } catch (e) {
    return handleError(e);
  }
}
