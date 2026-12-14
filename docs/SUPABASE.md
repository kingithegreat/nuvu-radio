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
| Quota (HTTP 429), Storage needs a track row, takedown rate limit, internal functions closed | R3.quota, R3.storage, R3.takedown-rate, R3.rpc-closed |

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

The live project already has round 1's 4 migrations, the seed, 200 schedule slots and the private `tracks` bucket. Apply only the round 2 migrations and then the round 3 hardening one, in filename order (steps 1 to 4):

1. `supabase/migrations/20261210020100_r2_backend.sql` (#5): HLS columns + guard, `schedule_builds`, `build_daily_schedule`, pg_cron `nuvu-nightly-schedule`, `record_play` (dedupe, direct insert on plays revoked), Storage policy "public audio of public tracks", HLS MIME types on `tracks`.
2. `supabase/migrations/20261210030100_r2_features.sql` (#6): profile checks + guard, public `artwork` bucket + policies, `artist_track_stats`, `app_settings`, `takedown_requests`, `outbox`, `resolve_takedown`, `daily_summaries`, `generate_daily_summary`, pg_cron `nuvu-daily-summary`.
3. `supabase/migrations/20261210040100_r2_live_baseline.sql` (#7): moves the round 2 `seed.sql` HLS update for the bundled Streetlight TEST AUDIO into a migration (seed.sql is not applied by `db push`), and makes the `tracks` bucket step idempotent without changing private/public.
4. `supabase/migrations/20261214070000_hardening_r3.sql` (hardening-r3): security and performance hardening, per-artist upload quotas and a takedown rate limit. **Apply it last**: it uses `app_settings` (from step 2) and the `takedown_requests` table. See "Round 3 hardening" below.

With the CLI: run `supabase migration list` first, to see which versions the live project has recorded. If round 1 was applied through the SQL editor rather than the CLI, the history table may be empty and `db push` would try to re-run round 1. In that case either run `supabase migration repair --status applied 20261210000100 20261210000200 20261210000300 20261210000400`, or paste the three round 2 files into the SQL editor in the order above. Don't re-run `seed.sql`.

## Round 3 hardening (`20261214070000_hardening_r3.sql`)

One new, additive migration. No earlier migration was edited, and it changes no rows. It is safe to run twice. It fixes everything the Supabase security and performance advisors flagged, plus the two abuse holes found in the launch audit.

| Area | What changed | Advisor / audit finding |
|---|---|---|
| search_path | `guard_profile_role`, `guard_track_status` (and `guard_track_hls`, `guard_artist_profile`) now have a fixed `search_path = public` | `function_search_path_mutable` |
| Function access | Trigger and helper functions are no longer callable through the API by `anon` or signed-in users (`handle_new_user`, the `guard_*` triggers, `takedown_clears_schedule`, `takedown_to_outbox`, search triggers, `app_limit`). Admin RPCs (`build_daily_schedule`, `resolve_takedown`, `generate_daily_summary`, `artist_track_stats`) lose `anon` and keep signed-in + service role (they check `is_admin()` inside). | `anon_/authenticated_security_definer_function_executable` |
| Kept on purpose | `is_admin`, `owns_artist`, `track_is_public` (RLS policies call them as the visitor, so the visitor needs EXECUTE; they only reveal the caller's own status), `search_catalog` and `record_play` (the app calls these as RPC) | These advisor warnings remain and are expected |
| RLS speed | `auth.uid()` is now `(select auth.uid())` in every policy and in `is_admin` / `owns_artist`, including the Storage own-folder policies. Same rules, evaluated once per query | `auth_rls_initplan` |
| Indexes | Added for the 4 flagged foreign keys (`artists.owner_id`, `schedule.track_id`, `uploads.track_id`, `uploads.uploader_id`) and for the round 2 takedown keys | `unindexed_foreign_keys` |
| Upload quota | Enforced by database triggers (below) | no per-artist limit |
| Storage bypass | The Storage upload policy now also requires a `tracks` row you own with that exact file path. Before, any signed-in user could push files straight into Storage and skip the quota. The app already creates the track first, so normal uploads are unchanged | quota could be bypassed |
| Takedown rate limit | Database trigger (below) | open anonymous form |

### Limits (free tier: 1 GB Storage, about 145 four-minute tracks)

| Setting key in `app_settings` | Default | Meaning |
|---|---|---|
| `quota_pending_per_artist` | 5 | tracks waiting for review per artist |
| `quota_active_tracks_per_artist` | 20 | live + waiting tracks per artist (rejected and taken-down tracks don't count) |
| `quota_bytes_per_artist` | 104857600 (100 MB) | total MP3 bytes of an artist's live + waiting tracks. HLS adds about 0.76x on top, so one maxed-out artist uses about 176 MB of the 1 GB |
| `quota_pending_global` | 60 | tracks waiting for review across the whole station (stops sign-up floods; admins review the queue) |
| `takedown_per_email_hour` | 3 | takedown requests per email address per hour (case-insensitive) |
| `takedown_global_hour` | 60 | takedown requests per hour site-wide (the database has no IP address, so this stands in for a per-IP limit) |

Admins, the service role (the auditor) and direct SQL sessions (pg_cron, the SQL editor) are never limited. When a limit is hit the API answers HTTP 429 with a plain-English message, and the upload or takedown form shows it. An upload that fails the storage-bytes check also removes its empty pending track.

Change a limit without a migration, in the SQL editor:

```sql
insert into app_settings (key, value) values ('quota_bytes_per_artist', '157286400')
  on conflict (key) do update set value = excluded.value;
```

Remove the row to go back to the default. A non-numeric value is ignored (the default is used).

### Known gaps this does not close
- **Deleted tracks leave their audio file behind.** An artist can delete their own track row (that is a feature), which frees quota, but the file stays in Storage. A determined abuser could loop upload, delete, upload. The fix is a periodic orphan sweep on the auditor machine (service role): list `tracks/<uid>/*` objects with no matching `tracks.storage_path` and remove them. Not built yet.
- **Takedown spam from many emails.** The per-email limit is easy to dodge; the site-wide 60 per hour cap bounds the damage, and it also means a flood could briefly block genuine claimants. Add a captcha if this ever happens.
- **Sign-up floods.** Creating accounts is only limited by Supabase Auth's own email rate limit. The site-wide waiting cap keeps the review queue and Storage bounded.
- **Demo mode** (no Supabase env vars) does not enforce these limits. Never deploy without the Supabase env vars set.

## Free-tier limits to watch

- **Storage: 1 GB.** Each track stores its MP3 *and* its HLS rendition:
  - MP3 at 128 kbps is about 0.96 MB/min; HLS (AAC 96 kbps, fMP4) is about 0.73 MB/min.
  - A 4-minute track is about **6.8 MB**, so 1 GB holds about **145 tracks** (about 85 with 320 kbps MP3s).
- **Egress: 5 GB/month.** On-demand listening and the live loop both stream from Storage. At about 1 MB/min that's roughly 5,000 listener-minutes a month before overage. The bundled test audio is served by Vercel, not Supabase.
- **Inactivity pause.** Free projects pause after 7 days with no activity. The nightly pg_cron job runs *inside* the database, but Supabase counts API activity. A paused project needs a manual restore from the dashboard.
- **Auth email.** The built-in SMTP is rate-limited (a few emails an hour), which is fine for testing. Real volume needs a custom SMTP; that's deferred, so no paid email.
- **Vercel Hobby cron.** Runs once a day with loose timing. It's only used in demo mode; Supabase mode uses pg_cron.
