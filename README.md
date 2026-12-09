# Nuvu Radio

**Nuvu Radio** (pronounced **NOO-voo**) is a free, 24/7 *virtual-live* web radio station for new and independent artists.
Every listener hears the same track at the same moment, listeners can search by artist / title / genre, and artists upload their own music for free.
Nothing reaches rotation without an admin approve.

> Status: MVP build (Dec 2026). Separate product from HomeBot/Sadie; the auditor in `auditor/` is a standalone back-office script.

## The $0 rule (read this first)

- **Free tiers only.** Vercel Hobby (`*.vercel.app`), Supabase free tier (Postgres, Auth, Storage).
- **No paid APIs or models.** The auditor uses ffmpeg + a *local* Chromaprint `fpcalc` and (optionally) a local Ollama model. AcoustID lookup is **off** until its terms are verified.
- **No card on file anywhere.** Cloudflare R2 is *not* wired because it needs a payment method even for the free tier. Storage sits behind an adapter (`lib/storage`) and defaults to Supabase Storage.
- **No domain purchase.** Use the free `*.vercel.app` URL.
- **Vercel Hobby is non-commercial.** Move to a paid/commercial-friendly host before any monetisation (plan §2).
- **Test audio only** until Aden's rights call: rotation contains CC0 / generated tones, labelled **TEST AUDIO** in data and UI. No Streetlight or Suno tracks.

## Stack

| Layer | Choice |
|---|---|
| Frontend | Next.js (App Router) installable PWA, TypeScript strict |
| DB + auth | Supabase Postgres + email magic link (RLS: artists edit only their own tracks) |
| Storage | `StorageAdapter` → Supabase Storage (default) or local disk (demo mode) |
| Streaming | "Virtual live": the `schedule` table says which track is on and at what offset; the player seeks there and resyncs |
| On-demand | Progressive MP3 for MVP (HLS is a stretch goal) |
| Search | Postgres full-text + `pg_trgm` (typo tolerant) |
| Auditor | `auditor/`: ffmpeg decode / loudness / clipping / silence / duration + local fpcalc; writes verdicts, never approves |

## Run it locally

```bash
npm ci
npm run dev          # http://localhost:3000 — DEMO MODE when Supabase env vars are blank
```

Demo mode uses an in-memory catalogue seeded with generated test audio, plus a "demo sign-in" (listener / artist / admin) so every flow can be tried without accounts.

### With Supabase (free tier)

1. Create a free Supabase project (no card needed).
2. Apply `supabase/migrations/*.sql` (SQL editor or `supabase db push`), then `supabase/seed.sql`.
3. Copy `.env.example` → `.env.local` and fill `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only). Never commit it.
4. `npm run dev`.

## Checks

```bash
npm run lint && npm run typecheck && npm test && npm run build
```

DB/RLS tests need a throwaway Postgres in `DATABASE_URL` (CI provides one); auditor tests need `ffmpeg` and `fpcalc`.

## Rights

Artists keep ownership and grant Nuvu Radio a free, non-exclusive, revocable licence to stream. No commercial/label songs. AI-made tracks must be declared; Suno/Udio tracks need paid-plan creation. Takedown is one click for admins plus a contact route. Terms/Privacy are drafts, not legal advice.

## Licence

Code: MIT. Music belongs to its artists.
