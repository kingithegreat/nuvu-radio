"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ARTIST_EMOJIS, SOCIAL_LABELS, SOCIALS, type SocialKey } from "@/lib/profile";
import { Artwork } from "./Artwork";

export function ProfileForm({ artist }: { artist: { id: string; name: string; slug: string; bio: string | null; artwork_url: string | null; emoji?: string | null; socials: Record<string, string> } }) {
  const router = useRouter();
  const [name, setName] = useState(artist.name);
  const [bio, setBio] = useState(artist.bio ?? "");
  const [emoji, setEmoji] = useState(artist.emoji ?? "");
  const [socials, setSocials] = useState<Record<string, string>>({ ...artist.socials });
  const [art, setArt] = useState(artist.artwork_url);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await fetch("/api/me/artist", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, bio, emoji, socials }) });
    const data = await res.json();
    setBusy(false);
    setErrors(data.errors ?? {});
    setMsg(res.ok ? "Profile saved." : data.error ?? "Couldn't save");
    if (res.ok) router.refresh();
  }
  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true); setMsg(null);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/me/artwork", { method: "POST", body: fd });
    const data = await res.json();
    setBusy(false);
    if (res.ok) { setArt(data.artwork_url); setMsg("Profile picture updated."); router.refresh(); } else setMsg(data.error ?? "Upload failed");
  }

  return (
    <form className="card stack" onSubmit={save} noValidate>
      <div className="profile-art-row">
        <Artwork seed={artist.id} label={name} size="lg" src={art} />
        <div className="field">
          <label htmlFor="artwork">Profile picture</label>
          <input id="artwork" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => upload(e.target.files?.[0])} aria-describedby="artwork-help" />
          <p id="artwork-help" className="muted small">Square PNG, JPEG or WebP, up to 2 MB. Shows on your profile and the spinning live record.</p>
        </div>
      </div>
      <div className="field">
        <label htmlFor="name">Artist name</label>
        <input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        {errors.name ? <p className="field-error">{errors.name}</p> : null}
      </div>
      <div className="field">
        <label htmlFor="artist-emoji">Signature emoji <span className="muted small">(optional — shows on your profile &amp; live record)</span></label>
        <div className="emoji-grid" role="group" aria-label="Choose an artist emoji">
          {ARTIST_EMOJIS.map((em) => (
            <button key={em} type="button" className={`emoji-btn${emoji === em ? " emoji-btn-on" : ""}`}
              aria-pressed={emoji === em} onClick={() => setEmoji(emoji === em ? "" : em)}>
              {em}
            </button>
          ))}
        </div>
        <div className="row">
          <input id="artist-emoji" className="input-sm" value={emoji} onChange={(e) => setEmoji(e.target.value)} maxLength={16} placeholder="Or type any emoji" />
          {emoji ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEmoji("")}>Clear</button> : null}
        </div>
        {errors.emoji ? <p className="field-error">{errors.emoji}</p> : null}
      </div>
      <div className="field">
        <label htmlFor="bio">Bio</label>
        <textarea id="bio" rows={4} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={600} />
        <p className="muted small">{bio.length}/600</p>
        {errors.bio ? <p className="field-error">{errors.bio}</p> : null}
      </div>
      <fieldset className="socials">
        <legend>Links</legend>
        {SOCIALS.map((k: SocialKey) => (
          <div className="field" key={k}>
            <label htmlFor={`s-${k}`}>{SOCIAL_LABELS[k]}</label>
            <input id={`s-${k}`} type="url" inputMode="url" placeholder="https://" value={socials[k] ?? ""} onChange={(e) => setSocials({ ...socials, [k]: e.target.value })} />
            {errors["socials." + k] ? <p className="field-error">{errors["socials." + k]}</p> : null}
          </div>
        ))}
      </fieldset>
      {msg ? <p role="status" className="muted">{msg}</p> : null}
      <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save profile"}</button>
    </form>
  );
}
