"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { pickLiveSource } from "@/lib/live";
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

export type Source = "mp3" | "hls-native" | "hls.js" | "mp3-fallback" | "live-dj";
declare global { interface Window { __nuvu?: { trackId: string | null; audioTime: number | null; expected: number | null; resyncs: number; playing: boolean; source: Source | null; ondemandId: string | null } } }
type HlsLike = { destroy(): void };

/** Test/debug override: localStorage nuvu_hls = "js" | "native" | "off" (MP3 only). */
function hlsPreference(): "auto" | "js" | "native" | "off" {
  try { const v = localStorage.getItem("nuvu_hls"); return v === "js" || v === "off" || v === "native" ? v : "auto"; } catch { return "auto"; }
}
function logPlay(trackId: string) {
  fetch("/api/plays", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ track_id: trackId, client: clientId() }) }).catch(() => {});
}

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
  const hls = useRef<HlsLike | null>(null);
  const fallbackRef = useRef<(() => void) | null>(null);
  const source = useRef<Source | null>(null);
  const detachHls = useCallback(() => { hls.current?.destroy(); hls.current = null; }, []);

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
    detachHls();
    source.current = "mp3"; // live uses progressive MP3: byte-accurate seeking keeps every listener on the shared clock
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
    logPlay(cur.id);
  }, [expected, detachHls]);

  useEffect(() => {
    const a = new Audio();
    a.preload = "none";
    audio.current = a;
    const onEnded = () => {
      if (modeRef.current === "live") refresh();
      else setPlaying(false);
    };
    const onError = () => {
      if (source.current === "hls-native" && fallbackRef.current) { fallbackRef.current(); return; }
      setLoading(false); setMessage("Couldn't load that track");
    };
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
      window.__nuvu = { trackId: modeRef.current === "live" ? cur?.id ?? null : null, audioTime: a && a.src ? a.currentTime : null, expected: cur ? exp : null, resyncs: resyncs.current, playing: playingRef.current, source: source.current, ondemandId: modeRef.current === "ondemand" ? loadedId.current : null };
    }, 500);
    return () => window.clearInterval(id);
  }, [expected, refresh, serverNow]);

  // Auto-advance: when the schedule moves on while we're live, load the new track at its offset.
  useEffect(() => {
    const cur = np?.current;
    if (mode === "live" && playing && cur && loadedId.current !== cur.id && source.current !== "live-dj") loadLive(cur);
  }, [np, mode, playing, loadLive]);

  const toggleLive = useCallback(() => {
    const a = audio.current!;
    setMessage(null);
    if (modeRef.current === "live" && playingRef.current) { a.pause(); setPlaying(false); return; }
    setMode("live");
    setOndemand(null);
    // NR-23 (design only, flag off by default): a live DJ stream would take over from the schedule here.
    const live = pickLiveSource(process.env.NEXT_PUBLIC_LIVE_STREAM_URL);
    if (live.kind === "live") {
      detachHls(); source.current = "live-dj"; loadedId.current = "live-dj"; a.src = live.url;
      a.play().then(() => setPlaying(true)).catch(() => setMessage("Tap play to tune in"));
      return;
    }
    const cur = npRef.current?.current;
    if (!cur) { setMessage("Nothing on air right now. The next track starts soon."); return; }
    loadLive(cur);
  }, [loadLive, detachHls]);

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
    detachHls();
    setLoading(true);
    const start = () => a.play().then(() => { setPlaying(true); setLoading(false); }).catch(() => { setPlaying(false); setLoading(false); });
    // NR-14: HLS first (native where the browser has it, hls.js elsewhere); progressive MP3 if HLS fails.
    const fallback = () => {
      if (loadedId.current !== t.id || source.current === "mp3-fallback") return;
      detachHls();
      source.current = "mp3-fallback";
      fallbackRef.current = null;
      a.src = t.audio_url;
      start();
    };
    fallbackRef.current = fallback;
    const pref = hlsPreference();
    const native = () => { source.current = "hls-native"; a.src = t.hls_url!; start(); };
    const canNative = Boolean(a.canPlayType("application/vnd.apple.mpegurl"));
    // hls.js wherever Media Source Extensions exist (Chrome/Edge/Firefox/Android, desktop Safari): Chrome 156's new
    // built-in HLS failed on signed cross-origin fMP4 playlists in testing. Native HLS where MSE is missing (older iPhone
    // Safari). Progressive MP3 if neither works or the stream errors.
    if (!t.hls_url || pref === "off") { source.current = "mp3"; a.src = t.audio_url; start(); }
    else if (pref === "native") { if (canNative) native(); else fallback(); }
    else {
      void import("hls.js").then(({ default: Hls }) => {
        if (loadedId.current !== t.id) return;
        if (!Hls.isSupported()) return canNative && pref !== "js" ? native() : fallback();
        const h = new Hls({ maxBufferLength: 30 });
        hls.current = h;
        source.current = "hls.js";
        h.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal) fallback(); });
        h.on(Hls.Events.MANIFEST_PARSED, () => start());
        h.loadSource(t.hls_url!);
        h.attachMedia(a);
      }).catch(fallback);
    }
    logPlay(t.id);
  }, [detachHls]);

  const backToLive = useCallback(() => { setMode("live"); setOndemand(null); setPlaying(false); loadedId.current = null; setTimeout(() => toggleLive(), 0); }, [toggleLive]);
  const stop = useCallback(() => { audio.current?.pause(); setPlaying(false); }, []);

  // NR-21: Media Session (lock screen / notification / headset controls).
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const t = mode === "ondemand" ? ondemand : np?.current ?? null;
    ms.metadata = t ? new MediaMetadata({ title: t.title, artist: t.artist.name, album: mode === "live" ? "Nuvu Radio · Live" : "Nuvu Radio",
      artwork: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" }] }) : null;
    ms.playbackState = playing ? "playing" : t ? "paused" : "none";
    const set = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => { try { ms.setActionHandler(a, h); } catch { /* unsupported action */ } };
    set("play", () => { if (modeRef.current === "live") toggleLive(); else audio.current?.play().then(() => setPlaying(true)).catch(() => {}); });
    set("pause", () => { audio.current?.pause(); setPlaying(false); });
    set("stop", () => { audio.current?.pause(); setPlaying(false); });
    // Live radio can't seek or skip (everyone hears the same moment); on-demand can seek.
    set("seekto", mode === "ondemand" ? (d) => { if (audio.current && d.seekTime != null) audio.current.currentTime = d.seekTime; } : null);
    set("seekbackward", mode === "ondemand" ? () => { if (audio.current) audio.current.currentTime = Math.max(0, audio.current.currentTime - 10); } : null);
    set("seekforward", mode === "ondemand" ? () => { if (audio.current) audio.current.currentTime += 10; } : null);
    set("nexttrack", null);
    set("previoustrack", null);
  }, [np, mode, ondemand, playing, toggleLive]);

  const value = useMemo<PlayerState>(() => ({ np, skewMs, mode, playing, loading, position, ondemand, message, serverNow, toggleLive, playOnDemand, backToLive, stop }),
    [np, skewMs, mode, playing, loading, position, ondemand, message, serverNow, toggleLive, playOnDemand, backToLive, stop]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
