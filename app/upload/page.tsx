import Link from "next/link";
import { UploadForm } from "@/components/UploadForm";
import { GENRES } from "@/lib/config";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Upload · Nuvu Radio" };

export default async function UploadPage() {
  const viewer = await getViewer();
  return (
    <main className="container narrow">
      <h1 className="page-title">Upload a track</h1>
      <p className="muted">Free for independent artists. You keep ownership and grant Nuvu Radio a free, non-exclusive, revocable licence to stream it. Every upload is reviewed before it plays.</p>
      {viewer ? <UploadForm genres={[...GENRES]} /> : (
        <div className="card stack">
          <p>Sign in to upload. It&apos;s free.</p>
          <Link className="btn btn-primary" href="/signin?next=/upload">Sign in</Link>
        </div>
      )}
      <p className="muted small">By uploading you agree to the <Link href="/licence" target="_blank" rel="noopener noreferrer">artist licence</Link> and <Link href="/terms" target="_blank" rel="noopener noreferrer">Terms</Link>. See <Link href="/privacy" target="_blank" rel="noopener noreferrer">Privacy</Link> for what we store.</p>
    </main>
  );
}
