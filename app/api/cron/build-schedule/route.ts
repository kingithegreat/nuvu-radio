import { getRepo, RepoError } from "@/lib/data/repo";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * NR-15 nightly schedule build (Vercel Cron, Hobby = once a day; see vercel.json).
 * Idempotent per NZ day. If it fails nothing is replaced and the station keeps looping the last build.
 * Supabase mode: the build runs inside Postgres via pg_cron, so this route just reports that.
 * Auth: Vercel sends "Authorization: Bearer $CRON_SECRET" when CRON_SECRET is set in the project env.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return json({ error: "CRON_SECRET not configured" }, 503);
  if (req.headers.get("authorization") !== `Bearer ${secret}`) return json({ error: "Unauthorized" }, 401);
  const force = new URL(req.url).searchParams.get("force") === "1";
  try {
    const repo = await getRepo();
    const res = await repo.runNightlyBuild({ force });
    // NR-19: demo mode writes the daily summary in the same daily run (Hobby cron budget); Supabase mode uses pg_cron.
    const summary = repo.mode === "demo" ? (await repo.generateSummary("cron")).summary_date : "pg_cron";
    return json({ ...res, summary });
  } catch (e) {
    const status = e instanceof RepoError ? e.status : 500;
    return json({ status: "failed", kept_previous_build: true, error: e instanceof Error ? e.message : String(e) }, status);
  }
}
