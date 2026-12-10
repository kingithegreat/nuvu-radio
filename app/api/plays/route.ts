import { getRepo } from "@/lib/data/repo";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * Anonymous play count (NR-18). No PII: just a random per-device id kept in localStorage — no IP, no user id,
 * no user agent. Same device + same track within 10 minutes counts once.
 */
export async function POST(req: Request) {
  const { track_id, client } = (await req.json().catch(() => ({}))) as { track_id?: string; client?: string };
  if (typeof track_id !== "string" || !/^[0-9a-f-]{36}$/i.test(track_id)) return json({ ok: false }, 400);
  const counted = await (await getRepo()).recordPlay(track_id, typeof client === "string" ? client.replace(/[^a-z0-9-]/gi, "").slice(0, 64) : null).catch(() => false);
  return json({ ok: true, counted });
}
