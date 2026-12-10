import { getRepo } from "@/lib/data/repo";
import { ogCard, OG_SIZE } from "@/lib/og";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Nuvu Radio artist";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const artist = await (await getRepo()).getArtistBySlug((await params).slug, null);
  if (!artist?.published) return ogCard({ seed: "nuvu", kicker: "Nuvu Radio", title: "Nuvu Radio", subtitle: "One live station. Free to listen." });
  return ogCard({ seed: artist.id, kicker: "Artist", title: artist.name, subtitle: "Listen on Nuvu Radio" });
}
