import Link from "next/link";

export const metadata = { title: "Terms of use · Nuvu Radio" };

export default function Page() {
  return (
    <main className="container prose">
      <p className="draft-banner" role="note"><strong>Draft, not legal advice.</strong> Plain-language draft for the MVP. Aden to review before public launch.</p>
      <h1>Terms of use</h1>
      <p className="lead">Nuvu Radio is a free community station for new and independent artists. By listening or uploading you agree to these terms.</p>
      <h2>Listening</h2>
      <p>Listening is free. Please don&apos;t record, rip or redistribute what you hear. Artists own their music.</p>
      <h2>Uploading</h2>
      <ul>
        <li>Only upload music you own 100% (recording, beat and lyrics) or have written permission for every part.</li>
        <li>No commercial or label releases. Playing those needs licences (OneMusic NZ / APRA AMCOS) that this station does not hold.</li>
        <li>Declare any AI use. Suno or Udio songs must have been made on a paid plan; free-plan songs are not eligible for rotation.</li>
        <li>Every upload is reviewed. We may reject or remove any track at any time.</li>
        <li>You grant us the <Link href="/licence">artist licence</Link>: free, non-exclusive and revocable. You keep ownership.</li>
      </ul>
      <h2>No money changes hands</h2>
      <p>The station is free and non-commercial during this phase. If that changes, these terms will be updated first and artists will be told.</p>
      <h2>Takedown</h2>
      <p>If something here is yours and shouldn&apos;t be, use the <Link href="/takedown">takedown page</Link>. Admins can remove a track in one click.</p>
      <p className="muted small">Last updated 10 December 2026. Questions or takedowns: see <Link href="/takedown">Takedown</Link>.</p>
    </main>
  );
}
