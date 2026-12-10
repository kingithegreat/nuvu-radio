import { TAKEDOWN_EMAIL } from "@/lib/config";

export const metadata = { title: "Takedown · Nuvu Radio" };

export default function Takedown() {
  return (
    <main className="container prose">
      <p className="draft-banner" role="note"><strong>Draft, not legal advice.</strong> Aden to confirm the takedown inbox before public launch.</p>
      <h1>Takedown</h1>
      <p className="lead">If a track on Nuvu Radio is yours and you didn&apos;t agree to it being here, tell us and we&apos;ll take it down.</p>
      <h2>Contact</h2>
      <p>Email <a href={`mailto:${TAKEDOWN_EMAIL}`}>{TAKEDOWN_EMAIL}</a> with the track title, the artist name shown, and how you&apos;re connected to the work.</p>
      <h2>What happens</h2>
      <ol>
        <li>An admin removes the track from rotation with one click, usually within 48 hours.</li>
        <li>It leaves the schedule immediately and stops being playable.</li>
        <li>We tell the uploader and keep a note of the reason.</li>
      </ol>
      <p className="muted small">Last updated 10 December 2026.</p>
    </main>
  );
}
