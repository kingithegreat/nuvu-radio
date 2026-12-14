-- Nuvu Radio round 3 hardening (hardening-r3). Additive: a NEW migration, no earlier migration is edited.
-- Apply AFTER the round 2 migrations (it uses public.app_settings from 20261210030100). Nothing here changes data.
-- Each section is idempotent, so running it twice changes nothing.

-- ============================================================================================
-- 1. Fixed search_path on the invoker-rights guard triggers (advisor: function_search_path_mutable)
--    ALTER FUNCTION ... SET keeps the bodies untouched; current_user checks inside them still work.
-- ============================================================================================
alter function public.guard_profile_role()   set search_path = public;
alter function public.guard_track_status()   set search_path = public;
alter function public.guard_track_hls()      set search_path = public;
alter function public.guard_artist_profile() set search_path = public;

-- ============================================================================================
-- 2. Quota + rate-limit settings, readable only by the database itself.
--    Defaults live here; Aden can change a limit without a migration:
--      insert into app_settings (key, value) values ('quota_pending_per_artist', '3')
--        on conflict (key) do update set value = excluded.value;
-- ============================================================================================
create or replace function public.app_limit(p_key text, p_default bigint)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce((select value::bigint from public.app_settings where key = p_key and value ~ '^[0-9]{1,15}$'), p_default)
$$;

-- ============================================================================================
-- 3. Per-artist upload quota, enforced in the database (free tier = 1 GB Storage, about 145 tracks).
--    Defaults: 5 tracks waiting for review per artist, 20 live + waiting tracks per artist,
--    100 MB of MP3 per artist (live + waiting; HLS adds about 0.76x on top), 60 waiting tracks site-wide.
--    Admins, the service role (auditor) and direct DB sessions are not limited.
--    These are security definer (they must count other people's rows), so they read the caller's role
--    from the JWT claims, the same way build_daily_schedule does.
-- ============================================================================================
create or replace function public.guard_track_quota()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_pending int; v_active int; v_global int;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') not in ('anon', 'authenticated')
     or public.is_admin() then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('nuvu-quota-' || new.artist_id::text, 0));
  select count(*) filter (where status = 'pending'),
         count(*) filter (where status in ('pending', 'approved') and takedown_at is null)
    into v_pending, v_active from public.tracks where artist_id = new.artist_id;
  if v_pending >= public.app_limit('quota_pending_per_artist', 5) then
    raise exception 'quota: you already have % tracks waiting for review. Wait for them to be approved or rejected before uploading more.', v_pending;
  end if;
  if v_active >= public.app_limit('quota_active_tracks_per_artist', 20) then
    raise exception 'quota: you have reached the limit of % tracks on the station. Remove one before uploading another.', v_active;
  end if;
  select count(*) into v_global from public.tracks where status = 'pending';
  if v_global >= public.app_limit('quota_pending_global', 60) then
    raise exception 'quota: the review queue is full right now. Please try again in a few days.';
  end if;
  return new;
end $$;
drop trigger if exists tracks_quota on public.tracks;
create trigger tracks_quota before insert on public.tracks for each row execute function public.guard_track_quota();

create or replace function public.guard_upload_quota()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_artist uuid; v_bytes bigint; v_cap bigint := public.app_limit('quota_bytes_per_artist', 104857600);
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') not in ('anon', 'authenticated')
     or public.is_admin() then
    return new;
  end if;
  select artist_id into v_artist from public.tracks where id = new.track_id;
  if v_artist is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('nuvu-quota-' || v_artist::text, 0));
  select coalesce(sum(u.size_bytes), 0) into v_bytes
    from public.uploads u join public.tracks t on t.id = u.track_id
   where t.artist_id = v_artist and t.status in ('pending', 'approved') and t.takedown_at is null;
  if v_bytes + new.size_bytes > v_cap then
    raise exception 'quota: this upload would take you over your % MB storage limit (you are using % MB).', v_cap / 1048576, round(v_bytes / 1048576.0, 1);
  end if;
  return new;
