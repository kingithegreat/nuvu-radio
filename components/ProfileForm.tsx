"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ARTIST_EMOJIS, SOCIAL_LABELS, SOCIALS, validateProfile, type SocialKey } from "@/lib/profile";
import { Artwork } from "./Artwork";

type ArtistIn = { id: string; name: string; slug: string; bio: string | null; artwork_url: string | null; emoji?: string | null; socials: Record<string, string> };

/** Artist profile form. mode "create" is first-time onboarding (POST), "edit" updates the existing profile (PATCH). */
export function ProfileForm({ artist, mode = "edit", next = "/me" }: { artist: ArtistIn; mode?: "create" | "edit"; next?: string }) {
  const router = useRouter();
  const [name, setName] = useState(artist.name);
  const [bio, setBio] = useState(artist.bio ?? "");
  const [emoji, setEmoji] = useState(artist.emoji ?? "");
  const [socials, setSocials] = useState<Record<string, string>>({ ...artist.socials });
  const [art, setArt] = useState(artist.artwork_url);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<null | "save" | "art">(null);
  const [showLinks, setShowLinks] = useState(mode === "edit" || Object.values(artist.socials).some(Boolean));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const local = validateProfile({ name, bio, emoji, socials });
    if (!local.ok) {
      setErrors(local.errors);
      if (Object.keys(local.errors).some((k) => k.startsWith("socials."))) setShowLinks(true);
      setMsg({ ok: false, text: "Check the highlighted fields." });
      document.getElementById(Object.keys(local.errors)[0] === "name" ? "name" : Object.keys(local.errors)[0] === "bio" ? "bio" : "s-" + Object.keys(local.errors)[0]!.slice(8))?.focus();
      return;
    }
    setBusy("save");
    const res = await fetch("/api/me/artist", { method: mode === "create" ? "POST" : "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, bio, emoji, socials, ...(mode === "create" ? { artwork_url: art } : {}) }) }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : { error: "Can't reach Nuvu. Check your connection and try again." };
    setBusy(null);
    setErrors(data.errors ?? {});
    if (res?.ok) {
      if (mode === "create") { router.push(next); router.refresh(); return; }
      setMsg({ ok: true, text: "Profile saved." });
      router.refresh();
    } else setMsg({ ok: false, text: data.error ?? "Couldn't save. Try again." });
  }
  async function upload(file: File | undefined) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { setMsg({ ok: false, text: "Images must be 2 MB or smaller." }); return; }
    setBusy("art"); setMsg(null);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/me/artwork", { method: "POST", body: fd }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(null);
    if (res?.ok) { setArt(data.artwork_url); setMsg({ ok: true, text: "Artwork updated." }); if (mode === "edit") router.refresh(); }
    else setMsg({ ok: false, text: data.error ?? "Upload failed. Try again." });
  }
  const err = (k: string) => errors[k] ? <p id={k + "-err"} className="field-error">{errors[k]}</p> : null;

  return (
    <form className="card stack" onSubmit={save} noValidate>
      <div className="profile-art-row">
        <Artwork seed={artist.id} label={name || "?"} size="lg" src={art} />
        <div className="field">
          <span className="label">Profile picture <span className="muted small">(optional)</span></span>
          <label className="btn btn-ghost file-btn">
            {busy === "art" ? "Uploading…" : art ? "Change image" : "Choose an image"}
            <input id="artwork" type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={(e) => upload(e.target.files?.[0])} aria-describedby="artwork-help" />
          </label>
          <p id="artwork-help" className="muted small">Square PNG, JPEG or WebP, up to 2 MB. Shows on your profile and the spinning live record. Without one you get generated art.</p>
        </div>
      </div>
      <div className="field">
        <label htmlFor="name">Artist name</label>
        <input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="nickname" required
          aria-invalid={Boolean(errors.name) || undefined} aria-describedby={errors.name ? "name-err" : "name-help"} />
        <p id="name-help" className="muted small">How listeners see you on air and on your page. 2 to 80 characters.</p>
        {err("name")}
      </div>
      <div className="field">
        <label htmlFor="artist-emoji">Signature emoji <span className="muted small">(optional — shows on your profile &amp; live record)</span></label>
        <div className="emoji-grid" role="group" aria-label="Choose an artist emoji">
          {ARTIST_EMOJIS.map((em) => (
            <button key={em} type="button" className={"emoji-btn" + (emoji === em ? " emoji-btn-on" : "")}
              aria-pressed={emoji === em} onClick={() => setEmoji(emoji === em ? "" : em)}>
              {em}
            </button>
          ))}
        </div>
        <div className="row">
          <input id="artist-emoji" className="input-sm" value={emoji} onChange={(e) => setEmoji(e.target.value)} maxLength={16} placeholder="Or type any emoji"
            aria-invalid={Boolean(errors.emoji) || undefined} aria-describedby={errors.emoji ? "emoji-err" : undefined} />
          {emoji ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEmoji("")}>Clear</button> : null}
        </div>
        {err("emoji")}
      </div>
      <div className="field">
        <label htmlFor="bio">Bio <span className="muted small">(optional)</span></label>
        <textarea id="bio" rows={4} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={600}
          aria-invalid={Boolean(errors.bio) || undefined} aria-describedby={errors.bio ? "bio-err" : "bio-count"} />
        <p id="bio-count" className="muted small" aria-live="polite">{bio.length}/600</p>
        {err("bio")}
      </div>
      {showLinks ? (
        <fieldset className="socials">
          <legend>Links <span className="muted small">(optional, full https:// links)</span></legend>
          {SOCIALS.map((k: SocialKey) => (
            <div className="field" key={k}>
              <label htmlFor={`s-${k}`}>{SOCIAL_LABELS[k]}</label>
              <input id={`s-${k}`} type="url" inputMode="url" placeholder="https://" value={socials[k] ?? ""} onChange={(e) => setSocials({ ...socials, [k]: e.target.value })}
                aria-invalid={Boolean(errors["socials." + k]) || undefined} aria-describedby={errors["socials." + k] ? "socials." + k + "-err" : undefined} />
              {err("socials." + k)}
            </div>
          ))}
        </fieldset>
      ) : <button type="button" className="btn btn-ghost" onClick={() => setShowLinks(true)}>Add links (Instagram, Spotify, SoundCloud…)</button>}
      {msg ? <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "alert alert-ok" : "alert alert-error"}>{msg.text}</p> : null}
      <button className="btn btn-primary btn-lg" type="submit" disabled={busy !== null}>
        {busy === "save" ? "Saving…" : mode === "create" ? "Create my artist profile" : "Save profile"}
      </button>
    </form>
  );
}
