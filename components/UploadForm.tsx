"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { RIGHTS_PROOF_LABELS, RIGHTS_PROOF_TYPES, type RightsProofType } from "@/lib/validation";

type Errors = Record<string, string>;
type Draft = {
  title: string; genre: string; owner: boolean; ai: "" | "yes" | "no"; suno: "" | "paid" | "free" | "not-suno";
  licence: boolean; proofType: "" | RightsProofType; proofNote: string; proofUrl: string; signature: string;
};
const DRAFT_KEY = "nuvu-upload-draft";

function titleFromFilename(name: string): string {
  return name.replace(/\.mp3$/i, "").replace(/_/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

function loadDraft(): Partial<Draft> {
  if (typeof window === "undefined") return {};
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    return raw ? (JSON.parse(raw) as Partial<Draft>) : {};
  } catch {
    return {};
  }
}

function measureDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const a = new Audio();
    const url = URL.createObjectURL(file);
    a.preload = "metadata";
    a.onloadedmetadata = () => { resolve(Number.isFinite(a.duration) ? a.duration : null); URL.revokeObjectURL(url); };
    a.onerror = () => { resolve(null); URL.revokeObjectURL(url); };
    a.src = url;
  });
}

function uploadWithProgress(url: string, headers: Record<string, string>, file: File, onProgress: (pct: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
    };
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.send(file);
  });
}

import { VinylPicker } from "./VinylPicker";
import type { VinylPatch } from "@/lib/vinyl";

type ArtistVinyl = { name: string; artwork_url: string | null; emoji: string | null; vinyl: VinylPatch | null };

