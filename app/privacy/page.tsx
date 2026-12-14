import Link from "next/link";

export const metadata = { title: "Privacy · Nuvu Radio" };

export default function Page() {
  return (
    <main className="container prose">
      <p className="draft-banner" role="note"><strong>Draft, not legal advice.</strong> Plain-language draft for the MVP. Aden to review before public launch.</p>
      <h1>Privacy</h1>
      <p className="lead">We collect as little as we can.</p>
      <h2>What we store</h2>
      <ul>
        <li><strong>Listeners:</strong> nothing personal. Play counts use a random per-device ID, not your name, email or IP address.</li>
        <li><strong>Artists:</strong> your email (for the sign-in link), display name, uploaded audio, track details, rights answers and review results.</li>
      </ul>
      <h2>Where it lives</h2>
      <p>Supabase (database, sign-in, audio storage) and Vercel (website hosting), both on free tiers.</p>
      <h2>Your choices</h2>
      <p>You can delete your account, your artist profile and all your tracks yourself at any time from <Link href="/me">My account</Link>. Uploads also record that you confirmed you&apos;re 18 or older and accepted the Terms.</p>
      <h2>No selling, no ads tracking</h2>
      <p>We don&apos;t sell data and there are no advertising trackers.</p>
      <p className="muted small">Last updated 10 December 2026. Questions or takedowns: see <Link href="/takedown">Takedown</Link>.</p>
    </main>
  );
}
