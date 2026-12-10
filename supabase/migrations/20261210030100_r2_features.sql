-- Nuvu Radio round 2 features: NR-17 profiles, NR-18 stats, NR-19 daily summary, NR-20 takedowns + outbox.

-- ---------- NR-17: artist profile editing ----------
-- Socials: only known networks, https URLs only (no javascript:, no tracking params enforced here).
create or replace function public.valid_socials(s jsonb)
returns boolean language sql immutable as $$
  select jsonb_typeof(s) = 'object' and not exists (
    select 1 from jsonb_each(s) e
    where e.key not in ('instagram', 'tiktok', 'youtube', 'soundcloud', 'spotify', 'bandcamp', 'x', 'website')
       or jsonb_typeof(e.value) <> 'string'
       or not ((e.value #>> '{}') ~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/[^\s<>"]*)?$')
       or char_length(e.value #>> '{}') > 200)
$$;
alter table public.artists drop constraint if exists artists_socials_valid;
alter table public.artists add constraint artists_socials_valid check (public.valid_socials(socials));
alter table public.artists drop constraint if exists artists_artwork_url_https;
alter table public.artists add constraint artists_artwork_url_https check (artwork_url is null or artwork_url ~ '^(https?://|/)[^\s<>"]+$');

-- Artists edit their own name/bio/artwork/socials; only admins move ownership, publish, or change the slug.
create or replace function public.guard_artist_profile()
returns trigger language plpgsql as $$
begin
  if current_user in ('anon', 'authenticated') and not public.is_admin() then
    if new.owner_id is distinct from old.owner_id or new.published is distinct from old.published or new.slug is distinct from old.slug then
      raise exception 'only admins can change owner, slug or published' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists artists_guard_profile on public.artists;
create trigger artists_guard_profile before update on public.artists for each row execute function public.guard_artist_profile();

-- Public artwork bucket (images only, 2 MB). Writes only into your own uid folder.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('artwork', 'artwork', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
      on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute $p$create policy "artwork insert own folder" on storage.objects for insert to authenticated
      with check (bucket_id = 'artwork' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy "artwork update own folder" on storage.objects for update to authenticated
      using (bucket_id = 'artwork' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy "artwork delete own folder" on storage.objects for delete to authenticated
      using (bucket_id = 'artwork' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy "artwork read" on storage.objects for select to anon, authenticated using (bucket_id = 'artwork')$p$;
  end if;
end $$;

-- ---------- NR-18: artist stats (anonymous plays, already deduped by record_play) ----------
create or replace function public.artist_track_stats(p_artist uuid)
returns table (track_id uuid, title text, status text, plays_7d bigint, plays_30d bigint, plays_total bigint)
language sql stable security definer set search_path = public as $$
  select t.id, t.title, t.status::text,
    count(p.id) filter (where p.played_at > now() - interval '7 days'),
    count(p.id) filter (where p.played_at > now() - interval '30 days'),
    count(p.id)
  from tracks t left join plays p on p.track_id = t.id
  where t.artist_id = p_artist and (public.owns_artist(p_artist) or public.is_admin())
  group by t.id, t.title, t.status order by count(p.id) filter (where p.played_at > now() - interval '30 days') desc, t.title
$$;
revoke all on function public.artist_track_stats(uuid) from public;
grant execute on function public.artist_track_stats(uuid) to authenticated;

-- ---------- NR-20: takedown requests -> outbox (no email API; real sending waits on Aden) ----------
create table if not exists public.app_settings (key text primary key, value text not null);
alter table public.app_settings enable row level security;
create policy app_settings_admin on public.app_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update on public.app_settings to authenticated;
insert into public.app_settings (key, value) values ('takedown_email', 'takedown@nuvu-radio.invalid') on conflict (key) do nothing;

create table if not exists public.takedown_requests (
  id uuid primary key default gen_random_uuid(),
  track_id uuid references public.tracks(id) on delete set null,
  track_ref text not null check (char_length(track_ref) between 3 and 300),       -- title / URL as the claimant wrote it
  claimant_name text not null check (char_length(claimant_name) between 2 and 120),
  claimant_email text not null check (claimant_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(claimant_email) <= 200),
  relationship text not null check (relationship in ('owner', 'label', 'publisher', 'agent', 'other')),
  details text not null check (char_length(details) between 10 and 4000),
  good_faith boolean not null check (good_faith),
  status text not null default 'open' check (status in ('open', 'removed', 'dismissed')),
  resolved_at timestamptz, resolved_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.takedown_requests enable row level security;
create policy takedown_insert on public.takedown_requests for insert to anon, authenticated with check (status = 'open' and resolved_at is null and resolved_by is null);
create policy takedown_admin_select on public.takedown_requests for select to authenticated using (public.is_admin());
create policy takedown_admin_update on public.takedown_requests for update to authenticated using (public.is_admin()) with check (public.is_admin());
grant insert on public.takedown_requests to anon, authenticated;
grant select, update on public.takedown_requests to authenticated;

create table if not exists public.outbox (
  id uuid primary key default gen_random_uuid(),
  to_address text not null,
  subject text not null,
  body text not null,
  kind text not null,
  related_id uuid,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),  -- nothing sends yet
  created_at timestamptz not null default now()
);
alter table public.outbox enable row level security;
create policy outbox_admin on public.outbox for select to authenticated using (public.is_admin());
grant select on public.outbox to authenticated;

create or replace function public.takedown_to_outbox()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_to text := coalesce((select value from app_settings where key = 'takedown_email'), 'takedown@nuvu-radio.invalid');
begin
  insert into outbox (to_address, subject, body, kind, related_id) values (v_to,
    'Takedown request: ' || left(new.track_ref, 120),
    'A takedown request was filed on Nuvu Radio.' || E'\n\n' ||
    'Track: ' || new.track_ref || E'\n' || 'Matched track id: ' || coalesce(new.track_id::text, 'none') || E'\n' ||
    'From: ' || new.claimant_name || ' <' || new.claimant_email || '> (' || new.relationship || ')' || E'\n\n' || new.details || E'\n\n' ||
    'Review it in /admin (one-click remove).', 'takedown', new.id);
  return new;
end $$;
drop trigger if exists takedown_requests_outbox on public.takedown_requests;
create trigger takedown_requests_outbox after insert on public.takedown_requests for each row execute function public.takedown_to_outbox();

-- One-click admin removal: takes the track down (existing trigger clears it from the schedule) and closes the request.
create or replace function public.resolve_takedown(p_request uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_req takedown_requests%rowtype;
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = '42501'; end if;
  select * into v_req from takedown_requests where id = p_request for update;
  if not found then raise exception 'request not found'; end if;
  if p_action = 'remove' then
    if v_req.track_id is null then raise exception 'request has no matched track'; end if;
    update tracks set status = 'rejected', takedown_at = now(), rejection_reason = 'takedown: request ' || p_request where id = v_req.track_id;
    insert into verdicts (track_id, source, verdict, reasons) values (v_req.track_id, 'admin', 'reject', array['takedown request ' || p_request::text]);
    update takedown_requests set status = 'removed', resolved_at = now(), resolved_by = auth.uid() where id = p_request;
  elsif p_action = 'dismiss' then
    update takedown_requests set status = 'dismissed', resolved_at = now(), resolved_by = auth.uid() where id = p_request;
  else raise exception 'unknown action'; end if;
  return jsonb_build_object('id', p_request, 'action', p_action);
end $$;
revoke all on function public.resolve_takedown(uuid, text) from public;
grant execute on function public.resolve_takedown(uuid, text) to authenticated;

-- ---------- NR-19: daily summary (row + markdown, no email) ----------
create table if not exists public.daily_summaries (
  summary_date date primary key,
  data jsonb not null,
  markdown text not null,
  created_at timestamptz not null default now()
);
alter table public.daily_summaries enable row level security;
create policy daily_summaries_admin on public.daily_summaries for select to authenticated using (public.is_admin());
grant select on public.daily_summaries to authenticated;

create or replace function public.generate_daily_summary(p_date date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_date date := coalesce(p_date, (now() at time zone 'Pacific/Auckland')::date);
  v_to timestamptz := ((v_date + 1)::timestamp at time zone 'Pacific/Auckland');
  v_from timestamptz := v_to - interval '1 day';
  v jsonb; v_md text; v_top text;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') in ('anon', 'authenticated') and not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'date', v_date,
    'uploads', (select count(*) from tracks where created_at >= v_from and created_at < v_to),
    'pending', (select count(*) from tracks where status = 'pending'),
    'approved_today', (select count(distinct track_id) from verdicts where source = 'admin' and verdict = 'approve' and created_at >= v_from and created_at < v_to),
    'rejected_today', (select count(distinct track_id) from verdicts where source = 'admin' and verdict = 'reject' and created_at >= v_from and created_at < v_to),
    'auditor', (select coalesce(jsonb_object_agg(verdict, n), '{}'::jsonb) from (select verdict, count(*) n from verdicts where source = 'auditor' and created_at >= v_from and created_at < v_to group by verdict) x),
    'plays', (select count(*) from plays where played_at >= v_from and played_at < v_to),
    'takedowns_open', (select count(*) from takedown_requests where status = 'open'),
    'takedowns_new', (select count(*) from takedown_requests where created_at >= v_from and created_at < v_to),
    'schedule_built', exists (select 1 from schedule_builds where build_date = v_date),
    'live_tracks', (select count(*) from tracks t where public.track_is_public(t)),
    'top_tracks', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select t.title, count(*) plays from plays p join tracks t on t.id = p.track_id
                   where p.played_at >= v_from and p.played_at < v_to group by t.title order by count(*) desc, t.title limit 5) x)
  ) into v;
  select coalesce(string_agg(format('%s. %s (%s plays)', rn, title, plays), E'\n'), '_No plays yet._') into v_top
    from (select row_number() over () rn, x->>'title' title, x->>'plays' plays from jsonb_array_elements(v->'top_tracks') x) y;
  v_md := format(E'# Nuvu Radio daily summary: %s\n\n'
    '- Uploads: **%s** (pending review now: %s)\n- Admin decisions: %s approved, %s rejected\n- Auditor verdicts: %s\n'
    '- Plays (anonymous, deduped): **%s**\n- Live tracks: %s\n- Tonight''s schedule built: %s\n- Takedown requests: %s new, %s open\n\n## Top tracks\n%s\n',
    v_date, v->>'uploads', v->>'pending', v->>'approved_today', v->>'rejected_today',
    case when v->'auditor' = '{}'::jsonb then 'none' else (select string_agg(key || ' ' || value, ', ') from jsonb_each_text(v->'auditor')) end,
    v->>'plays', v->>'live_tracks', case when (v->>'schedule_built')::boolean then 'yes' else 'no' end, v->>'takedowns_new', v->>'takedowns_open', v_top);
  insert into daily_summaries (summary_date, data, markdown) values (v_date, v, v_md)
    on conflict (summary_date) do update set data = excluded.data, markdown = excluded.markdown, created_at = now();
  return jsonb_build_object('summary_date', v_date, 'data', v, 'markdown', v_md);
end $$;
revoke all on function public.generate_daily_summary(date) from public;
grant execute on function public.generate_daily_summary(date) to authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('nuvu-daily-summary', '15 11 * * *', 'select public.generate_daily_summary()');
  end if;
end $$;
