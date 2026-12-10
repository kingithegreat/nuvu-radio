function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Generated cover art (no image downloads): gradient + rings, unique per track/artist. */
export function Artwork({ seed, label, size = "md", spinning = false, src = null }: { seed: string; label?: string; size?: "sm" | "md" | "lg" | "xl"; spinning?: boolean; src?: string | null }) {
  if (src) {
    // Plain <img>: artist artwork comes from the public Supabase bucket; skipping next/image avoids image-optimisation quota.
    return <span className={`art art-${size} art-img`} aria-hidden="true"><img src={src} alt="" loading="lazy" decoding="async" /></span>;
  }
  const h = hash(seed);
  const h1 = h % 360;
  const h2 = (h1 + 60 + ((h >> 9) % 120)) % 360;
  const angle = (h >> 3) % 360;
  return (
    <span className={`art art-${size}${spinning ? " art-spin" : ""}`} style={{ ["--h1" as string]: h1, ["--h2" as string]: h2, ["--a" as string]: `${angle}deg` }} aria-hidden="true">
      <span className="art-rings" />
      {label ? <span className="art-label">{label.replace(/\(test audio\)/i, "").trim().slice(0, 1)}</span> : null}
    </span>
  );
}
