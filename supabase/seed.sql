-- Nuvu Radio seed (NR-1). Test audio ONLY — generated tones, labelled TEST AUDIO.
-- No real Streetlight or Suno tracks until Aden's rights call.
-- Longwhite420 is a placeholder and stays UNPUBLISHED (hidden from the public) until he consents.

insert into public.artists (id, owner_id, name, slug, bio, socials, published) values
  ('11111111-1111-4111-8111-111111111111', null, 'Streetlight Records', 'streetlight-records',
   'Seed artist (Aden). Placeholder profile — every track below is generated TEST AUDIO, not Streetlight music.',
   '{}'::jsonb, true),
  ('22222222-2222-4222-8222-222222222222', null, 'Longwhite420', 'longwhite420',
   'Placeholder seed artist. UNPUBLISHED until Longwhite420 confirms he owns his masters and signs the artist licence.',
   '{}'::jsonb, false)
on conflict (id) do nothing;

insert into public.tracks (id, artist_id, title, genre, duration_s, storage_path, status, ai_made, suno_paid_plan, rights_owner_ok, is_test_audio) values
  ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Low Glow (Test Audio)',       'Lo-fi',      48, 'test-audio/nuvu-test-01.mp3', 'approved', false, null, true, true),
  ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'Night Bus Hum (Test Audio)',  'Hip-hop',    52, 'test-audio/nuvu-test-02.mp3', 'approved', false, null, true, true),
  ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'Signal Bloom (Test Audio)',   'Electronic', 44, 'test-audio/nuvu-test-03.mp3', 'approved', false, null, true, true),
  ('a0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'Corner Static (Test Audio)',  'R&B',        50, 'test-audio/nuvu-test-04.mp3', 'approved', false, null, true, true),
  ('a0000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', 'Tide Line (Test Audio)',      'Ambient',    56, 'test-audio/nuvu-test-05.mp3', 'approved', false, null, true, true),
  ('a0000000-0000-4000-8000-000000000006', '11111111-1111-4111-8111-111111111111', 'Pulse Check (Test Audio)',    'Drill',      46, 'test-audio/nuvu-test-06.mp3', 'approved', false, null, true, true),
  ('a0000000-0000-4000-8000-000000000007', '22222222-2222-4222-8222-222222222222',   'Placeholder Tone (Test Audio)', 'Hip-hop',  40, 'test-audio/nuvu-test-07.mp3', 'approved', false, null, true, true)
on conflict (id) do nothing;

-- NR-14: static HLS renditions of the bundled test audio (public/test-audio/hls, made by the auditor's ffmpeg step).
update public.tracks set hls_path = 'test-audio/hls/nuvu-test-0' || right(id::text, 1) || '/index.m3u8', hls_ready_at = now()
  where is_test_audio and storage_path like 'test-audio/%' and artist_id = '11111111-1111-4111-8111-111111111111';
