import { TakedownForm } from "@/components/TakedownForm";
import { TAKEDOWN_EMAIL } from "@/lib/config";

export const metadata = { title: "Takedown · Nuvu Radio" };

export default async function Takedown({ searchParams }: { searchParams: Promise<{ track?: string }> }) {
  const track = (await searchParams).track;
  return (
    <main className="container prose">
      <p className="draft-banner" role="note"><strong>Draft, not legal advice.</strong> Aden to confirm the takedown inbox before public launch.</p>
      <h1>Takedown</h1>
      <p className="lead">If a track on Nuvu Radio is yours and you didn&apos;t agree to it being here, tell us and we&apos;ll take it down.</p>
      <h2>Request a takedown</h2>
      <TakedownForm initialRef={typeof track === "string" ? track.slice(0, 300) : ""} />
      <p className="muted small">Requests go to the review queue and to the takedown inbox (<code>{TAKEDOWN_EMAIL}</code>, a placeholder until Aden confirms the real address). No email is sent automatically yet.</p>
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
