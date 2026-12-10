import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { dataDir } from "../data/paths";
import { bundledTestAudio, type Playback, type StorageAdapter, type UploadTarget } from "./index";

const secret = process.env.LOCAL_UPLOAD_SECRET || randomBytes(32).toString("hex");
const b64 = (s: string) => Buffer.from(s).toString("base64url");

export function signUploadToken(objectPath: string, ttlMs = 15 * 60_000): string {
  const payload = b64(JSON.stringify({ p: objectPath, e: Date.now() + ttlMs }));
  return payload + "." + createHmac("sha256", secret).update(payload).digest("base64url");
}
export function verifyUploadToken(token: string): string | null {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expect = createHmac("sha256", secret).update(payload).digest("base64url");
  if (expect.length !== sig.length || !timingSafeEqual(Buffer.from(expect), Buffer.from(sig))) return null;
  try {
    const { p, e } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { p: string; e: number };
    if (Date.now() > e || p.includes("..")) return null;
    return p;
  } catch { return null; }
}
export function localObjectFile(objectPath: string): string {
  const root = path.join(dataDir(), "storage");
  const file = path.resolve(root, objectPath);
  if (!file.startsWith(root + path.sep)) throw new Error("bad object path");
  return file;
}

export class LocalStorage implements StorageAdapter {
  readonly driver = "local" as const;
  async createUploadTarget(objectPath: string): Promise<UploadTarget> {
    return { method: "PUT", url: `/api/uploads/local/${signUploadToken(objectPath)}`, headers: { "content-type": "audio/mpeg" } };
  }
  async readText(objectPath: string): Promise<string | null> {
    try { return await readFile(localObjectFile(objectPath), "utf8"); } catch { return null; }
  }
  async publicUrls(objectPaths: string[], _ttl: number, routeFor: (objectPath: string) => string): Promise<string[]> {
    return objectPaths.map(routeFor);
  }
  async playback(objectPath: string): Promise<Playback> {
    const bundled = bundledTestAudio(objectPath);
    return bundled ? { kind: "redirect", url: bundled } : { kind: "file", path: localObjectFile(objectPath) };
  }
}
