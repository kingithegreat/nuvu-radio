import Link from "next/link";

export const metadata = { title: "Artist licence · Nuvu Radio" };

export default function Page() {
  return (
    <main className="container prose">
      <p className="draft-banner" role="note"><strong>Draft, not legal advice.</strong> Plain-language draft for the MVP. Aden to review before public launch.</p>
      <h1>Artist licence</h1>
      <p className="lead">You keep ownership. You let Nuvu Radio stream your track, for free, for as long as you want.</p>
      <h2>The licence you grant</h2>
      <ul>
        <li><strong>Free:</strong> no fees either way.</li>
        <li><strong>Non-exclusive:</strong> put your music anywhere else you like.</li>
        <li><strong>Revocable:</strong> delete the track or ask us to, and it leaves rotation and your page.</li>
        <li><strong>Scope:</strong> streaming on the Nuvu Radio station and your artist page, plus the title, artist name and artwork to show what&apos;s playing.</li>
      </ul>
      <h2>What you promise</h2>
      <ul>
        <li>You own 100% of the recording, beat and lyrics, or have written permission for every part.</li>
        <li>Your AI declaration is true, and any Suno or Udio song was made on a paid plan.</li>
        <li>It isn&apos;t a commercial or label release.</li>
      </ul>
      <p className="muted small">Last updated 10 December 2026. Questions or takedowns: see <Link href="/takedown">Takedown</Link>.</p>
    </main>
  );
}
