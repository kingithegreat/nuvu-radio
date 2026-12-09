import { supabaseService } from "../supabase/server";
import { bundledTestAudio, type Playback, type StorageAdapter, type UploadTarget } from "./index";

const bucket = () => process.env.SUPABASE_STORAGE_BUCKET || "tracks";

export class SupabaseStorage implements StorageAdapter {
  readonly driver = "supabase" as const;
  async createUploadTarget(objectPath: string): Promise<UploadTarget> {
    const { data, error } = await supabaseService().storage.from(bucket()).createSignedUploadUrl(objectPath);
    if (error || !data) throw new Error("could not create signed upload URL");
    return { method: "PUT", url: data.signedUrl, headers: { "content-type": "audio/mpeg" } };
  }
  async playback(objectPath: string, ttlSeconds: number): Promise<Playback> {
    const bundled = bundledTestAudio(objectPath);
    if (bundled) return { kind: "redirect", url: bundled };
    const { data, error } = await supabaseService().storage.from(bucket()).createSignedUrl(objectPath, ttlSeconds);
    if (error || !data) throw new Error("could not sign playback URL");
    return { kind: "redirect", url: data.signedUrl };
  }
}
