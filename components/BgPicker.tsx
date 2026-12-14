"use client";
import { useEffect, useState } from "react";

const BACKGROUNDS = [
  { id: "midnight", label: "Midnight" },
  { id: "wave", label: "Soundwave" },
  { id: "grid", label: "Studio Grid" },
  { id: "aurora", label: "Aurora" },
  { id: "sunset", label: "Sunset FM" },
] as const;

type BgId = (typeof BACKGROUNDS)[number]["id"];
const KEY = "nuvu-bg";

export function BgPicker() {
  const [bg, setBg] = useState<BgId>("midnight");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(KEY) as BgId | null;
      if (saved && BACKGROUNDS.some((b) => b.id === saved)) {
        document.documentElement.dataset.bg = saved;
        setBg(saved);
      }
    } catch { /* ignore storage errors */ }
  }, []);

  function pick(id: BgId) {
    setBg(id);
    document.documentElement.dataset.bg = id;
    try { localStorage.setItem(KEY, id); } catch { /* ignore */ }
  }

  return (
    <div className="bg-picker" role="group" aria-label="Background style">
      <span className="muted small">Background:</span>
      {BACKGROUNDS.map((b) => (
        <button key={b.id} type="button" className={`bg-chip${bg === b.id ? " bg-chip-on" : ""}`}
          aria-pressed={bg === b.id} onClick={() => pick(b.id)}>
          {b.label}
        </button>
      ))}
    </div>
  );
}
