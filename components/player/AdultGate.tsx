"use client";
import { useEffect, useRef } from "react";
import { usePlayer } from "./PlayerProvider";

/** R3: simple 18+ confirmation in front of explicit-friendly sections. Remembered on this device once confirmed. */
export function AdultGate() {
  const p = usePlayer();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (p.gate && !d.open) d.showModal();
    if (!p.gate && d.open) d.close();
  }, [p.gate]);
  return (
    <dialog ref={ref} className="modal adult-gate" aria-labelledby="gate-title" aria-describedby="gate-body" onCancel={(e) => { e.preventDefault(); p.answerGate(false); }}>
      <div className="stack">
        <span className="explicit-badge explicit-badge-md" aria-hidden="true">E</span>
        <h2 id="gate-title" className="section-title">{p.gate?.title ?? "Explicit content"}</h2>
        <p id="gate-body" className="muted">Explicit tracks can have strong language and adult themes. They only play in explicit-friendly slots. Confirm you&apos;re 18 or older to listen. We&apos;ll remember this on this device.</p>
        <div className="chip-row">
          <button className="btn btn-primary" onClick={() => p.answerGate(true)} autoFocus>I&apos;m 18 or older</button>
          <button className="btn btn-ghost" onClick={() => p.answerGate(false)}>Not now</button>
        </div>
      </div>
    </dialog>
  );
}
