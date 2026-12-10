import { readFile } from "node:fs/promises";
import { json } from "@/lib/http";
import { localObjectFile } from "@/lib/storage/local";

export const dynamic = "force-dynamic";

/** Demo-mode artwork (Supabase mode serves artwork from the public bucket's CDN URL). */
export async function GET(_req: Request, ctx: { params: Promise<{ uid: string; file: string }> }) {
  const { uid, file } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(uid) || !/^artwork-[a-z0-9]+\.(png|jpg|webp)$/.test(file)) return json({ error: "Not found" }, 404);
  try {
    const bytes = await readFile(localObjectFile(`artwork/${uid}/${file}`));
    const type = file.endsWith(".png") ? "image/png" : file.endsWith(".webp") ? "image/webp" : "image/jpeg";
    return new Response(bytes, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return json({ error: "Not found" }, 404);
  }
}
