-- Nuvu Radio round 2 (NR-12 / NR-13 / NR-14 / NR-15): HLS columns, live storage policies without a
-- service key on the web server, idempotent nightly schedule builds, deduped anonymous plays.

-- ---------- NR-14: HLS renditions (made by the auditor with ffmpeg, never in Vercel functions) ----------
alter table public.tracks add column if not exists hls_path text;          -- e.g. hls/<track_id>/index.m3u8
alter table public.tracks add column if not exists hls_ready_at timestamptz;

-- Auditor (service role) is the only writer of hls_path; artists cannot point it elsewhere.
create or replace function public.guard_track_hls()
returns trigger language plpgsql as $$
begin
  if current_user in ('anon', 'authenticated') and not public.is_admin()
     and (new.hls_path is distinct from old.hls_path or new.hls_ready_at is distinct from old.hls_ready_at) then
    raise exception 'only the auditor sets HLS renditions' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists tracks_guard_hls on public.tracks;
create trigger tracks_guard_hls before update on public.tracks for each row execute function public.guard_track_hls();

-- ---------- NR-15: nightly schedule builds ----------
create table if not exists public.schedule_builds (
  build_date date primary key,               -- one build per NZ calendar day => idempotent
  build_id uuid not null,
  slots int not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  source text not null default 'cron',       -- cron | admin
  created_at timestamptz not null default now()
);
alter table public.schedule_builds enable row level security;
create policy schedule_builds_select on public.schedule_builds for select to anon, authenticated using (true);
grant select on public.schedule_builds to anon, authenticated;
grant all on public.schedule_builds to service_role;

-- Genre balance + hard "no repeat within N tracks" + best-effort "no repeat within M minutes", fills p_hours.
-- Runs in ONE transaction: if anything fails nothing is deleted, so the station keeps looping the last build.
create or replace function public.build_daily_schedule(
  p_build_date date default null, p_hours int default 26, p_no_repeat int default 4,
  p_min_gap_minutes int default 30, p_force boolean default false, p_source text default 'cron')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_date date := coalesce(p_build_date, (now() at time zone 'Pacific/Auckland')::date);
  v_build uuid := gen_random_uuid();
  v_start timestamptz; v_end timestamptz; v_t timestamptz;
  v_catalog int; v_n int; v_slots int := 0; v_last_genre text := null;
  v_recent uuid[] := '{}'; v_len int;
  v_pick record;