end $$;
drop trigger if exists uploads_quota on public.uploads;
create trigger uploads_quota before insert on public.uploads for each row execute function public.guard_upload_quota();

-- ============================================================================================
-- 4. Takedown rate limit (anyone can file a takedown, so it is the spam target).
--    Defaults: 3 requests per email address per hour, 60 requests per hour site-wide.
--    The database has no IP address, so the site-wide cap stands in for a per-IP limit.
-- ============================================================================================
create or replace function public.guard_takedown_rate()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_email int; v_all int;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') not in ('anon', 'authenticated') then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('nuvu-takedown-rate', 0));
  select count(*) filter (where lower(claimant_email) = lower(new.claimant_email)), count(*)
    into v_email, v_all from public.takedown_requests where created_at > now() - interval '1 hour';
  if v_email >= public.app_limit('takedown_per_email_hour', 3) then
    raise exception 'rate_limited: we already have your recent takedown requests. Please wait an hour before sending another.';
  end if;
  if v_all >= public.app_limit('takedown_global_hour', 60) then
    raise exception 'rate_limited: the takedown form is very busy right now. Please try again in an hour.';
  end if;
  return new;
end $$;
drop trigger if exists takedown_requests_rate on public.takedown_requests;
create trigger takedown_requests_rate before insert on public.takedown_requests for each row execute function public.guard_takedown_rate();

-- ============================================================================================
-- 5. Missing foreign-key indexes (advisor: unindexed_foreign_keys) + the rate-limit lookup
-- ============================================================================================
create index if not exists artists_owner_idx             on public.artists (owner_id);
create index if not exists schedule_track_idx            on public.schedule (track_id);
create index if not exists uploads_track_idx             on public.uploads (track_id);
create index if not exists uploads_uploader_idx          on public.uploads (uploader_id);
create index if not exists takedown_requests_track_idx   on public.takedown_requests (track_id);
create index if not exists takedown_requests_resolver_idx on public.takedown_requests (resolved_by);
create index if not exists takedown_requests_recent_idx  on public.takedown_requests (created_at, lower(claimant_email));

-- ============================================================================================
-- 6. auth.uid() wrapped in (select ...) so Postgres evaluates it once per query, not once per row
--    (advisor: auth_rls_initplan). Same rules, only the evaluation changes.
-- ============================================================================================
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin');
$$;
create or replace function public.owns_artist(a_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.artists a where a.id = a_id and a.owner_id = (select auth.uid()));
$$;

alter policy profiles_select on public.profiles using (id = (select auth.uid()) or public.is_admin());
alter policy profiles_insert on public.profiles with check (id = (select auth.uid()));
alter policy profiles_update on public.profiles using (id = (select auth.uid()) or public.is_admin())
  with check (id = (select auth.uid()) or public.is_admin());
alter policy artists_select on public.artists using (published or owner_id = (select auth.uid()) or public.is_admin());
alter policy artists_insert on public.artists with check (owner_id = (select auth.uid()) or public.is_admin());
alter policy artists_update on public.artists using (owner_id = (select auth.uid()) or public.is_admin())
  with check (owner_id = (select auth.uid()) or public.is_admin());
alter policy artists_delete on public.artists using (owner_id = (select auth.uid()) or public.is_admin());
alter policy uploads_select on public.uploads using (uploader_id = (select auth.uid()) or public.is_admin());
alter policy uploads_insert on public.uploads with check (uploader_id = (select auth.uid())
  and exists (select 1 from public.tracks t where t.id = track_id and public.owns_artist(t.artist_id)));

