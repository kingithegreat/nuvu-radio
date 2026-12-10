import { ImageResponse } from "next/og";

export const OG_SIZE = { width: 1200, height: 630 };

function hue(seed: string) { let h = 2166136261; for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619); return (h >>> 0) % 360; }

/** NR-22 share card. Generic card for anything not public (unpublished artists like Longwhite420, pending tracks). */
export function ogCard({ seed, kicker, title, subtitle, test }: { seed: string; kicker: string; title: string; subtitle?: string; test?: boolean }) {
  const h1 = hue(seed);
  const h2 = (h1 + 90) % 360;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#0A0A12", color: "#F4F4FA", padding: 64, fontFamily: "sans-serif" }}>
        <div style={{ width: 380, height: 380, borderRadius: 48, marginTop: 60, background: `linear-gradient(135deg, hsl(${h1} 90% 60%), hsl(${h2} 90% 45%))`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 180, fontWeight: 700 }}>
          {title.replace(/\(test audio\)/i, "").trim().slice(0, 1).toUpperCase()}
        </div>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", marginLeft: 64, flex: 1 }}>
          <div style={{ fontSize: 28, letterSpacing: 6, textTransform: "uppercase", color: "#9EA3C0" }}>{kicker}</div>
          <div style={{ fontSize: title.length > 28 ? 60 : 76, fontWeight: 700, lineHeight: 1.05, marginTop: 16 }}>{title}</div>
          {subtitle ? <div style={{ fontSize: 34, color: "#C9CCE0", marginTop: 20 }}>{subtitle}</div> : null}
          {test ? <div style={{ display: "flex", marginTop: 28, fontSize: 24, padding: "8px 18px", borderRadius: 999, border: "2px solid #FFB547", color: "#FFB547", alignSelf: "flex-start" }}>TEST AUDIO</div> : null}
          <div style={{ marginTop: "auto", fontSize: 30, fontWeight: 700 }}>Nuvu Radio · live, independent, free</div>
        </div>
      </div>
    ),
    OG_SIZE,
  );
}
