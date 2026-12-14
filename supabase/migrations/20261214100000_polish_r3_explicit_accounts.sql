-- Nuvu Radio round 3 polish (polish-r3). Additive: a NEW migration, no earlier migration is edited.
-- Sorts after 20261214070000_hardening_r3.sql but does not depend on it. Idempotent: running it twice changes nothing.
--
-- 1. Explicit content: tracks.explicit, admin-managed explicit-friendly time slots, and the rule that explicit tracks
--    are never scheduled outside those slots (enforced in the schedule builder AND by a trigger on public.schedule).
-- 2. Upload consent record: the 18+ confirmation and the terms acceptance are stored on the track row with the
--    existing rights_owner_ok flag.
-- 3. Account deletion: public.delete_my_account() lets a signed-in user delete their own account, artist profile and
--    tracks without the web app holding a service-role key. Artists may delete files in their own Storage folder.

-- ============================================================================================
-- 1a. Columns
-- ============================================================================================
alter table public.tracks add column if not exists explicit boolean not null default false;
alter table public.tracks add column if not exists age_confirmed boolean;          -- "I am 18 or older" at upload
alter table public.tracks add column if not exists terms_accepted_at timestamptz;  -- artist licence + Terms accepted
alter table public.tracks add column if not exists terms_version text;

-- ============================================================================================
-- 1b. Explicit-friendly time slots (NZ local time, minutes after midnight; end < start wraps past midnight,
--     start = end means all day). Anyone can read them (the player shows the 18+ gate); only admins change them.
-- ============================================================================================
create table if not exists public.explicit_windows (
  id uuid primary key default gen_random_uuid(),
  label text not null check (char_length(label) between 2 and 60),
  start_minute int not null check (start_minute between 0 and 1439),
  end_minute int not null check (end_minute between 0 and 1439),
  created_at timestamptz not null default now()
);
alter table public.explicit_windows enable row level security;
drop policy if exists explicit_windows_select on public.explicit_windows;
create policy explicit_windows_select on public.explicit_windows for select to anon, authenticated using (true);
drop policy if exists explicit_windows_admin on public.explicit_windows;
create policy explicit_windows_admin on public.explicit_windows for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
grant select on public.explicit_windows to anon, authenticated;
grant insert, update, delete on public.explicit_windows to authenticated;
grant all on public.explicit_windows to service_role;

-- True when [p_start, p_end) sits wholly inside one explicit-friendly window. Mirrors explicitSlotOk() in lib/explicit.ts.
create or replace function public.explicit_slot_ok(p_start timestamptz, p_end timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select p_end > p_start and exists (
    select 1
      from public.explicit_windows w
     cross join lateral (select extract(epoch from (p_start at time zone 'Pacific/Auckland')::time) / 60.0 as m) x
     cross join lateral (select case when (w.end_minute - w.start_minute + 1440) % 1440 = 0 then 1440
                                     else (w.end_minute - w.start_minute + 1440) % 1440 end as len) l
     cross join lateral (select mod((x.m - w.start_minute + 1440)::numeric, 1440) as into_min) i
     where i.into_min < l.len
       and (l.len - i.into_min) * 60 + 0.000001 >= extract(epoch from (p_end - p_start)))
$$;
grant execute on function public.explicit_slot_ok(timestamptz, timestamptz) to anon, authenticated, service_role;

-- ============================================================================================
-- 1c. Hard rule in the database: an explicit track can never be put in a clean slot.
-- ============================================================================================
create or replace function public.guard_schedule_explicit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.tracks t where t.id = new.track_id and t.explicit)
     and not public.explicit_slot_ok(new.starts_at, new.ends_at) then
    raise exception 'explicit tracks can only be scheduled in explicit-friendly slots' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists schedule_guard_explicit on public.schedule;
create trigger schedule_guard_explicit before insert or update on public.schedule
  for each row execute function public.guard_schedule_explicit();

-- Artists set the explicit label at upload; after that only admins can change it (so nobody can relabel an approved
-- explicit track as clean to get it into clean slots).
create or replace function public.guard_track_explicit()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') and not public.is_admin() and new.explicit is distinct from old.explicit then
    raise exception 'only admins can change the explicit label after upload' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists tracks_guard_explicit on public.tracks;
create trigger tracks_guard_explicit before update of explicit on public.tracks
  for each row execute function public.guard_track_explicit();

