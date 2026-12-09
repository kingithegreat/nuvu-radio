import { getRepo } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { getNowPlaying } from "@/lib/now-playing";

export const dynamic = "force-dynamic";

/** Virtual-live clock: current track + server time + offset + up-next. ?at=<ms> previews another instant (±24 h). */
export async function GET(req: Request) {
  try {
    const at = Number(new URL(req.url).searchParams.get("at"));
    const now = Date.now();
    const when = Number.isFinite(at) && at > 0 && Math.abs(at - now) < 86_400_000 ? at : now;
    return json(await getNowPlaying(await getRepo(), when));
  } catch (e) {
    return handleError(e);
  }
}
