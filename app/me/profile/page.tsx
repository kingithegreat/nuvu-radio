import Link from "next/link";
import { redirect } from "next/navigation";
import { ProfileForm } from "@/components/ProfileForm";
import { getRepo } from "@/lib/data/repo";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit profile · Nuvu Radio" };

export default async function Profile() {
  const viewer = await getViewer();
  if (!viewer) redirect("/signin?next=/me/profile");
  const artist = await (await getRepo()).getMyArtist(viewer);
  return (
    <main className="container narrow">
      <h1 className="page-title">Artist profile</h1>
      {artist ? (
        <>
          <p className="muted">This is what listeners see on <Link href={`/artist/${artist.slug}`}>your artist page</Link>.</p>
          <ProfileForm artist={{ id: artist.id, name: artist.name, slug: artist.slug, bio: artist.bio, artwork_url: artist.artwork_url, socials: artist.socials ?? {} }} />
        </>
      ) : <p className="muted">Your artist profile is created with your first upload. <Link href="/upload">Upload a track</Link>.</p>}
    </main>
  );
}
