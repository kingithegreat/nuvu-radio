"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type Errors = Record<string, string>;
type Draft = { title: string; genre: string; owner: boolean; ai: "" | "yes" | "no"; suno: "" | "paid" | "free" | "not-suno"; licence: boolean };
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

export function UploadForm({ genres }: { genres: string[] }) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [genre, setGenre] = useState("");
  const [owner, setOwner] = useState(false);
  const [ai, setAi] = useState<"" | "yes" | "no">("");
  const [suno, setSuno] = useState<"" | "paid" | "free" | "not-suno">("");
  const [licence, setLicence] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<{ id: string; title: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const hydrated = useRef(false);
  const lastAutoTitle = useRef("");

  useEffect(() => {
    const d = loadDraft();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore form draft from sessionStorage on client mount
    if (d.title) setTitle(d.title);
    if (d.genre) setGenre(d.genre);
    if (typeof d.owner === "boolean") setOwner(d.owner);
    if (d.ai === "yes" || d.ai === "no") setAi(d.ai);
    if (d.suno === "paid" || d.suno === "free" || d.suno === "not-suno") setSuno(d.suno);
    if (typeof d.licence === "boolean") setLicence(d.licence);
    hydrated.current = true;
  }, []);

  useEffect(() => {
    if (!hydrated.current) return;
    try {
      const draft: Draft = { title, genre, owner, ai, suno, licence };
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch { /* ignore storage errors */ }
  }, [title, genre, owner, ai, suno, licence]);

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
  const rightsDone = owner && ai !== "" && (ai === "no" || suno !== "") && licence;
  const canSubmit = Boolean(file && effectiveTitle && genre && rightsDone) && state !== "sending";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!file) return;
    setState("sending");
    setProgress(0);
    const duration_s = await measureDuration(file);
    const res = await fetch("/api/uploads", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: effectiveTitle, genre, filename: file.name, size_bytes: file.size, mime: file.type, duration_s,
        rights_owner_ok: owner, ai_made: ai || undefined, suno: suno || undefined, accept_licence: licence }),
    });
    const data = await res.json();
    if (!res.ok) { setErrors(data.errors ?? {}); setFormError(data.error ?? "Upload failed"); setState("idle"); return; }
    const ok = await uploadWithProgress(data.upload.url, data.upload.headers ?? {}, file, setProgress);
    if (!ok) { setFormError("The file didn't upload. Try again."); setState("idle"); return; }
    setProgress(100);
    try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
    setResult({ id: data.track.id, title: data.track.title });
    setState("done");
  }

  if (state === "done" && result) {
    return (
      <div className="card stack" role="status">
        <h2 className="section-title">Uploaded: pending review</h2>
        <p><strong>{result.title}</strong> is in the review queue with status <span className="badge badge-pending">pending</span>. It won&apos;t play on the station or on your page until an admin approves it.</p>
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
        <legend>Rights (all required)</legend>
        <label className="check"><input type="checkbox" checked={owner} onChange={(e) => setOwner(e.target.checked)} /> <span>I own 100% of this recording, the beat and the lyrics (or have written permission for every part).</span></label>
        {errors.rights_owner_ok ? <p className="field-error">{errors.rights_owner_ok}</p> : null}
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
        <label className="check"><input type="checkbox" checked={licence} onChange={(e) => setLicence(e.target.checked)} /> <span>I agree to the <Link href="/licence" target="_blank" rel="noopener noreferrer">artist licence</Link> (free, non-exclusive, revocable) and the <Link href="/terms" target="_blank" rel="noopener noreferrer">Terms</Link>.</span></label>
        {errors.accept_licence ? <p className="field-error">{errors.accept_licence}</p> : null}
      </fieldset>

      {formError ? <p className="field-error" role="alert">{formError}</p> : null}
      {state === "sending" ? (
        <div className="upload-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
          <div className="upload-progress-bar" style={{ width: `${progress}%` }} />
        </div>
      ) : null}
      <button className="btn btn-primary btn-lg" type="submit" disabled={!canSubmit} aria-describedby="submit-help">
        {state === "sending" ? `Uploading… ${progress}%` : "Submit for review"}
      </button>
      {!rightsDone ? <p id="submit-help" className="muted small">Submit unlocks once every rights question is answered.</p> : <p id="submit-help" className="muted small">Your track lands as pending and is reviewed before it plays.</p>}
    </form>
  );
}