export function UploadForm({ genres, artist = null }: { genres: string[]; artist?: ArtistVinyl | null }) {
  const [vinyl, setVinyl] = useState<VinylPatch | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [genre, setGenre] = useState("");
  const [owner, setOwner] = useState(false);
  const [ai, setAi] = useState<"" | "yes" | "no">("");
  const [suno, setSuno] = useState<"" | "paid" | "free" | "not-suno">("");
  const [proofType, setProofType] = useState<"" | RightsProofType>("");
  const [proofNote, setProofNote] = useState("");
  const [proofUrl, setProofUrl] = useState("");
  const [signature, setSignature] = useState("");
  const [licence, setLicence] = useState(false);
  const [adult, setAdult] = useState(false);
  const [explicit, setExplicit] = useState<"" | "yes" | "no">("");
  const [limit, setLimit] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [state, setState] = useState<"idle" | "sending" | "uploading" | "done">("idle");
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<{ id: string; title: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const hydrated = useRef(false);
  const lastAutoTitle = useRef("");

  useEffect(() => {
    const d = loadDraft();
    if (d.title) setTitle(d.title);
    if (d.genre) setGenre(d.genre);
    if (typeof d.owner === "boolean") setOwner(d.owner);
    if (d.ai === "yes" || d.ai === "no") setAi(d.ai);
    if (d.suno === "paid" || d.suno === "free" || d.suno === "not-suno") setSuno(d.suno);
    if (d.proofType && (RIGHTS_PROOF_TYPES as readonly string[]).includes(d.proofType)) setProofType(d.proofType);
    if (d.proofNote) setProofNote(d.proofNote);
    if (d.proofUrl) setProofUrl(d.proofUrl);
    if (d.signature) setSignature(d.signature);
    if (typeof d.licence === "boolean") setLicence(d.licence);
    hydrated.current = true;
  }, []);

  useEffect(() => {
    if (!hydrated.current) return;
    try {
      const draft: Draft = { title, genre, owner, ai, suno, licence, proofType, proofNote, proofUrl, signature };
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch { /* ignore storage errors */ }
  }, [title, genre, owner, ai, suno, licence, proofType, proofNote, proofUrl, signature]);

  function onFileChange(nextFile: File | null) {
    setFile(nextFile);
    if (!nextFile) return;
    const auto = titleFromFilename(nextFile.name);
    if (!title.trim() || title === lastAutoTitle.current) {
      setTitle(auto);
      lastAutoTitle.current = auto;
    }
  }

  const effectiveTitle = title.trim() || (file ? titleFromFilename(file.name) : "");
  const proofDone = Boolean(proofType && proofNote.trim().length >= 15 && signature.trim().length >= 2);
  const rightsDone = owner && adult && explicit !== "" && ai !== "" && (ai === "no" || suno !== "") && proofDone && licence;
  const busy = state === "sending" || state === "uploading";
  const canSubmit = Boolean(file && effectiveTitle && genre && rightsDone) && !busy;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null); setLimit(null);
    if (!file) return;
    setState("sending");
    setProgress(0);
    const duration_s = await measureDuration(file);
    const res = await fetch("/api/uploads", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: effectiveTitle, genre, filename: file.name, size_bytes: file.size, mime: file.type, duration_s,
        rights_owner_ok: owner, ai_made: ai || undefined, suno: suno || undefined, accept_licence: licence,
        rights_proof_type: proofType || undefined, rights_proof_note: proofNote,
        rights_proof_url: proofUrl || undefined, rights_signature: signature,
        age_confirmed: adult, explicit: explicit || undefined,
      }),
    }).catch(() => null);
    if (!res) { setFormError("Can't reach Nuvu. Check your connection and try again."); setState("idle"); return; }
    const data = await res.json().catch(() => ({}));
    // 429 = an upload quota or rate limit from the database (hardening-r3): show it as a calm notice, not a red error.
    if (res.status === 429) { setLimit(data.error ?? "You've hit an upload limit. Try again later."); setState("idle"); return; }
    if (res.status === 401) { setFormError("Your sign-in has expired. Sign in again to upload."); setState("idle"); return; }
    if (!res.ok) { setErrors(data.errors ?? {}); setFormError(data.error ?? "Upload failed"); setState("idle"); return; }
    setState("uploading");
    setProgress(0);
    const ok = await uploadWithProgress(data.upload.url, data.upload.headers ?? {}, file, setProgress);
    if (!ok) { setFormError("The file didn't upload. Check your connection and try again."); setState("idle"); return; }
    setProgress(100);
    try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
    // Optional per-track record style. A failure here never fails the upload.
    if (vinyl) await fetch("/api/me/tracks/" + data.track.id + "/vinyl", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ vinyl }) }).catch(() => null);
    setResult({ id: data.track.id, title: data.track.title });
    setState("done");
  }

  if (state === "done" && result) {
    return (
      <div className="card stack" role="status">
        <h2 className="section-title">Uploaded: pending review</h2>
        <p><strong>{result.title}</strong> is in the review queue with status <span className="badge badge-pending">pending</span>. It won&apos;t play on the station or on your page until an admin verifies your proof of rights and approves it.</p>
        <Link href="/me" className="btn btn-primary">See my tracks</Link>
      </div>
    );
  }

  return (
    <form className="card stack upload-form" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor="file">MP3 file</label>
        <input id="file" type="file" accept=".mp3,audio/mpeg" onChange={(e) => onFileChange(e.target.files?.[0] ?? null)} aria-describedby="file-help" />
        <p id="file-help" className="muted small">MP3 only, up to 50 MB. Track title is auto-filled from your filename.</p>
        {errors.filename || errors.size_bytes ? <p className="field-error">{errors.filename ?? errors.size_bytes}</p> : null}
      </div>
      <div className="field">
        <label htmlFor="title">Title <span className="muted small">(optional — auto-filled from file)</span></label>
        <input id="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Auto-filled when you pick an MP3" />
        {errors.title ? <p className="field-error">{errors.title}</p> : null}
      </div>
      <div className="field">
        <label htmlFor="genre">Genre</label>
        <select id="genre" value={genre} onChange={(e) => setGenre(e.target.value)}>
          <option value="">Choose a genre</option>
          {genres.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        {errors.genre ? <p className="field-error">{errors.genre}</p> : null}
      </div>

      <fieldset className="rights">
        <legend>Proof of rights (all required)</legend>
        <label className="check"><input type="checkbox" checked={owner} onChange={(e) => setOwner(e.target.checked)} required /> <span>I own 100% of this recording, including the beat, any samples, the vocals and the lyrics (or have written permission for every part).</span></label>
        {errors.rights_owner_ok ? <p className="field-error">{errors.rights_owner_ok}</p> : null}
        <label className="check"><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} required /> <span>I am 18 or older.</span></label>
        {errors.age_confirmed ? <p className="field-error">{errors.age_confirmed}</p> : null}
        <div className="radio-row" role="radiogroup" aria-labelledby="explicit-q" aria-required="true">
          <span id="explicit-q">Does this track have explicit lyrics or adult themes?</span>
          <label className="check"><input type="radio" name="explicit" checked={explicit === "yes"} onChange={() => setExplicit("yes")} /> <span>Yes, it&apos;s explicit <span className="explicit-badge explicit-badge-sm" aria-hidden="true">E</span></span></label>
          <label className="check"><input type="radio" name="explicit" checked={explicit === "no"} onChange={() => setExplicit("no")} /> <span>No, it&apos;s clean</span></label>
        </div>
        {explicit === "yes" ? <p className="field-note">Explicit tracks are welcome. They only play in 18+ explicit-friendly slots and show an E label.</p> : null}
        {errors.explicit ? <p className="field-error">{errors.explicit}</p> : null}
        <div className="radio-row" role="radiogroup" aria-labelledby="ai-q">
          <span id="ai-q">Was AI used to make this track?</span>
          <label className="check"><input type="radio" name="ai" checked={ai === "yes"} onChange={() => setAi("yes")} /> <span>Yes</span></label>
          <label className="check"><input type="radio" name="ai" checked={ai === "no"} onChange={() => { setAi("no"); setSuno(""); }} /> <span>No</span></label>
        </div>
        {errors.ai_made ? <p className="field-error">{errors.ai_made}</p> : null}
        {ai === "yes" ? (
          <div className="radio-row" role="radiogroup" aria-labelledby="suno-q">
            <span id="suno-q">If you used Suno or Udio, was it made on a paid plan?</span>
            <label className="check"><input type="radio" name="suno" checked={suno === "paid"} onChange={() => setSuno("paid")} /> <span>Yes, paid plan</span></label>
            <label className="check"><input type="radio" name="suno" checked={suno === "free"} onChange={() => setSuno("free")} /> <span>No, free plan</span></label>
            <label className="check"><input type="radio" name="suno" checked={suno === "not-suno"} onChange={() => setSuno("not-suno")} /> <span>Didn&apos;t use Suno/Udio</span></label>
          </div>
        ) : null}
        {suno === "free" ? <p className="field-warn">Free-plan Suno/Udio songs aren&apos;t licensed for broadcast, so they won&apos;t go into rotation.</p> : null}
        {errors.suno ? <p className="field-error">{errors.suno}</p> : null}

        <div className="field">
          <label htmlFor="rights-proof-type">How do you hold the rights to this track?</label>
          <select id="rights-proof-type" value={proofType} onChange={(e) => setProofType(e.target.value as "" | RightsProofType)}>
            <option value="">Choose proof type</option>
            {RIGHTS_PROOF_TYPES.map((k) => <option key={k} value={k}>{RIGHTS_PROOF_LABELS[k]}</option>)}
          </select>
          {errors.rights_proof_type ? <p className="field-error">{errors.rights_proof_type}</p> : null}
        </div>
        <div className="field">
          <label htmlFor="rights-proof-note">Proof of ownership <span className="muted small">(required, min 15 chars)</span></label>
          <textarea id="rights-proof-note" rows={3} maxLength={500} value={proofNote} onChange={(e) => setProofNote(e.target.value)}
            placeholder="e.g. Recorded in FL Studio by me (vocals + beat); or beat leased from @producer on BeatStars (order #1234); or my Suno Pro track." />
          {errors.rights_proof_note ? <p className="field-error">{errors.rights_proof_note}</p> : null}
        </div>
        <div className="field">
          <label htmlFor="rights-proof-url">Proof link <span className="muted small">(optional — SoundCloud, Bandcamp, Spotify, BeatStars licence, or DAW screenshot link)</span></label>
          <input id="rights-proof-url" type="url" inputMode="url" maxLength={300} value={proofUrl} onChange={(e) => setProofUrl(e.target.value)} placeholder="https://" />
          {errors.rights_proof_url ? <p className="field-error">{errors.rights_proof_url}</p> : null}
        </div>
        <div className="field">
          <label htmlFor="rights-signature">Signed by <span className="muted small">(type your full name or legal artist name)</span></label>
          <input id="rights-signature" maxLength={80} value={signature} onChange={(e) => setSignature(e.target.value)} placeholder="Your full name / artist name" />
          {errors.rights_signature ? <p className="field-error">{errors.rights_signature}</p> : null}
        </div>

        <label className="check"><input type="checkbox" checked={licence} onChange={(e) => setLicence(e.target.checked)} /> <span>I certify I hold 100% of the streaming rights and agree to the <Link href="/licence" target="_blank" rel="noopener noreferrer">artist licence</Link> (free, non-exclusive, revocable) and the <Link href="/terms" target="_blank" rel="noopener noreferrer">Terms</Link>.</span></label>
        {errors.accept_licence ? <p className="field-error">{errors.accept_licence}</p> : null}
      </fieldset>

      {artist ? <VinylPicker mode="track" initial={null} artistDefault={artist.vinyl} artistName={artist.name} artworkUrl={artist.artwork_url} emoji={artist.emoji} genre={genre || null} title={title || null} onChange={setVinyl} /> : null}

      {limit ? <div className="alert alert-limit" role="alert"><strong>Upload limit reached</strong><p>{limit}</p></div> : null}
      {formError ? <p className="alert alert-error" role="alert">{formError}</p> : null}
      {state === "uploading" ? (
        <div className="upload-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
          <div className="upload-progress-bar" style={{ width: `${progress}%` }} />
        </div>
      ) : null}
      <button className="btn btn-primary btn-lg" type="submit" disabled={!canSubmit} aria-describedby="submit-help">
        {state === "sending" ? "Checking…" : state === "uploading" ? `Uploading your MP3… ${progress}%` : "Submit for review"}
      </button>
      {!rightsDone ? <p id="submit-help" className="muted small">Submit unlocks once every rights question, proof of ownership, and signature are completed.</p> : <p id="submit-help" className="muted small">Your track lands as pending and is reviewed before it plays.</p>}
    </form>
  );
}
