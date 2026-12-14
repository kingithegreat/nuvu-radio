import { getRepo } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { ARTWORK_MAX_BYTES, sniffImage } from "@/lib/profile";
import { getViewer } from "@/lib/session";

export const dynamic = "force-dynamic";

/** NR-17: artwork upload (PNG/JPEG/WebP, 2 MB, content-sniffed). Stored in the public "artwork" bucket under your uid. */
export async function POST(req: Request) {
  try {
    const viewer = await getViewer();
    if (!viewer) return json({ error: "Sign in first" }, 401);
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return json({ error: "Choose an image" }, 400);
    if (file.size > ARTWORK_MAX_BYTES) return json({ error: "Images must be 2 MB or smaller" }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = sniffImage(bytes);
    if (!mime) return json({ error: "Use a PNG, JPEG or WebP image" }, 400);
    const repo = await getRepo();
    const me = await repo.getMyArtist(viewer);
    const url = await repo.uploadArtwork(viewer, bytes, mime);
    // R3 onboarding: no artist profile yet, so return the stored image; it is attached when the profile is created.
    if (!me) return json({ artwork_url: url, artist: null });
    const artist = await repo.updateMyArtist(viewer, { name: me.name, bio: me.bio, socials: me.socials, artwork_url: url });
    return json({ artwork_url: url, artist });
  } catch (e) {
    return handleError(e);
  }
}