begin
  -- security definer => current_user is the owner, so check the API caller's JWT role instead.
  -- pg_cron / direct DB sessions carry no JWT claims and are allowed; service_role is allowed.
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') in ('anon', 'authenticated') and not public.is_admin() then
    raise exception 'only admins can build the schedule' using errcode = '42501';
  end if;
  if not p_force and exists (select 1 from public.schedule_builds b where b.build_date = v_date) then
    return jsonb_build_object('status', 'exists', 'build_date', v_date);
  end if;

  create temp table if not exists _nuvu_tracks (id uuid primary key, g text, dur numeric, n int, last_start timestamptz) on commit drop;
  create temp table if not exists _nuvu_genres (g text primary key, n int) on commit drop;
  create temp table if not exists _nuvu_plan (track_id uuid, starts_at timestamptz, ends_at timestamptz) on commit drop;
  truncate _nuvu_tracks, _nuvu_genres, _nuvu_plan;

  insert into _nuvu_tracks select t.id, lower(coalesce(t.genre, 'other')), t.duration_s, 0, null
    from public.tracks t where public.track_is_public(t) and coalesce(t.duration_s, 0) > 0;
  get diagnostics v_catalog = row_count;
  if v_catalog = 0 then raise exception 'no approved tracks to schedule'; end if;
  insert into _nuvu_genres select distinct g, 0 from _nuvu_tracks;
  v_n := greatest(0, least(p_no_repeat, v_catalog - 1));

  select s.ends_at into v_start from public.schedule s where s.starts_at <= now() and s.ends_at > now() order by s.built_at desc limit 1;
  v_start := coalesce(v_start, now());
  v_end := v_start + make_interval(hours => greatest(1, least(p_hours, 48)));
  v_t := v_start;

  while v_t < v_end loop
    v_len := coalesce(array_length(v_recent, 1), 0);
    select t.id, t.g, t.dur into v_pick
    from _nuvu_tracks t join _nuvu_genres gg on gg.g = t.g
    where v_n = 0 or not (t.id = any(v_recent[greatest(1, v_len - v_n + 1):v_len]))
    order by
      (t.last_start is not null and t.last_start > v_t - make_interval(mins => p_min_gap_minutes)) asc,
      (t.g = v_last_genre) asc,
      gg.n asc, t.n asc,
      md5(t.id::text || v_date::text || v_slots::text) asc
    limit 1;
    insert into _nuvu_plan values (v_pick.id, v_t, v_t + make_interval(secs => v_pick.dur));
    update _nuvu_tracks set n = n + 1, last_start = v_t where id = v_pick.id;
    update _nuvu_genres set n = n + 1 where g = v_pick.g;
    v_recent := v_recent || v_pick.id;
    v_last_genre := v_pick.g;
    v_t := v_t + make_interval(secs => v_pick.dur);
    v_slots := v_slots + 1;
  end loop;

  delete from public.schedule where starts_at >= v_start;
  insert into public.schedule (track_id, starts_at, ends_at, build_id) select track_id, starts_at, ends_at, v_build from _nuvu_plan;
  insert into public.schedule_builds (build_date, build_id, slots, starts_at, ends_at, source)
    values (v_date, v_build, v_slots, v_start, v_t, p_source)
    on conflict (build_date) do update set build_id = excluded.build_id, slots = excluded.slots, starts_at = excluded.starts_at,
      ends_at = excluded.ends_at, source = excluded.source, created_at = now();
  return jsonb_build_object('status', 'built', 'build_date', v_date, 'build_id', v_build, 'slots', v_slots, 'tracks', v_catalog,
    'starts_at', v_start, 'ends_at', v_t);
end $$;
revoke all on function public.build_daily_schedule(date, int, int, int, boolean, text) from public;
grant execute on function public.build_daily_schedule(date, int, int, int, boolean, text) to authenticated, service_role;

-- pg_cron (Supabase free tier includes it): 11:05 UTC = 00:05 NZDT. Skipped where pg_cron isn't available.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('nuvu-nightly-schedule', '5 11 * * *', 'select public.build_daily_schedule()');
  end if;
end $$;

-- ---------- NR-18 groundwork: deduped anonymous plays (no PII) ----------
create or replace function public.record_play(p_track uuid, p_client text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_client text := left(nullif(regexp_replace(coalesce(p_client, ''), '[^a-zA-Z0-9-]', '', 'g'), ''), 64);
begin
  if not exists (select 1 from public.tracks t where t.id = p_track and public.track_is_public(t)) then return false; end if;
  if v_client is not null and exists (select 1 from public.plays p where p.track_id = p_track and p.client_hash = v_client
      and p.played_at > now() - interval '10 minutes') then
    return false; -- same device, same track, within 10 minutes: counted once
  end if;
  insert into public.plays (track_id, client_hash) values (p_track, v_client);
  return true;
end $$;
grant execute on function public.record_play(uuid, text) to anon, authenticated;
revoke insert on public.plays from anon, authenticated; -- plays only go through record_play (dedupe)

-- ---------- NR-12: Storage policies so the web server needs NO service-role key ----------
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    update storage.buckets set allowed_mime_types = array['audio/mpeg', 'audio/mp3', 'application/vnd.apple.mpegurl', 'application/x-mpegurl', 'audio/mp4']
      where id = 'tracks';
    -- Anyone may mint a signed URL for audio / HLS of a PUBLIC track (approved, not taken down, artist published).
    execute $p$create policy "public audio of public tracks" on storage.objects for select to anon, authenticated
      using (bucket_id = 'tracks' and exists (
        select 1 from public.tracks t where public.track_is_public(t)
          and (t.storage_path = storage.objects.name or storage.objects.name like 'hls/' || t.id::text || '/%')))$p$;
  end if;
end $$;
