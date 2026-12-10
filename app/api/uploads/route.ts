import { getRepo } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { getViewer } from "@/lib/session";
import { validateUpload } from "@/lib/validation";

export const dynamic = "force-dynamic";

/** Creates a PENDING track (A2) after server-side rights validation (A9), then returns a signed upload target. */
export async function POST(req: Request) {
  try {
    const viewer = await getViewer();
    if (!viewer) return json({ error: "Sign in to upload" }, 401);
    const body = await req.json().catch(() => ({}));
    const v = validateUpload(body);
    if (!v.ok) return json({ error: "Please fix the highlighted fields", errors: v.errors }, 400);
    const { track, upload } = await (await getRepo()).createPendingTrack(viewer, v.value);
    return json({ track: { id: track.id, status: track.status, title: track.title }, upload }, 201);
  } catch (e) {
    return handleError(e);
  }
}
