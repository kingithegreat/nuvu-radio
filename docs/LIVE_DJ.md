# Live DJ hook (NR-23): design only

**Status: design only. No VPS has been provisioned, nothing is paid for, and the flag is OFF by default.**

## Goal
Let a DJ (Aden or a guest) go live on Nuvu Radio, temporarily replacing the scheduled virtual-live loop. When the DJ stops, everyone drops back to the schedule at the right moment.

## How the player decides (already in the code)
- `lib/live.ts` → `pickLiveSource(url, enabled)` is a pure function, unit-tested in `tests/r2-features.test.ts`.
  - It returns `{ kind: "live", url }` **only** when `NEXT_PUBLIC_LIVE_DJ_ENABLED=on` **and** `NEXT_PUBLIC_LIVE_STREAM_URL` is a valid `https://` URL.
  - An empty, whitespace, malformed or non-https URL means the schedule is used. The test "player ignores an empty live URL" covers this.
- `PlayerProvider.toggleLive()` calls it before tuning in. With the flag off (the default), the code path never runs.
- While a live source is playing, auto-advance and drift-correction are skipped (`source === "live-dj"`).

## Proposed architecture (when Aden says yes)
| Piece | Free option | Notes |
|---|---|---|
| Encoder | BUTT or Mixxx on kingsPc | Sends Icecast/SHOUTcast |
| Server | Icecast 2 on a box Aden already owns, or a free Icecast host | **No VPS rental without Aden's yes.** Needs a public **https** URL (browsers block mixed content) |
| Signalling | `live_sessions` row (start/stop, stream URL), Supabase Realtime or a `/api/now-playing` field | Today the URL is a build-time env var. The runtime switch would come from the DB |
| Recording | Optional. Icecast dump into Storage counts against the 1 GB free tier | Off by default |

## Runtime switch (future work)
1. Add `live_sessions(id, stream_url check (stream_url like 'https://%'), started_at, ended_at, started_by)`. Only admins can insert.
2. `/api/now-playing` returns `live: { url } | null` for the open session.
3. The player calls `pickLiveSource(np.live?.url, LIVE_DJ_ENABLED)` on each refresh. If the stream errors or the session ends, it falls back to `resolveNowPlaying()`, so listeners rejoin the schedule in sync.

## Risks and open questions for Aden
- Licensing: live sets must follow the same rights rules (own or licensed music only).
- Hosting: a free Icecast host may add ads or limit listeners. A VPS costs money, so it waits on Aden's yes.
- Latency: Icecast adds 5–20 s, so live listeners won't be sample-accurate with each other (that's fine for live).