-- ============================================================================================
-- 7. Storage (only where the storage schema exists; skipped on plain Postgres).
--    a) (select auth.uid()) in the own-folder policies.
--    b) Uploading audio now requires a matching tracks row you own. Before this, any signed-in user could
--       push 50 MB files straight into their folder through the Storage API and skip every quota above.
--       The app already creates the track row first, then asks for the signed upload URL.
-- ============================================================================================
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    begin
      drop policy if exists "artists upload own folder" on storage.objects;
      create policy "artists upload own folder" on storage.objects for insert to authenticated
        with check (bucket_id = 'tracks' and (storage.foldername(name))[1] = (select auth.uid())::text
          and exists (select 1 from public.tracks t where t.storage_path = storage.objects.name and public.owns_artist(t.artist_id)));
      if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'artists read own folder') then
        alter policy "artists read own folder" on storage.objects
          using (bucket_id = 'tracks' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_admin()));
      end if;
      if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'artwork insert own folder') then
        alter policy "artwork insert own folder" on storage.objects
          with check (bucket_id = 'artwork' and (storage.foldername(name))[1] = (select auth.uid())::text);
      end if;
      if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'artwork update own folder') then
        alter policy "artwork update own folder" on storage.objects
          using (bucket_id = 'artwork' and (storage.foldername(name))[1] = (select auth.uid())::text);
      end if;
      if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'artwork delete own folder') then
        alter policy "artwork delete own folder" on storage.objects
          using (bucket_id = 'artwork' and (storage.foldername(name))[1] = (select auth.uid())::text);
      end if;
    exception when insufficient_privilege then
      raise notice 'storage.objects policies not changed (insufficient privilege). Apply section 7 from the SQL editor as the postgres role.';
    end;
  end if;
end $$;

-- ============================================================================================
-- 8. Who may call which function through the API (advisor: *_security_definer_function_executable)
--    Trigger functions never need EXECUTE for the people who fire them (Postgres only checks it when the
--    trigger is created), so clients get none. Kept for clients on purpose:
--      is_admin, owns_artist, track_is_public  -> called inside RLS policies, so the caller needs EXECUTE
--      search_catalog, record_play             -> the app calls them as RPC (anon + signed-in)
--    Admin-only RPCs keep authenticated (they check is_admin inside) but lose anon.
-- ============================================================================================
revoke execute on function public.handle_new_user()          from public, anon, authenticated;
revoke execute on function public.guard_profile_role()       from public, anon, authenticated;
revoke execute on function public.guard_track_status()       from public, anon, authenticated;
revoke execute on function public.takedown_clears_schedule() from public, anon, authenticated;
revoke execute on function public.guard_schedule_track()     from public, anon, authenticated;
revoke execute on function public.tracks_search_refresh()    from public, anon, authenticated;
revoke execute on function public.artists_search_cascade()   from public, anon, authenticated;
revoke execute on function public.guard_track_hls()          from public, anon, authenticated;
revoke execute on function public.guard_artist_profile()     from public, anon, authenticated;
revoke execute on function public.takedown_to_outbox()       from public, anon, authenticated;
revoke execute on function public.guard_track_quota()        from public, anon, authenticated;
revoke execute on function public.guard_upload_quota()       from public, anon, authenticated;
revoke execute on function public.guard_takedown_rate()      from public, anon, authenticated;
revoke execute on function public.app_limit(text, bigint)    from public, anon, authenticated;

revoke execute on function public.build_daily_schedule(date, int, int, int, boolean, text) from public, anon;
revoke execute on function public.artist_track_stats(uuid)    from public, anon;
revoke execute on function public.resolve_takedown(uuid, text) from public, anon;
revoke execute on function public.generate_daily_summary(date) from public, anon;
grant execute on function public.build_daily_schedule(date, int, int, int, boolean, text) to authenticated, service_role;
grant execute on function public.artist_track_stats(uuid)    to authenticated, service_role;
grant execute on function public.resolve_takedown(uuid, text) to authenticated, service_role;
grant execute on function public.generate_daily_summary(date) to authenticated, service_role;
