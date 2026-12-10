import { getRepo } from "@/lib/data/repo";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Anonymous play log (no PII: a random per-device id hash). */
export async function POST(req: Request) {
  const { track_id, client } = (await req.json().catch(() => ({}))) as { track_id?: string; client?: string };
  if (typeof track_id !== "string") return json({ ok: false }, 400);
  await (await getRepo()).recordPlay(track_id, typeof client === "string" ? client.replace(/[^a-z0-9-]/gi, "").slice(0, 64) : null).catch(() => {});
  return json({ ok: true });
}
