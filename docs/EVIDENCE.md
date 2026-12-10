# Nuvu Radio MVP: evidence pack (NR-11)

Built by Commit Cat on 10 Dec 2026 (NZDT) from the Maestro Pack ticket package (GO from Aden, 10 Dec 2026). Chief Keef audits this before Aden.

## Links
| What | Link | Tickets | CI |
|---|---|---|---|
| Repo (public) | https://github.com/kingithegreat/nuvu-radio | NR-0 (scaffold on `main`) | ✅ [main push run](https://github.com/kingithegreat/nuvu-radio/actions/runs/48289220515) |
| PR #1 | https://github.com/kingithegreat/nuvu-radio/pull/1 | NR-1 schema + RLS, NR-6 search SQL | ✅ [run](https://github.com/kingithegreat/nuvu-radio/actions/runs/48289713850) |
| PR #2 | https://github.com/kingithegreat/nuvu-radio/pull/2 | NR-9 auditor | ✅ [run](https://github.com/kingithegreat/nuvu-radio/actions/runs/48290108605) |
| PR #3 | https://github.com/kingithegreat/nuvu-radio/pull/3 | NR-2, NR-3, NR-4, NR-5, NR-6 UI, NR-7, NR-8 | ✅ [run](https://github.com/kingithegreat/nuvu-radio/actions/runs/48294897977) |
| PR #4 | https://github.com/kingithegreat/nuvu-radio/pull/4 | NR-11 evidence pack (this file) | see PR |
| Live URL | **HELD**: NR-10 is paused until Aden's free Supabase account is ready (instruction from Maestro Pack/Chief) | NR-10 | n/a |

Every PR is open against `main`. None are merged and auto-merge is off, so merging needs Aden's yes. The three code PRs don't depend on each other: a local merge of #1 + #2 + #3 passes **45/45 tests**, typecheck and lint (`integration-tests.log`).

CI on each PR runs lint, typecheck, vitest (with a real Postgres 17 service for the RLS/search tests and apt ffmpeg + fpcalc for the auditor tests) and `next build`.

## How the evidence was produced
- Local **production build** (`next build && next start`) in **demo mode**, which uses in-memory/JSON data and the bundled test audio. No Supabase project exists yet.
- `scripts/evidence.mjs` (headless Chrome via playwright-core) drove the real UI and APIs and wrote `docs/evidence/e2e-run.log` (JSON lines, run 10 Dec 2026, 12:44 am NZDT) plus screenshots at **1440 desktop** and **390 mobile**.
- DB/RLS proof: `tests/db/*.test.ts` against real Postgres 17 (locally and in CI) with a small Supabase auth shim.
- Lighthouse 13, mobile form factor (default), against the same local production build.

