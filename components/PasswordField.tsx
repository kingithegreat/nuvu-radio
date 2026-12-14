"use client";
import { useId, useState } from "react";
import { passwordChecks } from "@/lib/auth";

/** Password input with a show/hide toggle. With showRules it lists the new-password rules and ticks them off as you type. */
export function PasswordField({ id, label, value, onChange, autoComplete, email = "", showRules = false, invalid = false, describedBy, inputRef }: {
  id: string; label: string; value: string; onChange: (v: string) => void; autoComplete: "current-password" | "new-password";
  email?: string; showRules?: boolean; invalid?: boolean; describedBy?: string; inputRef?: React.Ref<HTMLInputElement>;
}) {
  const [shown, setShown] = useState(false);
  const rulesId = useId();
  const checks = passwordChecks(value, email);
  const described = [showRules ? rulesId : null, describedBy].filter(Boolean).join(" ") || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="password-wrap">
        <input id={id} ref={inputRef} type={shown ? "text" : "password"} autoComplete={autoComplete} autoCapitalize="none" spellCheck={false}
          value={value} onChange={(e) => onChange(e.target.value)} maxLength={72} aria-invalid={invalid || undefined} aria-describedby={described} />
        <button type="button" className="password-toggle" onClick={() => setShown((v) => !v)} aria-pressed={shown} aria-controls={id}
          aria-label={shown ? "Hide password" : "Show password"}>
          {shown ? (
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 3l18 18" /><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-3.1 4M6.6 6.6A16.6 16.6 0 0 0 2.5 12S6 19 12 19a9.7 9.7 0 0 0 4.4-1" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></svg>
          ) : (
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z" /><circle cx="12" cy="12" r="3" /></svg>
          )}
          <span className="password-toggle-text" aria-hidden="true">{shown ? "Hide" : "Show"}</span>
        </button>
      </div>
      {showRules ? (
        <ul id={rulesId} className="password-rules" aria-label="Password rules">
          {checks.map((c) => (
            <li key={c.id} className={c.ok && value ? "ok" : ""}><span aria-hidden="true">{c.ok && value ? "✓" : "•"}</span> {c.label}<span className="sr-only">{c.ok && value ? " (done)" : " (not yet)"}</span></li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
