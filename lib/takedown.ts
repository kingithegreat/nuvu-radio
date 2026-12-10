import type { TakedownInput } from "./types";
export const RELATIONSHIPS = [["owner", "I own the recording or song"], ["label", "Label"], ["publisher", "Publisher"], ["agent", "Agent / lawyer"], ["other", "Other"]] as const;
export function validateTakedown(o: Record<string, unknown>): { ok: true; value: TakedownInput } | { ok: false; errors: Record<string, string> } {
  const s = (k: string) => (typeof o[k] === "string" ? (o[k] as string).trim() : "");
  const errors: Record<string, string> = {};
  const v = { track_ref: s("track_ref"), claimant_name: s("claimant_name"), claimant_email: s("claimant_email"), relationship: s("relationship"), details: s("details") };
  if (v.track_ref.length < 3 || v.track_ref.length > 300) errors.track_ref = "Paste the track link or its exact title.";
  if (v.claimant_name.length < 2 || v.claimant_name.length > 120) errors.claimant_name = "Your name is required.";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.claimant_email) || v.claimant_email.length > 200) errors.claimant_email = "A valid email is required so we can reply.";
  if (!RELATIONSHIPS.some(([k]) => k === v.relationship)) errors.relationship = "Choose how you're connected to the work.";
  if (v.details.length < 10 || v.details.length > 4000) errors.details = "Tell us briefly why it should come down (10+ characters).";
  if (o.good_faith !== true) errors.good_faith = "Please confirm this statement.";
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: { ...v, relationship: v.relationship as TakedownInput["relationship"], good_faith: true } };
}
