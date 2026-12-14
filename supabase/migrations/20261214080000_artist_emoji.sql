-- Artist signature emoji (optional, shown on artist profile, artist cards, and the spinning live vinyl record).
alter table public.artists
  add column if not exists emoji text
  check (emoji is null or char_length(emoji) <= 16);
