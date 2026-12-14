import Link from "next/link";
import { redirect } from "next/navigation";
import { ProfileForm } from "@/components/ProfileForm";
import { VinylPicker } from "@/components/VinylPicker";
import { cleanVinyl } from "@/lib/vinyl";
import { UsernameForm } from "@/components/UsernameForm";
import { signInHref } from "@/lib/auth";
import { getRepo } from "@/lib/data/repo";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit profile · Nuvu Radio", robots: { index: false } };

export default async function Profile() {
  const viewer = await getViewer();
  if (!viewer) redirect(signInHref("/me/profile"));
  const artist = await (await getRepo()).getMyArtist(viewer);
  return (
    <main className="container narrow stack">
      <p className="crumbs small"><Link href="/me">My account</Link> / Profile</p>
      <h1 className="page-title">Profile</h1>
      <UsernameForm current={viewer.displayName} />
      <h2 className="section-title">Artist page</h2>
      {artist ? (
        <>
          <p className="muted">This is what listeners see on <Link href={"/artist/" + artist.slug}>your artist page</Link>.</p>
          <ProfileForm artist={{ id: artist.id, name: artist.name, slug: artist.slug, bio: artist.bio, artwork_url: artist.artwork_url, emoji: artist.emoji ?? null, socials: artist.socials ?? {} }} />
          <VinylPicker mode="artist" initial={cleanVinyl(artist.vinyl)} artistName={artist.name} artworkUrl={artist.artwork_url} emoji={artist.emoji ?? null} />
        </>
      ) : (
        <div className="card empty-state">
          <p className="muted">You don&apos;t have an artist page yet. Set one up to upload tracks.</p>
          <Link className="btn btn-primary" href="/onboarding?next=/upload">Set up my artist page</Link>
        </div>
      )}
    </main>
  );
}
