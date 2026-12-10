-- Nuvu Radio round 2 follow-up: capture the round 2 database change that only lived in supabase/seed.sql,
-- and make the Storage bucket step safe on a live project that already has the private "tracks" bucket.
--
-- Background: round 2 (#5) appended an HLS update for the bundled Streetlight TEST AUDIO to supabase/seed.sql.
-- `supabase db push` applies migrations only, never seed.sql, so a live project that already has the round 1
-- seed would never get those hls_path values. This migration carries that update. It sorts after
-- 20261210020100_r2_backend.sql (which adds tracks.hls_path / hls_ready_at).
-- Safe to run on a fresh database and on the live baseline; running it twice changes nothing.

-- ---------- NR-14: static HLS for the bundled test audio (served from /public/test-audio/hls) ----------
-- Same rows as the round 2 seed update: Streetlight Records test audio only. The hidden Longwhite420
-- placeholder (track ...0007) is deliberately excluded.
update public.tracks
   set hls_path = 'test-audio/hls/nuvu-test-0' || right(id::text, 1) || '/index.m3u8',
       hls_ready_at = coalesce(hls_ready_at, now())
 where is_test_audio
   and storage_path like 'test-audio/%'
   and artist_id = '11111111-1111-4111-8111-111111111111'
   and hls_path is null;

-- ---------- NR-12 / NR-14: "tracks" bucket, idempotent, never changes public/private ----------
-- Creates the private bucket only if it is missing; if it exists (live baseline) it only makes sure the
-- HLS MIME types are allowed. Existing MIME types are kept; nothing else about the bucket is touched.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('tracks', 'tracks', false, 52428800,
            array['audio/mpeg', 'audio/mp3', 'application/vnd.apple.mpegurl', 'application/x-mpegurl', 'audio/mp4'])
    on conflict (id) do update
      set allowed_mime_types = case
        when storage.buckets.allowed_mime_types is null then null   -- null = all types allowed; keep it
        else (select array_agg(distinct m order by m)
                from unnest(storage.buckets.allowed_mime_types || excluded.allowed_mime_types) as m)
      end;
  end if;
end $$;
