import { supabaseServer } from "../supabase/server";
import { bundledTestAudio, type Playback, type StorageAdapter, type UploadTarget } from "./index";

const bucket = () => process.env.SUPABASE_STORAGE_BUCKET || "tracks";

/**
 * Supabase Storage through the visitor's own session: uploads are allowed by the "own folder" policy and
 * signed playback URLs by the "public audio of public tracks" policy. No service-role key on the web server.
 */
export class SupabaseStorage implements StorageAdapter {
  readonly driver = "supabase" as const;
  async createUploadTarget(objectPath: string): Promise<UploadTarget> {
    const { data, error } = await (await supabaseServer()).storage.from(bucket()).createSignedUploadUrl(objectPath);
    if (error || !data) throw new Error("could not create signed upload URL: " + (error?.message ?? "unknown"));
    return { method: "PUT", url: data.signedUrl, headers: { "content-type": "audio/mpeg" } };
  }
  async playback(objectPath: string, ttlSeconds: number): Promise<Playback> {
    const bundled = bundledTestAudio(objectPath);
    if (bundled) return { kind: "redirect", url: bundled };
    const { data, error } = await (await supabaseServer()).storage.from(bucket()).createSignedUrl(objectPath, ttlSeconds);
    if (error || !data) throw new Error("could not sign playback URL");
    return { kind: "redirect", url: data.signedUrl };
  }
  async readText(objectPath: string): Promise<string | null> {
    const { data, error } = await (await supabaseServer()).storage.from(bucket()).download(objectPath);
    return error || !data ? null : await data.text();
  }
  async publicUrls(objectPaths: string[], ttlSeconds: number): Promise<string[]> {
    if (!objectPaths.length) return [];
    const { data, error } = await (await supabaseServer()).storage.from(bucket()).createSignedUrls(objectPaths, ttlSeconds);
    if (error || !data) throw new Error("could not sign HLS segments");
    return data.map((d) => d.signedUrl ?? "");
  }
}
