-- Nuvu Radio — core schema (NR-1). Supabase Postgres (free tier).
-- Tables: profiles, artists, tracks, uploads, verdicts, schedule, plays.

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

do $$ begin
  create type public.user_role as enum ('listener', 'artist', 'admin');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.track_status as enum ('pending', 'approved', 'rejected');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.verdict_kind as enum ('approve', 'reject', 'needs-review');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.verdict_source as enum ('auditor', 'admin');
exception when duplicate_object then null; end $$;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null default 'listener',
  display_name text check (char_length(display_name) <= 80),
  created_at timestamptz not null default now()
);

create table public.artists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles (id) on delete set null,
  name text not null check (char_length(name) between 1 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  bio text check (char_length(bio) <= 2000),
  artwork_url text,
  socials jsonb not null default '{}'::jsonb,
  -- Unpublished artists (e.g. awaiting consent, like the Longwhite420 placeholder) are hidden from the public.
  published boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.tracks (
  id uuid primary key default gen_random_uuid(),
  artist_id uuid not null references public.artists (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  genre text check (char_length(genre) <= 40),
  artwork_url text,
  duration_s numeric(8, 2) check (duration_s > 0),
  storage_path text not null,
  status public.track_status not null default 'pending',
  ai_made boolean not null,
  suno_paid_plan boolean,           -- null = not made with Suno/Udio
  rights_owner_ok boolean not null, -- "I own 100% of this" — must be true (A9 enforced in DB too)
  is_test_audio boolean not null default false,
  rejection_reason text,
  takedown_at timestamptz,
  search tsvector,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tracks_rights_owner_required check (rights_owner_ok),
  constraint tracks_suno_only_if_ai check (ai_made or suno_paid_plan is null)
);

create table public.uploads (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.tracks (id) on delete cascade,
  uploader_id uuid not null references public.profiles (id) on delete cascade,
  original_filename text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 52428800),
  mime text not null check (mime in ('audio/mpeg', 'audio/mp3')),
  created_at timestamptz not null default now()
);

create table public.verdicts (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.tracks (id) on delete cascade,
  source public.verdict_source not null,
  verdict public.verdict_kind not null,
  loudness_lufs numeric(6, 2),
  peak_db numeric(6, 2),
  silence_s numeric(8, 2),
  decode_ok boolean,
  fingerprint jsonb,
  tags text[] not null default '{}',
  reasons text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table public.schedule (
  id bigint generated always as identity primary key,
  track_id uuid not null references public.tracks (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  built_at timestamptz not null default now(),
  build_id uuid not null,
  constraint schedule_positive check (ends_at > starts_at)
);

create table public.plays (
  id bigint generated always as identity primary key,
  track_id uuid not null references public.tracks (id) on delete cascade,
  played_at timestamptz not null default now(),
  client_hash text check (char_length(client_hash) <= 64) -- anonymous, no PII
);

create index tracks_artist_idx on public.tracks (artist_id);
create index tracks_status_idx on public.tracks (status);
create index verdicts_track_idx on public.verdicts (track_id, created_at desc);
create index schedule_starts_idx on public.schedule (starts_at);
create index schedule_build_idx on public.schedule (build_id);
create index plays_track_idx on public.plays (track_id, played_at);
