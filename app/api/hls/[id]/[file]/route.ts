import { createReadStream, statSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { getRepo } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { getStorage } from "@/lib/storage";
import { localObjectFile } from "@/lib/storage/local";

export const dynamic = "force-dynamic";

const SAFE = /^(index\.m3u8|init\.mp4|seg\d{3,5}\.m4s)$/;

/**
 * NR-14 HLS for uploaded tracks (bundled test audio is static under /test-audio/hls). Public tracks only.
 * Playlist: rewritten so each segment points at a short-lived signed Storage URL (Supabase) or this route (demo).
 * Segments are produced by the auditor's ffmpeg step; nothing is transcoded here.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string; file: string }> }) {
  try {
    const { id, file } = await ctx.params;
    if (!SAFE.test(file)) return json({ error: "Not found" }, 404);
    const track = await (await getRepo()).getPlayableTrack(id, null, false);
    if (!track?.hls_path || track.hls_path.startsWith("test-audio/")) return json({ error: "Not found" }, 404);
    const dir = path.posix.dirname(track.hls_path);
    const storage = await getStorage();
    const ttl = Math.ceil(Number(track.duration_s ?? 600)) + 3600;
    if (file === "index.m3u8") {
      const text = await storage.readText(`${dir}/index.m3u8`);
      if (!text) return json({ error: "Not found" }, 404);
      const lines = text.split(/\r?\n/);
      const segs = [...new Set([...lines.filter((l) => l && !l.startsWith("#") && SAFE.test(l)),
        ...lines.flatMap((l) => /^#EXT-X-MAP:URI="([^"]+)"/.exec(l)?.[1] ?? []).filter((u) => SAFE.test(u))])];
      const urls = await storage.publicUrls(segs.map((s) => `${dir}/${s}`), ttl, (p) => `/api/hls/${id}/${path.posix.basename(p)}`);
      const map = new Map(segs.map((s, i) => [s, urls[i]!]));
      const body = lines.filter((l) => l.startsWith("#") || map.has(l) || !l)
        .map((l) => l.startsWith("#EXT-X-MAP:URI=") ? l.replace(/URI="([^"]+)"/, (_m, u: string) => `URI="${map.get(u) ?? u}"`) : map.get(l) ?? l).join("\n");
      return new Response(body, { headers: { "Content-Type": "application/vnd.apple.mpegurl", "Cache-Control": "private, no-store" } });
    }
    if (storage.driver !== "local") {
      const [url] = await storage.publicUrls([`${dir}/${file}`], ttl, (p) => p);
      return url ? NextResponse.redirect(url, 302) : json({ error: "Not found" }, 404);
    }
    const f = localObjectFile(`${dir}/${file}`);
    let size: number;
    try { size = statSync(f).size; } catch { return json({ error: "Not found" }, 404); }
    return new Response(Readable.toWeb(createReadStream(f)) as ReadableStream, {
      headers: { "Content-Type": "audio/mp4", "Content-Length": String(size), "Cache-Control": "private, max-age=3600" } });
  } catch (e) {
    return handleError(e);
  }
}
