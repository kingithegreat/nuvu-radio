import { GENRES, MAX_UPLOAD_BYTES } from "./config";

export const RIGHTS_PROOF_TYPES = ["original", "licensed-beat", "paid-ai"] as const;
export type RightsProofType = (typeof RIGHTS_PROOF_TYPES)[number];
export const RIGHTS_PROOF_LABELS: Record<RightsProofType, string> = {
  original: "Original recording (I made & recorded everything myself)",
  "licensed-beat": "Licensed beat / collab (I have written licence or split sheet)",
  "paid-ai": "Paid AI commercial plan (Suno/Udio Pro or equivalent)",
};
const PROOF_URL_RE = /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[^\s<>"]*)?$/;

export interface UploadRequest {
  title?: unknown; genre?: unknown; filename?: unknown; size_bytes?: unknown; mime?: unknown; duration_s?: unknown;
  rights_owner_ok?: unknown; ai_made?: unknown; suno?: unknown; accept_licence?: unknown;
  rights_proof_type?: unknown; rights_proof_note?: unknown; rights_proof_url?: unknown; rights_signature?: unknown;
  age_confirmed?: unknown; explicit?: unknown;
}
export interface ValidUpload {
  title: string; genre: string; filename: string; size_bytes: number; mime: "audio/mpeg"; duration_s: number | null;
  rights_owner_ok: true; ai_made: boolean; suno_paid_plan: boolean | null;
  rights_proof_type: RightsProofType; rights_proof_note: string; rights_proof_url: string | null; rights_signature: string;
  /** R3 upload consent, stored on the track row. */
  age_confirmed: true; terms_accepted: true; terms_version: string; explicit: boolean;
}
/** Bump when the Terms or artist licence change materially; stored with each upload. */
export const TERMS_VERSION = "2026-12-14";
export type UploadErrors = Partial<Record<keyof UploadRequest | "form", string>>;

/** A9: every rights answer and proof of ownership is required; nothing is defaulted on the artist's behalf. */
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
  if (r.rights_owner_ok !== true) errors.rights_owner_ok = "Confirm you own or have licensed every part of this track, including samples, beats and vocals.";
  if (r.age_confirmed !== true) errors.age_confirmed = "You must be 18 or older to upload.";
  if (r.explicit !== "yes" && r.explicit !== "no") errors.explicit = "Tell us whether the track has explicit lyrics or adult themes.";
  if (r.ai_made !== "yes" && r.ai_made !== "no") errors.ai_made = "Tell us whether AI was used to make this track.";
  let suno: boolean | null = null;
  if (r.ai_made === "yes") {
    if (r.suno === "paid") suno = true;
    else if (r.suno === "free") suno = false;
    else if (r.suno === "not-suno") suno = null;
    else errors.suno = "If you used Suno or Udio, tell us which plan it was made on.";
  }
  const proofType = typeof r.rights_proof_type === "string" ? r.rights_proof_type : "";
  if (!(RIGHTS_PROOF_TYPES as readonly string[]).includes(proofType)) errors.rights_proof_type = "Select how you hold the rights to this track.";
  const proofNote = typeof r.rights_proof_note === "string" ? r.rights_proof_note.trim() : "";
  if (proofNote.length < 15 || proofNote.length > 500) errors.rights_proof_note = "Provide proof of ownership (15–500 characters: DAW/studio details, beat licence/producer, or release source).";
  const proofUrlRaw = typeof r.rights_proof_url === "string" ? r.rights_proof_url.trim() : "";
  if (proofUrlRaw && (proofUrlRaw.length > 300 || !PROOF_URL_RE.test(proofUrlRaw))) {
    errors.rights_proof_url = "Proof link must be a valid https:// URL.";
  }
  const signature = typeof r.rights_signature === "string" ? r.rights_signature.trim() : "";
  if (signature.length < 2 || signature.length > 80) errors.rights_signature = "Type your full name or artist name to sign this rights declaration.";
  if (r.accept_licence !== true) errors.accept_licence = "Accept the artist licence and Terms to submit.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      title, genre, filename, size_bytes: size, mime: "audio/mpeg", duration_s: duration,
      rights_owner_ok: true, ai_made: r.ai_made === "yes", suno_paid_plan: suno,
      rights_proof_type: proofType as RightsProofType, rights_proof_note: proofNote,
      rights_proof_url: proofUrlRaw || null, rights_signature: signature,
      age_confirmed: true, terms_accepted: true, terms_version: TERMS_VERSION, explicit: r.explicit === "yes",
    },
  };
}

export function slugify(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "artist";
}
