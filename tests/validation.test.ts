import { describe, expect, it } from "vitest";
import { validateUpload } from "@/lib/validation";

const good = {
  title: "My Song", genre: "Hip-hop", filename: "song.mp3", size_bytes: 1_000_000, mime: "audio/mpeg", duration_s: 180,
  rights_owner_ok: true, ai_made: "no", accept_licence: true, age_confirmed: true, explicit: "no",
  rights_proof_type: "original", rights_proof_note: "Recorded in my home studio in FL Studio, original vocals and beat.",
  rights_proof_url: "https://soundcloud.com/example/my-song", rights_signature: "Aden Kingi",
};

describe("upload validation (A9)", () => {
  it("accepts a complete submission", () => { expect(validateUpload(good).ok).toBe(true); });
  it("A9: blocks submit without the rights checkbox", () => {
    const r = validateUpload({ ...good, rights_owner_ok: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.rights_owner_ok).toMatch(/samples, beats and vocals/);
  });
  it("A9: blocks submit when AI-made is unanswered", () => {
    const r = validateUpload({ ...good, ai_made: undefined });
    expect(r.ok).toBe(false);
  });
  it("A9: blocks AI-made tracks without the Suno/Udio plan answer", () => {
    expect(validateUpload({ ...good, ai_made: "yes" }).ok).toBe(false);
    const paid = validateUpload({ ...good, ai_made: "yes", suno: "paid" });
    expect(paid.ok && paid.value.suno_paid_plan).toBe(true);
  });
  it("A9: blocks submit without accepting the licence + Terms", () => { expect(validateUpload({ ...good, accept_licence: false }).ok).toBe(false); });
  it("requires proof of rights type, explanation, signature, and valid https proof URL", () => {
    expect(validateUpload({ ...good, rights_proof_type: undefined }).ok).toBe(false);
    expect(validateUpload({ ...good, rights_proof_note: "too short" }).ok).toBe(false);
    expect(validateUpload({ ...good, rights_signature: "" }).ok).toBe(false);
    expect(validateUpload({ ...good, rights_proof_url: "http://insecure.example" }).ok).toBe(false);
    expect(validateUpload({ ...good, rights_proof_url: "" }).ok).toBe(true);
  });
  it("only MP3 under 50 MB", () => {
    expect(validateUpload({ ...good, filename: "x.wav" }).ok).toBe(false);
    expect(validateUpload({ ...good, size_bytes: 60 * 1024 * 1024 }).ok).toBe(false);
  });
  it("R3: requires the 18+ confirmation", () => {
    const r = validateUpload({ ...good, age_confirmed: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.age_confirmed).toMatch(/18 or older/);
    expect(validateUpload({ ...good, age_confirmed: "true" }).ok).toBe(false); // strictly boolean true
  });
  it("R3: requires an explicit answer and stores it with the consent record", () => {
    expect(validateUpload({ ...good, explicit: undefined }).ok).toBe(false);
    const yes = validateUpload({ ...good, explicit: "yes" });
    expect(yes.ok && yes.value.explicit).toBe(true);
    const no = validateUpload(good);
    expect(no.ok && { e: no.value.explicit, a: no.value.age_confirmed, t: no.value.terms_accepted, v: no.value.terms_version }).toEqual({ e: false, a: true, t: true, v: "2026-12-14" });
  });
});