## A1–A9 checklist
| # | Criterion | Status | Proof |
|---|---|---|---|
| A1 | Two browsers 30 s apart show the same track at the same offset (±2 s) | **PASS** | e2e-run.log `A1`: browser A (desktop) tuned in, browser B (mobile) 30 s later. Real `<audio>.currentTime` deltas are below; it also auto-advanced to the next track together. Screenshots `a1-browser-a-desktop-1440.png`, `a1-browser-b-mobile-390.png`. Unit: `tests/station.test.ts` "two listeners 30 s apart get the same track at the shared offset" |
| A2 | Artist uploads an MP3; it appears pending and is NOT playable until approved | **PASS** | e2e `A2`: track 78806734-ddd5-4d24-9cbf-9e907cf98bd3 status=`pending`, public `/api/audio/<id>` → **404**, not in the station queue; `a2-upload-pending-*.png`, `a2-my-tracks-pending-*.png`. DB: `A2: artist upload lands pending even if it claims approved, and the public cannot see it` (PR #1 CI) |
| A3 | Admin approves → track appears in the next schedule build and plays | **PASS** | e2e `A3`: approve + build put it in **64 future slots**; `/api/now-playing?at=<first slot 2026-12-09T11:47:46.095Z>` → "Demo Upload (Test Audio)"; public audio → **206** (range stream). Takedown: future slots left **0**, audio → **404**. `a3-schedule-built-desktop-1440.png`, `admin-after-takedown-desktop-1440.png`. Unit: `A3: a newly approved track is included in the next build`; DB: `A3 (DB layer): admin approves -> schedulable; takedown clears upcoming schedule slots and hides it` |
| A4 | Artist A cannot edit/delete artist B's track (RLS test passes) | **PASS** | `tests/db/rls.test.ts`: "A4: artist A cannot update artist B's track", "A4: artist A cannot delete artist B's track", plus profile edit/delete and re-parenting cases; 15 RLS tests green in [PR #1 CI](https://github.com/kingithegreat/nuvu-radio/actions/runs/48289713850) (Postgres 17 service) |
| A5 | Search "streetlight" with a typo returns the right artist/tracks | **PASS** | SQL: `search_catalog('stretlight')` → Streetlight Records (score 0.77) first, then its 6 tracks (CI log, PR #1). UI e2e `A5`: top artist "Streetlight Records", 6 track hits; `search-stretlight-*.png` |
| A6 | Auditor processes a pending upload: writes loudness, fingerprint, tags, verdict; silent/corrupt file rejected with reason | **PASS (demo DB) · Supabase write BLOCKED** | PR #2 CI: "good file gets verdict + loudness/peak/silence metrics + local fingerprint (AcoustID off)", "silent file is rejected with a reason", "corrupt file is rejected with a reason", "writes verdicts for pending tracks but never auto-approves (status stays pending)". In the e2e run the auditor processed the real upload: verdict `approve` (recommendation), −14.4 LUFS, fingerprint sha256 stored, track status stayed **pending** (`admin-queue-auditor-verdict-desktop-1440.png`). The `--supabase` write path is coded but can't run until a Supabase project exists |
| A7 | With the auditor off, the station keeps playing and uploads queue | **PASS** | e2e `A7`: auditor not running, upload status pending, `/api/now-playing` still serving a current track; admin queue shows "Auditor hasn't run yet" (`admin-queue-before-auditor-desktop-1440.png`). Unit: "A7: keeps playing past the end of the last build by looping it" |
| A8 | $0 spent: no paid API keys configured; free tiers only | **HELD** (deploy + $0 audit on hold per instruction) | Pre-check: `.env.example` lists only Supabase free-tier keys, the storage driver, AcoustID **off** and optional *local* Ollama. No paid keys exist anywhere and no card was entered. Nothing is deployed. The live env-var audit runs with NR-10 |
| A9 | Rights checkboxes required to submit; Terms page linked | **PASS** | e2e `A9`: submit disabled without rights answers = true; API → **400** with `rights_owner_ok`, `ai_made`, `accept_licence` errors; Terms link visible = true. `a9-upload-locked-mobile-390.png`, `terms-mobile-390.png`. Unit: `tests/validation.test.ts` "A9: …" (4 tests). DB: CHECK `tracks_rights_owner_required` |

### A1 samples (real audio clocks, same instant)
| sample | browser A track @ time | browser B track @ time | same track | delta |
|---|---|---|---|---|
| 1 | 03 @ 38.58 s | 03 @ 39.38 s | yes | 0.806 s |
| 2 | 03 @ 40.58 s | 03 @ 41.38 s | yes | 0.803 s |
| 3 | 03 @ 42.58 s | 03 @ 43.39 s | yes | 0.805 s |
| after-auto-advance-1 | 02 @ 7.14 s | 02 @ 7.38 s | yes | 0.236 s |
| after-auto-advance-2 | 02 @ 9.15 s | 02 @ 9.38 s | yes | 0.238 s |

## Lighthouse (mobile, local production build)
| page | perf | a11y | best practices | SEO | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|
| / | 100 | 100 | 100 | 100 | 0.8 s | 30 ms | 0 |
| /artist/streetlight-records | 100 | 100 | 100 | 100 | 0.8 s | 40 ms | 0 |
| /search?q=stretlight | 100 | 100 | 100 | 100 | 0.8 s | 30 ms | 0 |
| /upload | 100 | 100 | 100 | 100 | 0.8 s | 30 ms | 0 |
| /terms | 100 | 100 | 100 | 100 | 0.8 s | 30 ms | 0 |

The target was performance ≥ 85 and accessibility ≥ 90: **met on every page**. Full HTML reports are on the shared box at `/workspace/nuvu-radio-shots/lighthouse/`.

## Auditor run log (folder mode, synthetic fixtures)
```
# nuvu-auditor start 2026-12-09T11:18:20.104Z · acoustid_lookup=off · auto_approve=never
{"file":"corrupt.mp3","verdict":"reject","loudness_lufs":null,"peak_db":null,"silence_s":null,"decode_ok":false,"duration_s":null,"reasons":["Decode failed: /workspace/nuvu-radio/auditor/.work/fixtures/corrupt.mp3: Invalid data found when processing input"]}
{"file":"good.mp3","verdict":"approve","loudness_lufs":-14.4,"peak_db":-6.6,"silence_s":0,"decode_ok":true,"duration_s":40.045714,"fingerprint":"6d9f95e248ae","reasons":["All automated checks passed — recommendation only; an admin must approve"]}
{"file":"short.mp3","verdict":"reject","loudness_lufs":-22.2,"peak_db":-18.5,"silence_s":0,"decode_ok":true,"duration_s":5.041633,"fingerprint":"20599ccf9f5e","reasons":["Too short: 5.0s (minimum 20s)"]}
{"file":"silent.mp3","verdict":"reject","loudness_lufs":-70,"peak_db":-99,"silence_s":40,"decode_ok":true,"duration_s":40.045714,"fingerprint":"124b8865d41a","reasons":["Silent or nearly silent: 40.0s of 40.0s below -50 dB, integrated loudness -70.0 LUFS"]}
# nuvu-auditor end 2026-12-09T11:18:20.950Z
```

## Screenshots (`docs/evidence/shots/`; full set at `/workspace/nuvu-radio-shots/` on the shared box)
- `home-desktop-1440.png`
- `home-mobile-390.png`
- `a1-browser-a-desktop-1440.png`
- `a1-browser-b-mobile-390.png`
- `search-stretlight-mobile-390.png`
- `search-stretlight-desktop-1440.png`
- `artist-streetlight-desktop-1440.png`
- `a9-upload-locked-mobile-390.png`
- `a2-upload-pending-desktop-1440.png`
- `a2-my-tracks-pending-desktop-1440.png`
- `admin-queue-before-auditor-desktop-1440.png`
- `admin-queue-auditor-verdict-desktop-1440.png`
- `a3-schedule-built-desktop-1440.png`
- `admin-after-takedown-desktop-1440.png`
- `admin-queue-mobile-390.png`
- `longwhite420-public-404-desktop-1440.png`
- `longwhite420-admin-only-desktop-1440.png`
- `terms-mobile-390.png`
- `takedown-desktop-1440.png`

## Rules honoured
- **Free tiers only.** No paid APIs, no domain, no card. R2 is not wired; storage sits behind `lib/storage` with **Supabase Storage as the default** and local disk in demo mode.
- **Test audio only.** 7 synthetic CC0 tones (`scripts/gen-test-audio.sh`), titled "(Test Audio)" with a TEST AUDIO badge and an `is_test_audio` flag. No Streetlight or Suno tracks. "Streetlight Records" is a placeholder profile.
- **Longwhite420 is hidden.** Seeded `published = false`. Public `/artist/longwhite420` → **404** (`longwhite420-public-404-desktop-1440.png`); not in search ("never returns the unpublished Longwhite420 placeholder to the public") or the schedule; admins see it with a "Hidden artist (admin-only view)" banner (`longwhite420-admin-only-desktop-1440.png`). DB test: "public sees only approved tracks of published artists; Longwhite420 placeholder stays hidden (admin-only)".
- **AcoustID lookup is off; the auditor never auto-approves.**
- **No Sadie or Ancient Pathways changes.** Separate public repo; the auditor lives in `nuvu-radio/auditor`.
- **Git hygiene:** no force-push, explicit paths staged, no merges, no auto-merge, no admin overrides, no branch-protection changes.

## Deferred / not done
- **HLS: deferred** (stretch goal). On-demand uses progressive MP3 for the MVP.
- **NR-10 deploy and the A8 live audit: held** until Aden's free Supabase account is ready.
- **Supabase mode is untested live.** `lib/data/supabase.ts`, `lib/storage/supabase.ts`, magic-link auth and `auditor --supabase` are written against the migrations and type-check, but haven't been run against a real project. Expect a short fix-up pass at deploy time.
- **No automated nightly schedule build yet.** An admin clicks "Build schedule" (up to 12 h), and the station loops the last build until then (A7). A free Vercel cron can be added at deploy.
- Google sign-in (optional) is not configured. Email magic link is the path.
- The NR-0 commit message on `main` shows "-- rule" where "$0 rule" was meant (shell expansion). It's cosmetic and was left alone, because fixing it would need a force-push.

## Needs Aden
1. **Supabase:** create a free Supabase project under your login (no card), or sign into a session so Commit Cat can. Then apply `supabase/migrations/*.sql` + `supabase/seed.sql`, and put `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` into Vercel env (never into git). There's no need to upload `public/test-audio`; the bundled test audio is served statically.
2. **Vercel:** link kingithegreat/nuvu-radio to a free Hobby project (`*.vercel.app`). This unblocks NR-10 and the A8 audit.
3. **Make yourself admin** after first sign-in: `update profiles set role = 'admin' where id = '<your auth uid>';` in the Supabase SQL editor.
4. **Takedown inbox:** choose the email for `NEXT_PUBLIC_TAKEDOWN_EMAIL` (it currently shows a placeholder).
5. **Review and merge** PRs #1–#4 (your yes only). Suggested order: #1, #2, #3, #4. They're independent.
6. Still open from the plan: the rights call on free-plan Suno tracks, Longwhite420's consent, and R2 (stay on Supabase Storage unless you approve a card).
