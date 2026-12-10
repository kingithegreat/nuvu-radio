-- Nuvu Radio — row-level security (NR-1, acceptance A4).
-- Rules: artists edit/delete only their own artists/tracks; only admins approve or write the schedule;
-- the public reads only approved, not-taken-down tracks of published artists, plus the schedule.

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin');
$$;

create or replace function public.owns_artist(a_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.artists a where a.id = a_id and a.owner_id = auth.uid());
$$;

create or replace function public.track_is_public(t public.tracks)
returns boolean language sql stable security definer set search_path = public as $$
  select t.status = 'approved' and t.takedown_at is null
     and exists (select 1 from public.artists a where a.id = t.artist_id and a.published);
$$;

-- New auth user -> listener profile.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name) values (new.id, split_part(coalesce(new.email, ''), '@', 1))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Guards run as the caller (security invoker) so current_user is anon/authenticated for API calls;
-- service_role / postgres (migrations, auditor, Aden in the SQL editor) are not restricted.
create or replace function public.guard_profile_role()
returns trigger language plpgsql as $$
begin
  if current_user in ('anon', 'authenticated') and not public.is_admin() then
    if tg_op = 'INSERT' and new.role = 'admin' then
      raise exception 'only admins can grant admin' using errcode = '42501';
    elsif tg_op = 'UPDATE' and new.role is distinct from old.role and (new.role = 'admin' or old.role = 'admin') then
      raise exception 'only admins can grant admin' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger profiles_guard_role before insert or update on public.profiles
  for each row execute function public.guard_profile_role();

create or replace function public.guard_track_status()
returns trigger language plpgsql as $$
begin
  if current_user in ('anon', 'authenticated') and not public.is_admin() then
    if tg_op = 'INSERT' then
      new.status := 'pending';           -- every upload lands pending (A2)
      new.takedown_at := null;
      new.rejection_reason := null;
      new.is_test_audio := false;
    elsif new.status is distinct from old.status
       or new.takedown_at is distinct from old.takedown_at
       or new.rejection_reason is distinct from old.rejection_reason then
      raise exception 'only admins can change track status' using errcode = '42501';
    elsif new.storage_path is distinct from old.storage_path then
      new.status := 'pending';           -- new audio must be re-approved
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger tracks_guard_status before insert or update on public.tracks
  for each row execute function public.guard_track_status();

-- Takedown removes the track from upcoming schedule slots immediately.
create or replace function public.takedown_clears_schedule()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.takedown_at is not null or new.status <> 'approved' then
    delete from public.schedule where track_id = new.id and ends_at > now();
  end if;
  return new;
end $$;
create trigger tracks_takedown_schedule after update of status, takedown_at on public.tracks
  for each row execute function public.takedown_clears_schedule();

-- Only approved, live tracks can be scheduled.
create or replace function public.guard_schedule_track()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.tracks t where t.id = new.track_id and t.status = 'approved' and t.takedown_at is null) then
    raise exception 'only approved tracks can be scheduled' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger schedule_guard_track before insert or update on public.schedule
  for each row execute function public.guard_schedule_track();

alter table public.profiles enable row level security;
alter table public.artists  enable row level security;
alter table public.tracks   enable row level security;
alter table public.uploads  enable row level security;
alter table public.verdicts enable row level security;
alter table public.schedule enable row level security;
alter table public.plays    enable row level security;

-- profiles
create policy profiles_select on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
create policy profiles_insert on public.profiles for insert to authenticated with check (id = auth.uid());
create policy profiles_update on public.profiles for update to authenticated using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

-- artists
create policy artists_select on public.artists for select to anon, authenticated using (published or owner_id = auth.uid() or public.is_admin());
create policy artists_insert on public.artists for insert to authenticated with check (owner_id = auth.uid() or public.is_admin());
create policy artists_update on public.artists for update to authenticated using (owner_id = auth.uid() or public.is_admin()) with check (owner_id = auth.uid() or public.is_admin());
create policy artists_delete on public.artists for delete to authenticated using (owner_id = auth.uid() or public.is_admin());

-- tracks
create policy tracks_select on public.tracks for select to anon, authenticated
  using (public.track_is_public(tracks) or public.owns_artist(artist_id) or public.is_admin());
create policy tracks_insert on public.tracks for insert to authenticated with check (public.owns_artist(artist_id) or public.is_admin());
create policy tracks_update on public.tracks for update to authenticated
  using (public.owns_artist(artist_id) or public.is_admin()) with check (public.owns_artist(artist_id) or public.is_admin());
create policy tracks_delete on public.tracks for delete to authenticated using (public.owns_artist(artist_id) or public.is_admin());

-- uploads
create policy uploads_select on public.uploads for select to authenticated using (uploader_id = auth.uid() or public.is_admin());
create policy uploads_insert on public.uploads for insert to authenticated
  with check (uploader_id = auth.uid() and exists (select 1 from public.tracks t where t.id = track_id and public.owns_artist(t.artist_id)));

-- verdicts (auditor writes with the service role, which bypasses RLS)
create policy verdicts_select on public.verdicts for select to authenticated
  using (public.is_admin() or exists (select 1 from public.tracks t where t.id = track_id and public.owns_artist(t.artist_id)));
create policy verdicts_insert on public.verdicts for insert to authenticated with check (public.is_admin() and source = 'admin');

-- schedule: public read (rows whose track is hidden drop out through tracks RLS); admin-only writes
create policy schedule_select on public.schedule for select to anon, authenticated
  using (exists (select 1 from public.tracks t where t.id = track_id));
create policy schedule_admin_insert on public.schedule for insert to authenticated with check (public.is_admin());
create policy schedule_admin_update on public.schedule for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy schedule_admin_delete on public.schedule for delete to authenticated using (public.is_admin());

-- plays: anonymous inserts only, admin reads
create policy plays_insert on public.plays for insert to anon, authenticated
  with check (exists (select 1 from public.tracks t where t.id = track_id and public.track_is_public(t)));
create policy plays_select on public.plays for select to authenticated using (public.is_admin());

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema extensions to anon, authenticated, service_role;
grant select on public.artists, public.tracks, public.schedule to anon;
grant insert on public.plays to anon;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.artists, public.tracks to authenticated;
grant select, insert on public.uploads, public.verdicts to authenticated;
grant select, insert, update, delete on public.schedule to authenticated;
grant select, insert on public.plays to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;
