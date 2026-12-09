-- Nuvu Radio — search (NR-6, acceptance A5): full-text + pg_trgm across artist / title / genre.
-- "stretlight" (typo) must find "Streetlight Records" and its tracks.

create or replace function public.tracks_search_refresh()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.search := to_tsvector('simple',
    coalesce(new.title, '') || ' ' || coalesce(new.genre, '') || ' ' ||
    coalesce((select a.name from public.artists a where a.id = new.artist_id), ''));
  return new;
end $$;
create trigger tracks_search_tsv before insert or update of title, genre, artist_id on public.tracks
  for each row execute function public.tracks_search_refresh();

create or replace function public.artists_search_cascade()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.name is distinct from old.name then
    update public.tracks set title = title where artist_id = new.id;
  end if;
  return new;
end $$;
create trigger artists_search_cascade after update of name on public.artists
  for each row execute function public.artists_search_cascade();

create index tracks_search_gin on public.tracks using gin (search);
create index tracks_title_trgm on public.tracks using gin (lower(title) extensions.gin_trgm_ops);
create index tracks_genre_trgm on public.tracks using gin (lower(coalesce(genre, '')) extensions.gin_trgm_ops);
create index artists_name_trgm on public.artists using gin (lower(name) extensions.gin_trgm_ops);

-- Thresholds: word_similarity >= 0.5 catches one-letter typos in short words ("ambiant" -> "ambient")
-- that the default 0.6 operator threshold misses. Fine at MVP scale; revisit with Meilisearch at 10k+ tracks (plan §2).
-- security invoker: RLS still applies, so the public only ever finds approved tracks of published artists.
create or replace function public.search_catalog(q text, max_results int default 20)
returns table (kind text, id uuid, title text, subtitle text, artist_slug text, score real)
language sql stable security invoker set search_path = public, extensions as $$
  with input as (select lower(trim(coalesce(q, ''))) as q)
  select * from (
    select 'artist'::text, a.id, a.name, coalesce(a.bio, ''), a.slug,
           greatest(similarity(lower(a.name), input.q), word_similarity(input.q, lower(a.name)))::real
    from public.artists a, input
    where char_length(input.q) >= 2
      and (word_similarity(input.q, lower(a.name)) >= 0.5 or similarity(lower(a.name), input.q) >= 0.3 or a.name ilike '%' || input.q || '%')
    union all
    select 'track'::text, t.id, t.title, a.name || coalesce(' · ' || t.genre, ''), a.slug,
           greatest(similarity(lower(t.title), input.q), word_similarity(input.q, lower(t.title)),
                    word_similarity(input.q, lower(a.name)) * 0.9, word_similarity(input.q, lower(coalesce(t.genre, ''))) * 0.8,
                    ts_rank(t.search, plainto_tsquery('simple', input.q)))::real
    from public.tracks t join public.artists a on a.id = t.artist_id, input
    where char_length(input.q) >= 2
      and (t.search @@ plainto_tsquery('simple', input.q)
           or word_similarity(input.q, lower(t.title)) >= 0.5 or word_similarity(input.q, lower(a.name)) >= 0.5
           or word_similarity(input.q, lower(coalesce(t.genre, ''))) >= 0.5)
  ) hits (kind, id, title, subtitle, artist_slug, score)
  order by score desc, title
  limit greatest(1, least(max_results, 50));
$$;

grant execute on function public.search_catalog(text, int) to anon, authenticated;
