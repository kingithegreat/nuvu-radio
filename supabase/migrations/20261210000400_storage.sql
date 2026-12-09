-- Nuvu Radio — Supabase Storage bucket for audio (storage adapter default).
-- Private bucket: audio is only ever served through short-lived signed URLs minted server-side
-- after checking the track is public (approved, not taken down, artist published).
-- Skipped automatically on plain Postgres (local tests) where the storage schema does not exist.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('tracks', 'tracks', false, 52428800, array['audio/mpeg', 'audio/mp3'])
    on conflict (id) do nothing;

    -- Artists upload only under their own uid prefix: tracks/<uid>/<file>.mp3
    execute $p$create policy "artists upload own folder" on storage.objects for insert to authenticated
      with check (bucket_id = 'tracks' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy "artists read own folder" on storage.objects for select to authenticated
      using (bucket_id = 'tracks' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()))$p$;
  end if;
end $$;
