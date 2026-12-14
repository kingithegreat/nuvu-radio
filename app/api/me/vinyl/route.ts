import { getRepo } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { getViewer } from "@/lib/session";
import { validateVinyl } from "@/lib/vinyl";

export const dynamic = "force-dynamic";

/** The signed-in artist's default record style. */
export async function GET() {
  try {
    const viewer = await getViewer();
    if (!viewer) return json({ error: "Sign in first" }, 401);
    return json({ vinyl: await (await getRepo()).myVinyl(viewer) });
  } catch (e) {
    return handleError(e);
  }
}

/** Save the artist's default record style. Only allowlisted options are accepted; null goes back to genre defaults. */
export async function PUT(req: Request) {
  try {
    const viewer = await getViewer();
    if (!viewer) return json({ error: "Sign in first" }, 401);
    const body = (await req.json().catch(() => ({}))) as { vinyl?: unknown };
    const v = validateVinyl(body.vinyl);
    if (!v.ok) return json({ error: v.error }, 400);
    await (await getRepo()).saveMyVinyl(viewer, v.value);
    return json({ vinyl: v.value });
  } catch (e) {
    return handleError(e);
  }
}
