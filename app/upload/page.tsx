import Link from "next/link";
import { redirect } from "next/navigation";
import { UploadForm } from "@/components/UploadForm";
import { signInHref } from "@/lib/auth";
import { GENRES } from "@/lib/config";
import { getRepo } from "@/lib/data/repo";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Upload · Nuvu Radio" };

export default async function UploadPage() {
  const viewer = await getViewer();
  // R3: first-time artists set up their profile before uploading (name, artwork, bio, links).
  const artist = viewer ? await (await getRepo()).getMyArtist(viewer) : null;
  if (viewer && !artist) redirect("/onboarding?next=/upload");
  const vinyl = viewer ? await (await getRepo()).myVinyl(viewer).catch(() => null) : null;
  return (
    <main className="container narrow">
      <h1 className="page-title">Upload a track</h1>
      <p className="muted">Free for independent artists. You keep ownership and grant Nuvu Radio a free, non-exclusive, revocable licence to stream it. Every upload is reviewed before it plays.</p>
      {viewer ? <UploadForm genres={[...GENRES]} artist={artist ? { name: artist.name, artwork_url: artist.artwork_url, emoji: artist.emoji ?? null, vinyl: vinyl?.artist ?? null } : null} /> : (
        <div className="card stack">
          <p className="empty-title">Sign in to upload</p>
          <p className="muted">It&apos;s free. We&apos;ll email you a sign-in link, no password needed.</p>
          <Link className="btn btn-primary btn-lg" href={signInHref("/upload")}>Sign in to upload</Link>
        </div>
      )}
      <p className="muted small">By uploading you agree to the <Link href="/licence" target="_blank" rel="noopener noreferrer">artist licence</Link> and <Link href="/terms" target="_blank" rel="noopener noreferrer">Terms</Link>. See <Link href="/privacy" target="_blank" rel="noopener noreferrer">Privacy</Link> for what we store.</p>
    </main>
  );
}
