# Supabase mode (NR-12 – NR-16)

Everything here runs on **free tiers**. Nothing below needs a card.

## What's tested, and where

| Piece | Local / CI proof |
|---|---|
| Magic-link auth (real GoTrue + Mailpit) | `scripts/e2e-supabase.mjs` → NR-12.auth |
| Uploads to Storage (signed upload URL, own-uid folder policy) | NR-12.upload |
| Live RLS (artist B vs artist A: rows, storage objects, status, role) | NR-12.rls |
| Auditor writes real verdicts (service key only in the auditor's env) | NR-13.verdict |
| Service-role key never in the build | `npm run check:bundle` (CI job 1) and NR-13.bundle |
| HLS made by ffmpeg in the auditor, uploaded to `tracks/hls/<id>/` | NR-14.hls, NR-14.play |
| Nightly schedule: SQL builder + pg_cron, idempotent | `tests/db/r2-backend.test.ts`, NR-15.cron |
| Google sign-in redirect (dummy client id) | NR-16.google |

CI job **supabase e2e (local stack)** runs `supabase start` on the GitHub runner and then `scripts/run-e2e-supabase.sh`.

## Going live: steps for Aden (in this order)

1. **Create the project.** Go to https://supabase.com/dashboard and choose New project on the Free plan (region: Sydney). Save the database password in your password manager.
2. **Apply the schema.** Run `supabase link --project-ref <ref>`, then `supabase db push`. That applies `supabase/migrations/*`, which include the storage bucket, the policies and the pg_cron job. Optionally run `supabase/seed.sql` once from the SQL editor to get the bundled TEST AUDIO catalogue.
3. **pg_cron.** Under Database → Extensions, check `pg_cron` is enabled. The migration enables it when it's available. Then confirm the job exists with `select * from cron.job` (look for `nuvu-nightly-schedule`, `5 11 * * *` UTC = 00:05 NZDT).
4. **Auth URLs.** Under Authentication → URL Configuration, set Site URL to the Vercel URL. Then add `https://<vercel-url>/auth/callback` to the redirect URLs.
5. **Google sign-in (NR-16), which needs YOUR Google OAuth client:**
   - In Google Cloud Console (https://console.cloud.google.com/apis/credentials), create an OAuth client ID of type *Web application*. Set its Authorised redirect URI to `https://<project-ref>.supabase.co/auth/v1/callback`.
   - In Supabase, go to Authentication → Providers → Google, paste the client ID and secret, and enable it.
   - In Vercel, set `NEXT_PUBLIC_GOOGLE_AUTH=on`. Until then the button stays hidden and magic link still works.
6. **Vercel env (web app):** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and optionally `NEXT_PUBLIC_SITE_URL`. **Do not** add `SUPABASE_SERVICE_ROLE_KEY` to Vercel. The web app doesn't use it.
7. **Auditor machine (kingsPc).** Set `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in that machine's shell env only. Keep them out of git; an untracked `auditor/.env` loaded by your shell is fine. Then run `node auditor/src/audit.mjs --supabase` (add `--hls-backfill` once to make HLS for already-approved tracks). It needs `ffmpeg`/`ffprobe` and `fpcalc`.
8. **First admin.** Sign in once, then in the SQL editor run `update profiles set role = 'admin' where id = (select id from auth.users where email = '<you>')`.

## Live project that already has round 1 (follow-up, 10 Dec 2026)

The live project already has round 1's 4 migrations, the seed, 200 schedule slots and the private `tracks` bucket. Apply only the round 2 migrations, in filename order:

1. `supabase/migrations/20261210020100_r2_backend.sql` (#5): HLS columns + guard, `schedule_builds`, `build_daily_schedule`, pg_cron `nuvu-nightly-schedule`, `record_play` (dedupe, direct insert on plays revoked), Storage policy "public audio of public tracks", HLS MIME types on `tracks`.
2. `supabase/migrations/20261210030100_r2_features.sql` (#6): profile checks + guard, public `artwork` bucket + policies, `artist_track_stats`, `app_settings`, `takedown_requests`, `outbox`, `resolve_takedown`, `daily_summaries`, `generate_daily_summary`, pg_cron `nuvu-daily-summary`.
3. `supabase/migrations/20261210040100_r2_live_baseline.sql` (#7): moves the round 2 `seed.sql` HLS update for the bundled Streetlight TEST AUDIO into a migration (seed.sql is not applied by `db push`), and makes the `tracks` bucket step idempotent without changing private/public.

With the CLI: run `supabase migration list` first, to see which versions the live project has recorded. If round 1 was applied through the SQL editor rather than the CLI, the history table may be empty and `db push` would try to re-run round 1. In that case either run `supabase migration repair --status applied 20261210000100 20261210000200 20261210000300 20261210000400`, or paste the three round 2 files into the SQL editor in the order above. Don't re-run `seed.sql`.

## Free-tier limits to watch

- **Storage: 1 GB.** Each track stores its MP3 *and* its HLS rendition:
  - MP3 at 128 kbps is about 0.96 MB/min; HLS (AAC 96 kbps, fMP4) is about 0.73 MB/min.
  - A 4-minute track is about **6.8 MB**, so 1 GB holds about **145 tracks** (about 85 with 320 kbps MP3s).
- **Egress: 5 GB/month.** On-demand listening and the live loop both stream from Storage. At about 1 MB/min that's roughly 5,000 listener-minutes a month before overage. The bundled test audio is served by Vercel, not Supabase.
- **Inactivity pause.** Free projects pause after 7 days with no activity. The nightly pg_cron job runs *inside* the database, but Supabase counts API activity. A paused project needs a manual restore from the dashboard.
- **Auth email.** The built-in SMTP is rate-limited (a few emails an hour), which is fine for testing. Real volume needs a custom SMTP; that's deferred, so no paid email.
- **Vercel Hobby cron.** Runs once a day with loose timing. It's only used in demo mode; Supabase mode uses pg_cron.
