import { getRepo } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { validateTakedown } from "@/lib/takedown";

export const dynamic = "force-dynamic";

/** NR-20: public takedown request -> takedown_requests row -> outbox row to the takedown inbox (placeholder; nothing is emailed). */
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (typeof body.website === "string" && body.website) return json({ ok: true }); // honeypot
    const v = validateTakedown(body);
    if (!v.ok) return json({ error: "Check the highlighted fields", errors: v.errors }, 400);
    const res = await (await getRepo()).submitTakedown(v.value);
    return json({ ok: true, id: res.id, matched: Boolean(res.track_id) });
  } catch (e) {
    return handleError(e);
  }
}