-- If a track becomes explicit, or a slot stops being explicit-friendly, future clean-slot airings are dropped at once.
create or replace function public.explicit_prune_schedule()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.schedule s using public.tracks t
   where t.id = s.track_id and t.explicit and s.ends_at > now()
     and not public.explicit_slot_ok(s.starts_at, s.ends_at);
  return null;
end $$;
drop trigger if exists tracks_explicit_prune on public.tracks;
create trigger tracks_explicit_prune after update of explicit on public.tracks
  for each statement execute function public.explicit_prune_schedule();
drop trigger if exists explicit_windows_prune on public.explicit_windows;
create trigger explicit_windows_prune after update or delete on public.explicit_windows
  for each statement execute function public.explicit_prune_schedule();
revoke execute on function public.guard_schedule_explicit() from public, anon, authenticated;
revoke execute on function public.guard_track_explicit() from public, anon, authenticated;
revoke execute on function public.explicit_prune_schedule() from public, anon, authenticated;

-- ============================================================================================
-- 1d. Schedule builder: same algorithm as 20261210020100_r2_backend.sql, plus the explicit rule.
--     Explicit tracks are only candidates when the whole slot fits an explicit-friendly window. If the rule leaves
--     no candidate, "no repeat within N" is relaxed; if still none (only explicit tracks, clean hour) the builder
--     leaves a one-minute gap and tries again.
-- ============================================================================================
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
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') in ('anon', 'authenticated') and not public.is_admin() then
    raise exception 'only admins can build the schedule' using errcode = '42501';
  end if;
  if not p_force and exists (select 1 from public.schedule_builds b where b.build_date = v_date) then
    return jsonb_build_object('status', 'exists', 'build_date', v_date);
  end if;

  create temp table if not exists _nuvu_tracks (id uuid primary key, g text, dur numeric, n int, last_start timestamptz, explicit boolean) on commit drop;
  create temp table if not exists _nuvu_genres (g text primary key, n int) on commit drop;
  create temp table if not exists _nuvu_plan (track_id uuid, starts_at timestamptz, ends_at timestamptz) on commit drop;
  truncate _nuvu_tracks, _nuvu_genres, _nuvu_plan;

  insert into _nuvu_tracks select t.id, lower(coalesce(t.genre, 'other')), t.duration_s, 0, null, coalesce(t.explicit, false)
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
    where (v_n = 0 or not (t.id = any(v_recent[greatest(1, v_len - v_n + 1):v_len])))
      and (not t.explicit or public.explicit_slot_ok(v_t, v_t + make_interval(secs => t.dur)))
    order by
      (t.last_start is not null and t.last_start > v_t - make_interval(mins => p_min_gap_minutes)) asc,
      (t.g = v_last_genre) asc,
      gg.n asc, t.n asc,
      md5(t.id::text || v_date::text || v_slots::text) asc
    limit 1;
    if not found then
      select t.id, t.g, t.dur into v_pick
      from _nuvu_tracks t join _nuvu_genres gg on gg.g = t.g
      where not t.explicit or public.explicit_slot_ok(v_t, v_t + make_interval(secs => t.dur))
      order by (t.g = v_last_genre) asc, gg.n asc, t.n asc, md5(t.id::text || v_date::text || v_slots::text) asc
      limit 1;
    end if;
    if not found then
      v_t := v_t + interval '60 seconds';
      continue;
    end if;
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
revoke all on function public.build_daily_schedule(date, int, int, int, boolean, text) from public, anon;
grant execute on function public.build_daily_schedule(date, int, int, int, boolean, text) to authenticated, service_role;

-- ============================================================================================
-- 3. Account deletion (self-service, from /me). Deletes the caller's artist profiles, which cascades to their
--    tracks, uploads, verdicts, schedule slots and play counts; then the auth user, which cascades to the profile.
--    Takedown requests keep their record (track_id becomes null). Audio files are removed by the app first
--    through the Storage API with the user's own session (policy below).
-- ============================================================================================
create or replace function public.delete_my_account()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_tracks int;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  select count(*) into v_tracks from public.tracks t join public.artists a on a.id = t.artist_id where a.owner_id = v_uid;
  update public.takedown_requests set resolved_by = null where resolved_by = v_uid;
  delete from public.artists where owner_id = v_uid;
  delete from auth.users where id = v_uid;
  return jsonb_build_object('deleted', true, 'tracks', v_tracks);
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    drop policy if exists "artists delete own folder" on storage.objects;
    execute $p$create policy "artists delete own folder" on storage.objects for delete to authenticated
      using (bucket_id = 'tracks' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  end if;
end $$;
