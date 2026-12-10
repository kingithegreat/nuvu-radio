# Nuvu Radio, round 2 evidence pack (NR-24)

Generated 10 Dec 2026 (NZDT). Everything here was run on free tiers only: a local Supabase stack (`supabase start`) and a local production build. **No Vercel deploy yet (still held), no paid APIs, no card, no domain.** Only generated TEST AUDIO is used. Longwhite420 stays unpublished.

## PRs (stacked; nothing merged)
| PR | Branch | Base | Tickets | CI |
|---|---|---|---|---|
| #5 | `r2-supabase` | `demo-deploy` (#1–#4 combined) | NR-12, NR-13, NR-14, NR-15, NR-16 | lint·typecheck·test·build ✅, supabase e2e (local stack) ✅ |
| #6 | `r2-features` | `r2-supabase` (#5) | NR-17 – NR-23 | lint·typecheck·test·build ✅, supabase e2e (local stack) ✅ |
| #7 | `r2-evidence` | `r2-features` (#6) | NR-24 | see PR |

`demo-deploy` is unchanged (head 23dacc8 = `main` + #1 + #2 + #3 + #4). The full round 2 demo candidate is the tip of `r2-evidence`.

## Test counts
- `npm test` against real Postgres 17 (with the Supabase shim): **81/81** across 12 files. That covers RLS, search, the R2 backend and features, the auditor including HLS, the schedule builder, the nightly build, validation and the live DJ hook.
- **Supabase e2e** (`scripts/e2e-supabase.mjs`, real GoTrue, Storage, PostgREST, pg_cron, Mailpit): **16/16**. Log: `docs/evidence/r2/e2e-supabase.json`. It runs in CI as job *supabase e2e (local stack)*.
- **Demo-mode A1–A9 rerun** (`scripts/evidence.mjs`): A1, A2, A3 (+takedown), A5, A6, A7 and A9 all pass. Log: `docs/evidence/r2/e2e-run.log`.
- **Demo-mode R2 checks** (`scripts/evidence-r2.mjs`): **9/9**. Log: `docs/evidence/r2/demo-r2.log`.
- `npm run check:bundle`: PASS (no service-role key, service_role JWT or sb_secret key anywhere in `.next`).

## Lighthouse (mobile, local production build, demo mode)
| Page | Perf / A11y / Best practices / SEO |
|---|---|
| `/` | 100 / 100 / 100 / 100 |
| `/artist/streetlight-records` | 100 / 100 / 100 / 100 |
| `/track/a000…0001` | 100 / 100 / 100 / 100 |
| `/search?q=glow` | 100 / 100 / 100 / 100 |
| `/takedown` | 100 / 100 / 100 / 100 |
| `/signin` | 100 / 100 / 100 / 100 |

LCP is 0.8 s, CLS 0 and TBT 30–60 ms. The HTML reports are in `/workspace/nuvu-radio-shots/r2/lighthouse/` (on the box). Two fixes found in this round:
- A hydration warning on the home "up next" countdown.
- The mobile header and hero were 7–25 px wider than 390 px.

## Screenshots
There are 58 PNGs (1440 desktop and 390 mobile, plus OG cards) in `/workspace/nuvu-radio-shots/r2/`. A selection is in `docs/evidence/r2/shots/`.

## A1–A9 rerun
| # | Result | Proof |
|---|---|---|
| A1 two listeners in sync (±2 s) | ✅ max delta 0.59 s, 30 s apart, auto-advance | e2e-run.log |
| A2 uploads land pending | ✅ demo; ✅ Supabase (NR-12.upload, pending-hidden 404) | e2e-run.log, e2e-supabase.json |
| A3 approve → on air; takedown removes | ✅ demo; ✅ Supabase (NR-12.admin, NR-20.takedown) | both |
| A4 artist A can't touch B | ✅ DB tests; ✅ **live** RLS on the local Supabase stack (NR-12.rls, NR-17.profile) | rls.test.ts, e2e-supabase.json |
| A5 typo search | ✅ "stretlight" → Streetlight Records | e2e-run.log |
| A6 auditor verdicts | ✅ demo; ✅ **Supabase write leg now done** (NR-13.verdict: approve, -14.4 LUFS, status stays pending) | e2e-supabase-auditor.log |
| A7 station keeps playing with auditor off | ✅ | e2e-run.log |
| A8 deploy + $0 audit | ⏸ **held** (no Vercel deploy until Aden's Supabase account is ready) | — |
| A9 rights questions required | ✅ | e2e-run.log |

## NR-12 – NR-23 checklist
| Ticket | Status | Proof |
|---|---|---|
| NR-12 Supabase mode e2e (auth, Storage uploads, live RLS, admin) + local Supabase in CI | ✅ | NR-12.auth/upload/pending-hidden/rls/admin; CI job *supabase e2e (local stack)* green on #5 and #6 |
| NR-13 auditor real verdicts; service key only on the auditor machine; bundle check | ✅ | NR-13.verdict, NR-13.bundle, `npm run check:bundle` in CI job 1; the web app has no service-key code path |
| NR-14 HLS (ffmpeg in the auditor) + MP3 fallback, hls.js | ✅ | NR-14.hls (8 files in `tracks/hls/<id>/`), NR-14.play (hls.js; blocked HLS → mp3-fallback), NR-14.demo-auto/blocked, auditor HLS unit test |
| NR-15 nightly schedule (genre balance, N/M no-repeat, 24h+, idempotent, failure keeps last build) | ✅ | r2-backend.test.ts (7), r2-nightly.test.ts, NR-15.cron (pg_cron `5 11 * * *`, built→exists, 26 h), NR-15.demo-cron (Vercel cron route, 401 without secret) |
| NR-16 Google sign-in next to the magic link | ✅ (config) / ⏳ live needs Aden's OAuth client | NR-16.google: redirect reaches accounts.google.com with the dummy client ID; stopped there |
| NR-17 profile editing (artwork, bio, socials) + RLS test | ✅ | r2-features DB tests (5), NR-17.profile (live), NR-17.demo |
| NR-18 anonymous plays (no PII, dedupe) + stats 7/30 days | ✅ | NR-18.stats (dedupe; direct insert denied; page total = DB), NR-18.demo-dedupe, DB test |
| NR-19 daily summary row + markdown, no email | ✅ | NR-19.summary (pg_cron `nuvu-daily-summary`), DB test, admin screenshot |
| NR-20 takedown → row → outbox (placeholder address, no email key) → one-click remove | ✅ | NR-20.takedown (live), NR-20.demo, DB tests (3) |
| NR-21 PWA install prompt + Media Session | ✅ | NR-21.pwa: CDP `getInstallabilityErrors` = [], banner shown, mediaSession playing with metadata; iOS hint screenshot |
| NR-22 share links + OG images + Web Share | ✅ | NR-22.share (live), NR-22.demo (OG PNG; copy-link fallback; Longwhite420 404 + generic card) |
| NR-23 live DJ hook, design only, flag off, empty-URL test, no VPS | ✅ | docs/LIVE_DJ.md, tests/r2-features.test.ts ("player ignores an empty live URL"), NR-23.flag-off |
| NR-24 evidence pack | ✅ | this file |

## Free-tier limits flagged
- **Supabase Storage is 1 GB.** MP3 at 128 kbps is about 0.96 MB/min and HLS (AAC 96k fMP4) about 0.73 MB/min. A 4-minute track takes about **6.8 MB**, so the free tier holds **about 145 tracks** (about 85 if uploads are 320 kbps).
- **Supabase egress is 5 GB/month**, roughly 5,000 listener-minutes streamed from Storage. Bundled test audio is served by Vercel instead.
- **Supabase free projects pause after 7 idle days** and must be restored by hand from the dashboard.
- **Built-in auth email is rate-limited** to a few an hour. Custom SMTP is deferred.
- **Vercel Hobby cron runs once a day** with loose timing. It's only used in demo mode; Supabase mode uses pg_cron.
- **Vercel functions** don't transcode: HLS is made on the auditor machine.

## Deferred / not proven here
- A8 deploy and $0 audit: held until Aden's Supabase account is ready (NR-10 held).
- Real device playback (Safari iOS native HLS, Android lock screen, the real Web Share sheet) hasn't been tested. Headless Chrome covered hls.js, MP3 fallback, Media Session metadata and the copy-link fallback.
- Chrome 156's built-in HLS failed on signed cross-origin fMP4. That's why the player prefers hls.js whenever MSE is available and uses native HLS only where MSE is missing.
- Real email sending (outbox stays `queued`), the live DJ runtime switch and any VPS all wait on Aden.

## Needed from Aden
1. A free Supabase project, then the steps in `docs/SUPABASE.md`: `supabase link` + `db push`, check pg_cron, set the auth URLs, and make himself the first admin.
2. A Google OAuth client (Web), with its client ID and secret entered in Supabase → Auth → Providers → Google, and `NEXT_PUBLIC_GOOGLE_AUTH=on` set in Vercel.
3. The go-ahead to un-hold NR-10 (Vercel deploy, Hobby).
4. On kingsPc, the service-role key in the auditor's shell env only, plus ffmpeg and fpcalc installed.
5. The real takedown inbox address (it's currently `takedown@nuvu-radio.invalid`) and, later, a decision on a free email sender.
