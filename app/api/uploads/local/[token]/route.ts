import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { MAX_UPLOAD_BYTES, supabaseConfigured } from "@/lib/config";
import { json } from "@/lib/http";
import { localObjectFile, verifyUploadToken } from "@/lib/storage/local";

export const dynamic = "force-dynamic";

function looksLikeMp3(b: Uint8Array) {
  return (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) || (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0);
}

/** Demo-mode stand-in for a signed storage upload URL (HMAC token, 15 min, one object path). */
export async function PUT(req: Request, ctx: { params: Promise<{ token: string }> }) {
  if (supabaseConfigured() && process.env.STORAGE_DRIVER !== "local") return json({ error: "Not found" }, 404);
  const objectPath = verifyUploadToken((await ctx.params).token);
  if (!objectPath) return json({ error: "Upload link expired or invalid" }, 403);
  const buf = new Uint8Array(await req.arrayBuffer());
  if (!buf.length || buf.length > MAX_UPLOAD_BYTES) return json({ error: "MP3 must be under 50 MB" }, 413);
  if (!looksLikeMp3(buf)) return json({ error: "That file is not an MP3" }, 415);
  const file = localObjectFile(objectPath);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, buf);
  return json({ ok: true, bytes: buf.length });
}
