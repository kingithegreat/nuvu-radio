"use client";
import Link from "next/link";

/** R3: friendly error state for any page (the player keeps playing; it lives in the layout). */
export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="container narrow">
      <div className="empty card">
        <p className="empty-title">Something went wrong loading this page</p>
        <p className="muted">The station is still on air. Try again, or head back home.</p>
        <div className="chip-row">
          <button className="btn btn-primary" onClick={reset}>Try again</button>
          <Link className="btn btn-ghost" href="/">Home</Link>
        </div>
      </div>
    </main>
  );
}
