import { getRepo } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { validateTakedown } from "@/lib/takedown";

export const dynamic = "force-dynamic";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_REQUESTS = 5;
const hits = new Map<string, number[]>();

function isRateLimited(ip: string, now = Date.now()): boolean {
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_REQUESTS) { hits.set(ip, recent); return true; }
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 500) {
    for (const [k, v] of hits) if (v.every((t) => now - t >= WINDOW_MS)) hits.delete(k);
  }
  return false;
}

/** NR-20: public takedown request -> takedown_requests row -> outbox row to the takedown inbox. */
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (typeof body.website === "string" && body.website) return json({ ok: true }); // honeypot
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
    if (isRateLimited(ip)) return json({ error: "Too many requests. Please wait a few minutes and try again." }, 429);
    const v = validateTakedown(body);
    if (!v.ok) return json({ error: "Check the highlighted fields", errors: v.errors }, 400);
    const res = await (await getRepo()).submitTakedown(v.value);
    return json({ ok: true, id: res.id, matched: Boolean(res.track_id) });
  } catch (e) {
    return handleError(e);
  }
}
