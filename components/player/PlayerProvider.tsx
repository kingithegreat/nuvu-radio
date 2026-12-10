"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { needsResync } from "@/lib/station";
import type { NowPlaying, PublicTrack } from "@/lib/types";

type Mode = "live" | "ondemand";
// Each listener is held within 1 s of the shared clock, so any two listeners stay within the ±2 s A1 budget.
const RESYNC_TOLERANCE_S = 1;
interface PlayerState {
  np: NowPlaying | null; skewMs: number; mode: Mode; playing: boolean; loading: boolean; position: number;
  ondemand: PublicTrack | null; message: string | null;
  serverNow: () => number; toggleLive: () => void; playOnDemand: (t: PublicTrack) => void; backToLive: () => void; stop: () => void;
}
const Ctx = createContext<PlayerState | null>(null);
export const usePlayer = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("usePlayer outside PlayerProvider");
  return v;
};

declare global { interface Window { __nuvu?: { trackId: string | null; audioTime: number | null; expected: number | null; resyncs: number; playing: boolean } } }

function clientId() {
  try {
    let id = localStorage.getItem("nuvu_client");
    if (!id) { id = crypto.randomUUID(); localStorage.setItem("nuvu_client", id); }
    return id;
  } catch { return null; }
}

export function PlayerProvider({ initial, children }: { initial: NowPlaying | null; children: React.ReactNode }) {
  const [np, setNp] = useState<NowPlaying | null>(initial);
  const [skewMs, setSkew] = useState(0);
  const [mode, setMode] = useState<Mode>("live");
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [position, setPosition] = useState(0);
  const [ondemand, setOndemand] = useState<PublicTrack | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const loadedId = useRef<string | null>(null);
  const resyncs = useRef(0);
  const npRef = useRef(np); npRef.current = np;
  const skewRef = useRef(skewMs); skewRef.current = skewMs;
  const modeRef = useRef(mode); modeRef.current = mode;
  const playingRef = useRef(playing); playingRef.current = playing;
  const fetching = useRef(false);

  const serverNow = useCallback(() => Date.now() + skewRef.current, []);
  const expected = useCallback(() => {
    const cur = npRef.current?.current;
    return cur ? (serverNow() - cur.started_at) / 1000 : 0;
  }, [serverNow]);

  const refresh = useCallback(async () => {
    if (fetching.current) return;
    fetching.current = true;
    try {
      const t0 = performance.now();
      const res = await fetch("/api/now-playing", { cache: "no-store" });
      const t1 = performance.now();
      const data = (await res.json()) as NowPlaying;
      // Server clock at receipt ≈ server_time + half the round trip.
      setSkew(data.server_time + (t1 - t0) / 2 - Date.now());
      setNp(data);
    } catch {
      setMessage("Can't reach the station. Retrying…");
    } finally {
      fetching.current = false;
    }
  }, []);

  const loadLive = useCallback((cur: NonNullable<NowPlaying["current"]>) => {
    const a = audio.current!;
    loadedId.current = cur.id;
    setLoading(true);
    a.src = cur.audio_url;
    const seek = () => {
      a.currentTime = Math.max(0, Math.min(expected(), cur.duration_s - 0.5));
      a.play().then(() => { setPlaying(true); setLoading(false); }).catch(() => { setPlaying(false); setLoading(false); setMessage("Tap play to tune in"); });
      a.removeEventListener("loadedmetadata", seek);
    };
    // Buffering after the first seek can leave us a beat behind: once audio is actually playing, snap to the shared clock.
    const settle = () => {
      a.removeEventListener("playing", settle);
      if (loadedId.current === cur.id && Math.abs(a.currentTime - expected()) > 0.25) a.currentTime = expected();
    };
    a.addEventListener("loadedmetadata", seek);
    a.addEventListener("playing", settle);
    a.load();
    fetch("/api/plays", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ track_id: cur.id, client: clientId() }) }).catch(() => {});
  }, [expected]);

  useEffect(() => {
    const a = new Audio();
    a.preload = "none";
    audio.current = a;
    const onEnded = () => {
      if (modeRef.current === "live") refresh();
      else setPlaying(false);
    };
    const onError = () => { setLoading(false); setMessage("Couldn't load that track"); };
    a.addEventListener("ended", onEnded);
    a.addEventListener("error", onError);
    refresh();
    return () => { a.pause(); a.removeEventListener("ended", onEnded); a.removeEventListener("error", onError); };
  }, [refresh]);

  // Heartbeat: progress, drift correction (>2 s), auto-advance, periodic refresh.
  useEffect(() => {
    let lastRefresh = Date.now();
    const id = window.setInterval(() => {
      const a = audio.current;
      const cur = npRef.current?.current;
      const exp = expected();
      if (modeRef.current === "live") {
        setPosition(cur ? Math.max(0, Math.min(exp, cur.duration_s)) : 0);
        if (cur && playingRef.current && a && a.readyState >= 1 && loadedId.current === cur.id && needsResync(a.currentTime, exp, RESYNC_TOLERANCE_S)) {
          a.currentTime = exp;
          resyncs.current += 1;
        }
        const ended = !cur || serverNow() >= cur.ends_at;
        if ((ended && Date.now() - lastRefresh > 1500) || Date.now() - lastRefresh > 20_000) { lastRefresh = Date.now(); refresh(); }
      } else if (a) {
        setPosition(a.currentTime);
      }
      window.__nuvu = { trackId: modeRef.current === "live" ? cur?.id ?? null : null, audioTime: a && a.src ? a.currentTime : null, expected: cur ? exp : null, resyncs: resyncs.current, playing: playingRef.current };
    }, 500);
    return () => window.clearInterval(id);
  }, [expected, refresh, serverNow]);

  // Auto-advance: when the schedule moves on while we're live, load the new track at its offset.
  useEffect(() => {
    const cur = np?.current;
    if (mode === "live" && playing && cur && loadedId.current !== cur.id) loadLive(cur);
  }, [np, mode, playing, loadLive]);

  const toggleLive = useCallback(() => {
    const a = audio.current!;
    setMessage(null);
    if (modeRef.current === "live" && playingRef.current) { a.pause(); setPlaying(false); return; }
    setMode("live");
    setOndemand(null);
    const cur = npRef.current?.current;
    if (!cur) { setMessage("Nothing on air right now. The next track starts soon."); return; }
    loadLive(cur);
  }, [loadLive]);

  const playOnDemand = useCallback((t: PublicTrack) => {
    const a = audio.current!;
    setMessage(null);
    if (modeRef.current === "ondemand" && loadedId.current === t.id) {
      if (playingRef.current) { a.pause(); setPlaying(false); } else { a.play().then(() => setPlaying(true)).catch(() => {}); }
      return;
    }
    setMode("ondemand");
    setOndemand(t);
    loadedId.current = t.id;
    a.src = t.audio_url;
    a.currentTime = 0;
    setLoading(true);
    a.play().then(() => { setPlaying(true); setLoading(false); }).catch(() => { setPlaying(false); setLoading(false); });
  }, []);

  const backToLive = useCallback(() => { setMode("live"); setOndemand(null); setPlaying(false); loadedId.current = null; setTimeout(() => toggleLive(), 0); }, [toggleLive]);
  const stop = useCallback(() => { audio.current?.pause(); setPlaying(false); }, []);

  const value = useMemo<PlayerState>(() => ({ np, skewMs, mode, playing, loading, position, ondemand, message, serverNow, toggleLive, playOnDemand, backToLive, stop }),
    [np, skewMs, mode, playing, loading, position, ondemand, message, serverNow, toggleLive, playOnDemand, backToLive, stop]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
