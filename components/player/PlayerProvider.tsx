"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ADULT_KEY } from "@/lib/explicit";
import { pickLiveSource } from "@/lib/live";
import { needsResync } from "@/lib/station";
import type { NowPlaying, PublicTrack } from "@/lib/types";

type Mode = "live" | "ondemand";
/** What the listener should see: R3 adds explicit connecting / buffering / reconnecting / offline states. */
export type PlayStatus = "idle" | "connecting" | "buffering" | "playing" | "paused" | "reconnecting" | "offline";
type Gate = { title: string; resolve: (ok: boolean) => void } | null;
// Each listener is held within 1 s of the shared clock, so any two listeners stay within the ±2 s A1 budget.
const RESYNC_TOLERANCE_S = 1;
interface PlayerState {
  np: NowPlaying | null; skewMs: number; mode: Mode; playing: boolean; loading: boolean; position: number;
  ondemand: PublicTrack | null; message: string | null; status: PlayStatus;
  serverNow: () => number; toggleLive: () => void; playOnDemand: (t: PublicTrack) => void; backToLive: () => void; stop: () => void;
  /** R3 18+ gate (remembered on this device). */
  adultOk: boolean; gate: Gate; answerGate: (ok: boolean) => void; requestAdult: (title: string) => Promise<boolean>;
}
function readAdult() { try { return localStorage.getItem(ADULT_KEY) === "1"; } catch { return false; } }
const Ctx = createContext<PlayerState | null>(null);
const STATION_UNREACHABLE = "Can't reach the station. Retrying…";
const RECONNECTING_MSG = "Connection dropped. Reconnecting…";
const OFFLINE_MSG = "You're offline. We'll reconnect when you're back.";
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
  const [status, setStatus] = useState<PlayStatus>("idle");
  const [adultOk, setAdultOk] = useState(false);
  const [gate, setGate] = useState<Gate>(null);
  const adultRef = useRef(false);
  const retry = useRef<{ n: number; timer: number | null }>({ n: 0, timer: null });
  const wantPlay = useRef(false); // the listener pressed play and hasn't paused: drives reconnects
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
      setMessage((m) => (m === STATION_UNREACHABLE ? null : m));
    } catch {
      setMessage(navigator.onLine === false ? OFFLINE_MSG : STATION_UNREACHABLE);
    } finally {
      fetching.current = false;
    }
  }, []);

  const loadLive = useCallback((cur: NonNullable<NowPlaying["current"]>) => {
    const a = audio.current!;
    detachHls();
    source.current = "mp3"; // live uses progressive MP3: byte-accurate seeking keeps every listener on the shared clock
    loadedId.current = cur.id;
    wantPlay.current = true;
    setLoading(true);
    setStatus((s) => (s === "reconnecting" ? s : "connecting"));
    a.src = cur.audio_url;
    const seek = () => {
      a.currentTime = Math.max(0, Math.min(expected(), cur.duration_s - 0.5));
      a.play().then(() => { setPlaying(true); setLoading(false); }).catch(() => { setPlaying(false); setLoading(false); setStatus("paused"); wantPlay.current = false; setMessage("Tap play to tune in"); });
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
      setLoading(false);
      // Live radio should never just die on a network blip: reconnect with backoff while the listener wants to listen.
      if (modeRef.current === "live" && wantPlay.current) { scheduleReconnect.current(); return; }
      setStatus("paused"); setMessage("Couldn't load that track. Tap play to try again.");
    };
    const onWaiting = () => { if (wantPlay.current) setStatus((s) => (s === "reconnecting" || s === "connecting" ? s : "buffering")); };
    const onPlaying = () => {
      setStatus("playing"); setLoading(false);
      if (retry.current.n > 0) { retry.current.n = 0; setMessage((m) => (m === RECONNECTING_MSG || m === OFFLINE_MSG ? "Back on air" : m)); window.setTimeout(() => setMessage((m) => (m === "Back on air" ? null : m)), 2500); }
    };
    const onPause = () => { if (!wantPlay.current) setStatus("paused"); };
    a.addEventListener("ended", onEnded);
    a.addEventListener("error", onError);
    a.addEventListener("waiting", onWaiting);
    a.addEventListener("stalled", onWaiting);
    a.addEventListener("playing", onPlaying);
    a.addEventListener("pause", onPause);
    adultRef.current = readAdult(); setAdultOk(adultRef.current);
    refresh();
    return () => { a.pause(); a.removeEventListener("ended", onEnded); a.removeEventListener("error", onError); a.removeEventListener("waiting", onWaiting);
      a.removeEventListener("stalled", onWaiting); a.removeEventListener("playing", onPlaying); a.removeEventListener("pause", onPause); };
  }, [refresh]);

  // R3: graceful reconnects. Backoff 1 s, 2 s, 4 s … up to 15 s; resumes at the shared live position, not where it dropped.
  const scheduleReconnect = useRef<() => void>(() => {});
  scheduleReconnect.current = () => {
    if (retry.current.timer) return;
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    setStatus(offline ? "offline" : "reconnecting");
    setMessage(offline ? OFFLINE_MSG : RECONNECTING_MSG);
    if (offline) return; // the "online" event resumes us
    const delay = Math.min(15_000, 1000 * 2 ** retry.current.n);
    retry.current.n += 1;
    retry.current.timer = window.setTimeout(async () => {
      retry.current.timer = null;
      if (!wantPlay.current || modeRef.current !== "live") return;
      await refresh();
      const cur = npRef.current?.current;
      if (cur) { loadedId.current = null; loadLiveRef.current(cur); } else scheduleReconnect.current();
    }, delay);
  };
  const loadLiveRef = useRef<(c: NonNullable<NowPlaying["current"]>) => void>(() => {});
  useEffect(() => {
    const onOffline = () => { if (wantPlay.current) { setStatus("offline"); setMessage(OFFLINE_MSG); } };
    const onOnline = () => {
      setMessage((m) => (m === OFFLINE_MSG ? null : m));
      if (wantPlay.current && modeRef.current === "live") { retry.current.n = 0; if (retry.current.timer) { clearTimeout(retry.current.timer); retry.current.timer = null; } scheduleReconnect.current(); }
      else refresh();
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => { window.removeEventListener("offline", onOffline); window.removeEventListener("online", onOnline); };
  }, [refresh]);

  // R3: 18+ gate. Resolves true straight away once confirmed on this device.
  const requestAdult = useCallback((title: string) => {
    if (adultRef.current) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => setGate({ title, resolve }));
  }, []);
  const answerGate = useCallback((ok: boolean) => {
    if (ok) { adultRef.current = true; setAdultOk(true); try { localStorage.setItem(ADULT_KEY, "1"); } catch { /* private mode: remember for this visit */ } }
    setGate((g) => { g?.resolve(ok); return null; });
  }, []);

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

  loadLiveRef.current = loadLive;
  // Auto-advance: when the schedule moves on while we're live, load the new track at its offset.
  // An explicit track (only scheduled in explicit-friendly slots) needs the 18+ confirmation first.
  useEffect(() => {
    const cur = np?.current;
    if (!(mode === "live" && playing && cur && loadedId.current !== cur.id && source.current !== "live-dj")) return;
    if (cur.explicit && !adultRef.current) {
      audio.current?.pause(); setPlaying(false); wantPlay.current = false; setStatus("paused"); loadedId.current = null;
      void requestAdult("Explicit-friendly hours have started").then((ok) => { if (ok) { const c = npRef.current?.current; if (c) loadLive(c); } });
      return;
    }
    loadLive(cur);
  }, [np, mode, playing, loadLive, requestAdult]);

  const toggleLive = useCallback(() => {
    const a = audio.current!;
    setMessage(null);
    if (modeRef.current === "live" && (playingRef.current || wantPlay.current)) {
      a.pause(); setPlaying(false); wantPlay.current = false; setStatus("paused"); setLoading(false);
      if (retry.current.timer) { clearTimeout(retry.current.timer); retry.current.timer = null; }
      return;
    }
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
    if (!cur) { setMessage((npRef.current?.next.length ?? 0) > 0 ? "Nothing on air right now. The next track starts soon." : "Nothing on air yet. The first tracks are on their way."); return; }
    if (cur.explicit && !adultRef.current) {
      void requestAdult("This part of the station is explicit-friendly").then((ok) => { if (ok) { const c = npRef.current?.current; if (c) loadLive(c); } });
      return;
    }
    loadLive(cur);
  }, [loadLive, detachHls, requestAdult]);

  const playOnDemand = useCallback((t: PublicTrack) => {
    const a = audio.current!;
    setMessage(null);
    if (t.explicit && !adultRef.current) { void requestAdult(t.title + " is explicit").then((ok) => { if (ok) playOnDemandRef.current(t); }); return; }
    wantPlay.current = true;
    if (modeRef.current === "ondemand" && loadedId.current === t.id) {
      if (playingRef.current) { a.pause(); setPlaying(false); } else { a.play().then(() => setPlaying(true)).catch(() => {}); }
      return;
    }
    setMode("ondemand");
    setOndemand(t);
    loadedId.current = t.id;
    detachHls();
    setLoading(true);
    setStatus("connecting");
    const start = () => a.play().then(() => { setPlaying(true); setLoading(false); }).catch(() => { setPlaying(false); setLoading(false); setStatus("paused"); });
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
  }, [detachHls, requestAdult]);
  const playOnDemandRef = useRef(playOnDemand);
  playOnDemandRef.current = playOnDemand;

  const backToLive = useCallback(() => { setMode("live"); setOndemand(null); setPlaying(false); loadedId.current = null; setTimeout(() => toggleLive(), 0); }, [toggleLive]);
  const stop = useCallback(() => { audio.current?.pause(); setPlaying(false); wantPlay.current = false; setStatus("paused"); }, []);

  // NR-21: Media Session (lock screen / notification / headset controls).
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const t = mode === "ondemand" ? ondemand : np?.current ?? null;
    const art = [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" }];
    ms.metadata = t ? new MediaMetadata({ title: t.title + (t.explicit ? " (Explicit)" : ""), artist: t.artist.name, album: mode === "live" ? "Nuvu Radio · Live" : "Nuvu Radio",
      artwork: t.artwork_url ? [{ src: t.artwork_url, sizes: "512x512" }, ...art] : art }) : null;
    ms.playbackState = playing ? "playing" : t ? "paused" : "none";
    const set = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => { try { ms.setActionHandler(a, h); } catch { /* unsupported action */ } };
    set("play", () => { if (modeRef.current === "live") toggleLive(); else audio.current?.play().then(() => setPlaying(true)).catch(() => {}); });
    set("pause", () => { audio.current?.pause(); setPlaying(false); wantPlay.current = false; setStatus("paused"); });
    set("stop", () => { audio.current?.pause(); setPlaying(false); wantPlay.current = false; setStatus("paused"); });
    // Live radio can't seek or skip (everyone hears the same moment); on-demand can seek.
    set("seekto", mode === "ondemand" ? (d) => { if (audio.current && d.seekTime != null) audio.current.currentTime = d.seekTime; } : null);
    set("seekbackward", mode === "ondemand" ? () => { if (audio.current) audio.current.currentTime = Math.max(0, audio.current.currentTime - 10); } : null);
    set("seekforward", mode === "ondemand" ? () => { if (audio.current) audio.current.currentTime += 10; } : null);
    set("nexttrack", null);
    set("previoustrack", null);
  }, [np, mode, ondemand, playing, toggleLive]);

  // Lock-screen progress: on-demand tracks seek; live shows read-only progress through the current track.
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator) || !navigator.mediaSession.setPositionState) return;
    const t = mode === "ondemand" ? ondemand : np?.current ?? null;
    const duration = t?.duration_s ?? 0;
    try { if (t && duration > 0) navigator.mediaSession.setPositionState({ duration, position: Math.min(Math.max(0, position), duration), playbackRate: 1 }); } catch { /* bad values mid-switch */ }
  }, [mode, ondemand, np, position]);

  const value = useMemo<PlayerState>(() => ({ np, skewMs, mode, playing, loading, position, ondemand, message, status, serverNow, toggleLive, playOnDemand, backToLive, stop, adultOk, gate, answerGate, requestAdult }),
    [np, skewMs, mode, playing, loading, position, ondemand, message, status, serverNow, toggleLive, playOnDemand, backToLive, stop, adultOk, gate, answerGate, requestAdult]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
