import { redirect } from "next/navigation";
import { ProfileForm } from "@/components/ProfileForm";
import { safeNext, signInHref } from "@/lib/auth";
import { getRepo } from "@/lib/data/repo";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Set up your artist profile · Nuvu Radio", robots: { index: false } };

/** R3: first-time artist onboarding. Signed-in users without an artist profile land here before their first upload. */
export default async function Onboarding({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next, "/upload");
  const viewer = await getViewer();
  if (!viewer) redirect(signInHref("/onboarding?next=" + encodeURIComponent(next)));
  if (await (await getRepo()).getMyArtist(viewer)) redirect(next);
  return (
    <main className="container narrow">
      <p className="eyebrow muted">Step 1 of 2 · then upload</p>
      <h1 className="page-title">Set up your artist profile</h1>
      <p className="muted">This is what listeners see on air and on your artist page. You can change it any time.</p>
      <ProfileForm mode="create" next={next} artist={{ id: viewer.id, name: viewer.displayName, slug: "", bio: null, artwork_url: null, socials: {} }} />
    </main>
  );
}
