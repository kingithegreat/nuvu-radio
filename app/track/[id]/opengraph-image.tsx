import { getRepo } from "@/lib/data/repo";
import { ogCard, OG_SIZE } from "@/lib/og";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Nuvu Radio track";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const t = await (await getRepo()).getPlayableTrack((await params).id, null, false);
  if (!t) return ogCard({ seed: "nuvu", kicker: "Nuvu Radio", title: "Nuvu Radio", subtitle: "One live station. Free to listen." });
  return ogCard({ seed: t.id, kicker: t.genre ?? "Track", title: t.title, subtitle: t.artist.name, test: t.is_test_audio });
}
