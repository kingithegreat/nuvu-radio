-- Vinyl record customisation: per-artist default and optional per-track override.
-- Additive only: two new nullable jsonb columns. Existing rows stay NULL (= genre defaults), and the
-- currently live code never reads or writes these columns, so it keeps working before and after.
-- Values are validated by the app against allowlists; the checks below only bound size and shape.
alter table public.artists add column if not exists vinyl jsonb;
alter table public.tracks  add column if not exists vinyl jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'artists_vinyl_shape') then
    alter table public.artists add constraint artists_vinyl_shape
      check (vinyl is null or (jsonb_typeof(vinyl) = 'object' and octet_length(vinyl::text) <= 300));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tracks_vinyl_shape') then
    alter table public.tracks add constraint tracks_vinyl_shape
      check (vinyl is null or (jsonb_typeof(vinyl) = 'object' and octet_length(vinyl::text) <= 300));
  end if;
end $$;

comment on column public.artists.vinyl is 'Artist default record style: {finish, colour, label, image, text} from allowlists. NULL = genre defaults.';
comment on column public.tracks.vinyl  is 'Optional per-track record style override. NULL = use the artist default.';
