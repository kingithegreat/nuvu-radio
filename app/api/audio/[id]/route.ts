import { createReadStream, statSync } from "node:fs";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { getRepo } from "@/lib/data/repo";
import { handleError, json } from "@/lib/http";
import { getViewer } from "@/lib/session";
import { getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";

/** Audio for approved, public tracks only. Pending/rejected/taken-down/unpublished -> 404 (owner/admin may ?preview=1). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const preview = new URL(req.url).searchParams.get("preview") === "1";
    const viewer = preview ? await getViewer() : null;
    const track = await (await getRepo()).getPlayableTrack(id, viewer, preview);
    if (!track) return json({ error: "Not found" }, 404);
    const playback = await (await getStorage()).playback(track.storage_path, Math.ceil(Number(track.duration_s ?? 600)) + 3600);
    if (playback.kind === "redirect") {
      const res = NextResponse.redirect(new URL(playback.url, req.url), 302);
      res.headers.set("Cache-Control", "private, no-store");
      return res;
    }
    let size: number;
    try { size = statSync(playback.path).size; } catch { return json({ error: "Audio not uploaded yet" }, 404); }
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") ?? "");
    const headers: Record<string, string> = { "Content-Type": "audio/mpeg", "Accept-Ranges": "bytes", "Cache-Control": "private, no-store" };
    if (range) {
      const start = range[1] ? Number(range[1]) : 0;
      const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start > end || start >= size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
      const body = Readable.toWeb(createReadStream(playback.path, { start, end })) as ReadableStream;
      return new Response(body, { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) } });
    }
    return new Response(Readable.toWeb(createReadStream(playback.path)) as ReadableStream, { status: 200, headers: { ...headers, "Content-Length": String(size) } });
  } catch (e) {
    return handleError(e);
  }
}
