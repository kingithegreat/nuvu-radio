"use client";
import { useEffect, useState } from "react";

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
const KEY = "nuvu_install_dismissed";

/** NR-21: "Install Nuvu" banner (Chrome/Edge/Android beforeinstallprompt; iOS gets Add-to-Home-Screen instructions). */
export function InstallPrompt() {
  const [evt, setEvt] = useState<BIPEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;
    let dismissed = false;
    try { dismissed = localStorage.getItem(KEY) === "1"; } catch { /* private mode */ }
    if (standalone || dismissed) return;
    const onBip = (e: Event) => { e.preventDefault(); setEvt(e as BIPEvent); setHidden(false); };
    window.addEventListener("beforeinstallprompt", onBip);
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);
    let t: number | undefined;
    if (isIos) { setIos(true); t = window.setTimeout(() => setHidden(false), 4000); }
    const onInstalled = () => setHidden(true);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onBip); window.removeEventListener("appinstalled", onInstalled); if (t) clearTimeout(t); };
  }, []);
  if (hidden) return null;
  const dismiss = () => { setHidden(true); try { localStorage.setItem(KEY, "1"); } catch { /* ignore */ } };
  return (
    <aside className="install-prompt" role="dialog" aria-label="Install Nuvu Radio" data-testid="install-prompt">
      <img src="/icons/icon-192.png" alt="" width={40} height={40} />
      <div className="install-copy">
        <strong>Install Nuvu</strong>
        <span className="muted small">{ios ? "Tap Share, then Add to Home Screen, for lock-screen controls." : "Add it to your home screen. Lock-screen controls included."}</span>
      </div>
      {evt ? <button className="btn btn-primary btn-sm" onClick={async () => { await evt.prompt(); const c = await evt.userChoice; if (c.outcome === "accepted") setHidden(true); setEvt(null); }}>Install</button> : null}
      <button className="btn btn-ghost btn-sm" onClick={dismiss} aria-label="Not now">Not now</button>
    </aside>
  );
}
