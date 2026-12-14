/** R3: the "E" label shown wherever an explicit track appears. */
export function ExplicitBadge({ size = "sm" }: { size?: "sm" | "md" }) {
  return <span className={`explicit-badge explicit-badge-${size}`} title="Explicit: plays only in 18+ explicit-friendly slots" aria-label="Explicit" role="img">E</span>;
}
