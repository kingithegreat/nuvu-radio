import { GENRES, MAX_UPLOAD_BYTES } from "./config";

export interface UploadRequest {
  title?: unknown; genre?: unknown; filename?: unknown; size_bytes?: unknown; mime?: unknown; duration_s?: unknown;
  rights_owner_ok?: unknown; ai_made?: unknown; suno?: unknown; accept_licence?: unknown;
}
export interface ValidUpload {
  title: string; genre: string; filename: string; size_bytes: number; mime: "audio/mpeg"; duration_s: number | null;
  rights_owner_ok: true; ai_made: boolean; suno_paid_plan: boolean | null;
}
export type UploadErrors = Partial<Record<keyof UploadRequest | "form", string>>;

/** A9: every rights answer is required; nothing is defaulted on the artist's behalf. */
export function validateUpload(r: UploadRequest): { ok: true; value: ValidUpload } | { ok: false; errors: UploadErrors } {
  const errors: UploadErrors = {};
  const title = typeof r.title === "string" ? r.title.trim() : "";
  if (!title || title.length > 120) errors.title = "Add a title (up to 120 characters).";
  const genre = typeof r.genre === "string" ? r.genre : "";
  if (!(GENRES as readonly string[]).includes(genre)) errors.genre = "Pick a genre.";
  const filename = typeof r.filename === "string" ? r.filename : "";
  const mime = typeof r.mime === "string" ? r.mime : "";
  if (!/\.mp3$/i.test(filename) || !(mime === "audio/mpeg" || mime === "audio/mp3" || mime === "")) errors.filename = "Upload an MP3 file.";
  const size = typeof r.size_bytes === "number" ? r.size_bytes : NaN;
  if (!(size > 0 && size <= MAX_UPLOAD_BYTES)) errors.size_bytes = "MP3 must be under 50 MB.";
  const duration = typeof r.duration_s === "number" && r.duration_s > 0 ? Math.round(r.duration_s * 100) / 100 : null;
  if (r.rights_owner_ok !== true) errors.rights_owner_ok = "Confirm you own 100% of this recording and its lyrics.";
  if (r.ai_made !== "yes" && r.ai_made !== "no") errors.ai_made = "Tell us whether AI was used to make this track.";
  let suno: boolean | null = null;
  if (r.ai_made === "yes") {
    if (r.suno === "paid") suno = true;
    else if (r.suno === "free") suno = false;
    else if (r.suno === "not-suno") suno = null;
    else errors.suno = "If you used Suno or Udio, tell us which plan it was made on.";
  }
  if (r.accept_licence !== true) errors.accept_licence = "Accept the artist licence and Terms to submit.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { title, genre, filename, size_bytes: size, mime: "audio/mpeg", duration_s: duration, rights_owner_ok: true, ai_made: r.ai_made === "yes", suno_paid_plan: suno } };
}

export function slugify(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "artist";
}
