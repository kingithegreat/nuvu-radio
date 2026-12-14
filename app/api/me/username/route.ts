import { getRepo } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request) {
  try {
    const viewer = await getViewer();
    if (!viewer) return json({ error: "Sign in to update your username" }, 401);
    const body = (await req.json().catch(() => ({}))) as { username?: unknown };
    const raw = typeof body.username === "string" ? body.username.trim().replace(/\s+/g, " ") : "";
    if (raw.length < 2 || raw.length > 40) {
      return json({ error: "Username must be between 2 and 40 characters." }, 400);
    }
    const res = await (await getRepo()).updateUsername(viewer, raw);
    return json({ username: res.displayName });
  } catch (e) {
    return handleError(e);
  }
}
