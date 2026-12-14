import { getRepo } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { validateProfile } from "@/lib/profile";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";

/** NR-17: edit your own artist profile (RLS + guard trigger enforce ownership in Supabase mode). */
export async function PATCH(req: Request) {
  try {
    const viewer = await getViewer();
    if (!viewer) return json({ error: "Sign in first" }, 401);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const v = validateProfile(body);
    if (!v.ok) return json({ error: "Check the highlighted fields", errors: v.errors }, 400);
    const artwork_url = typeof body.artwork_url === "string" ? body.artwork_url : body.artwork_url === null ? null : undefined;
    if (artwork_url && !/^(https:\/\/|\/api\/artwork\/|http:\/\/(127\.0\.0\.1|localhost)[:/])/.test(artwork_url)) return json({ error: "Bad artwork URL" }, 400);
    return json({ artist: await (await getRepo()).updateMyArtist(viewer, { ...v.value, artwork_url }) });
  } catch (e) {
    return handleError(e);
  }
}

/** R3 onboarding: create your artist profile (name, artwork, bio, links) before your first upload. */
export async function POST(req: Request) {
  try {
    const viewer = await getViewer();
    if (!viewer) return json({ error: "Sign in first" }, 401);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const v = validateProfile(body);
    if (!v.ok) return json({ error: "Check the highlighted fields", errors: v.errors }, 400);
    const artwork_url = typeof body.artwork_url === "string" && body.artwork_url ? body.artwork_url : null;
    if (artwork_url && !/^(https:\/\/|\/api\/artwork\/|http:\/\/(127\.0\.0\.1|localhost)[:/])/.test(artwork_url)) return json({ error: "Bad artwork URL" }, 400);
    return json({ artist: await (await getRepo()).createMyArtist(viewer, { ...v.value, artwork_url }) }, 201);
  } catch (e) {
    return handleError(e);
  }
}
