export function SearchForm({ defaultValue = "" }: { defaultValue?: string }) {
  return (
    <form action="/search" method="get" role="search" className="search-form">
      <label htmlFor="q" className="sr-only">Search artists, songs or genres</label>
      <input id="q" name="q" type="search" defaultValue={defaultValue} placeholder="Search artists, songs or genres (e.g. “Streetlight”)" autoComplete="off" minLength={2} required />
      <button type="submit" className="btn btn-primary">Search</button>
    </form>
  );
}
