// R3 login and accounts: small pure helpers shared by the sign-in page, /auth/callback and protected pages.
import { supabaseConfigured } from "./config";

/** Only same-site paths are allowed as a post-sign-in destination ("/me", not "//evil.com" or "https://..."). */
export function safeNext(raw: string | null | undefined, fallback = "/"): string {
  const v = (raw ?? "").trim();
  if (!/^\/(?![/\\])/.test(v) || v.length > 512 || [...v].some((c) => c.charCodeAt(0) < 32)) return fallback;
  if (v.startsWith("/auth/") || v.startsWith("/signin")) return fallback; // never bounce back into the auth flow
  return v;
}

/** The sign-in URL for a protected page, remembering where to come back to. */
export function signInHref(next: string, error?: SignInError): string {
  const q = new URLSearchParams({ next: safeNext(next) });
  if (error) q.set("error", error);
  return "/signin?" + q.toString();
}

export type SignInError = "expired" | "used" | "link" | "denied" | "google" | "reset";
export const SIGN_IN_ERRORS: Record<SignInError, string> = {
  expired: "That email link has expired. Links work once and only for an hour. Sign in with your email and password below.",
  used: "That email link has already been used. Sign in with your email and password below.",
  link: "That sign-in link expired or was opened in a different browser. Sign in with your email and password instead.",
  denied: "Sign-in was cancelled. You can try again below.",
  google: "Google sign-in didn't finish. Try again, or use your email and password instead.",
  reset: "That password reset link has expired, was already used, or was opened in a different browser. Ask for a new one below and open it in this browser.",
};

/** Maps Supabase's error_code / error query params (from an expired or reused link) to our message key. */
export function classifyLinkError(params: { error?: string | null; error_code?: string | null; error_description?: string | null }): SignInError | null {
  const code = (params.error_code ?? "").toLowerCase();
  const err = (params.error ?? "").toLowerCase();
  const desc = (params.error_description ?? "").toLowerCase();
  if (!code && !err && !desc) return null;
  if (code === "otp_expired" || /expired/.test(desc)) return "expired";
  if (/already.*used|used.*already|consumed/.test(desc) || code === "flow_state_not_found") return "used";
  if (err === "access_denied" && !/link|otp/.test(desc) && !code) return "denied";
  return "link";
}

type AuthErr = { message?: string; status?: number; code?: string } | null | undefined;

/** Plain-English message for errors from email-sending calls (reset email, sign-in link), plus a retry delay when Supabase rate-limits us. */
export function friendlyAuthError(e: AuthErr, kind: "link" | "reset" = "link"): { message: string; retryAfterS: number | null } {
  const msg = (e?.message ?? "").toLowerCase();
  const code = (e?.code ?? "").toLowerCase();
  const secs = /after (\d+) seconds?/.exec(msg);
  if (secs) return { message: `For security, wait ${secs[1]} seconds before asking for another email.`, retryAfterS: Number(secs[1]) };
  if (e?.status === 429 || code.includes("rate_limit") || /rate limit|too many/.test(msg)) {
    return kind === "reset"
      ? { message: "Our email service only sends a few emails an hour, and it's hit that limit. Wait a few minutes and try again. Your password hasn't changed, so if you remember it you can still sign in.", retryAfterS: 60 }
      : { message: "We've sent a lot of sign-in emails in the last hour, so the email service is pausing us. Wait a few minutes and try again, or sign in with your password.", retryAfterS: 60 };
  }
  if (code === "otp_expired" || /expired|invalid.*(token|otp)|token.*(invalid|expired)/.test(msg)) return { message: "That code didn't work or has expired. Check the newest email, or send a new one.", retryAfterS: null };
  if (/invalid.*email|email.*invalid|unable to validate email/.test(msg)) return { message: "That email address doesn't look right. Check it and try again.", retryAfterS: null };
  if (/signups? not allowed|signup.*disabled/.test(msg)) return { message: "New sign-ups are paused right now. Try again later.", retryAfterS: null };
  if (/fetch|network|failed to fetch|load failed/.test(msg)) return { message: "Can't reach the sign-in service. Check your connection and try again.", retryAfterS: null };
  return { message: "Something went wrong sending that. Try again in a moment.", retryAfterS: null };
}

/** New passwords (sign-up and reset). Sign-in never checks these, so older accounts with shorter passwords still work. */
export const PASSWORD_MIN = 8;
export function passwordChecks(pw: string, email = ""): { id: "length" | "mix" | "email"; label: string; ok: boolean }[] {
  const local = email.trim().toLowerCase().split("@")[0] ?? "";
  return [
    { id: "length", label: `At least ${PASSWORD_MIN} characters`, ok: pw.length >= PASSWORD_MIN },
    { id: "mix", label: "Includes a letter and a number", ok: /[a-z]/i.test(pw) && /\d/.test(pw) },
    { id: "email", label: "Isn't your email address", ok: pw.length === 0 || local.length < 3 || !pw.toLowerCase().includes(local) },
  ];
}
/** First unmet rule as a sentence, or null when the password is good to go. */
export function passwordProblem(pw: string, email = ""): string | null {
  if (!pw) return "Choose a password.";
  if (pw.length > 72) return "Passwords can be up to 72 characters.";
  const miss = passwordChecks(pw, email).find((c) => !c.ok);
  if (!miss) return null;
  return miss.id === "length" ? `Use at least ${PASSWORD_MIN} characters.` : miss.id === "mix" ? "Use at least one letter and one number." : "Don't use your email address in your password.";
}

/** Plain-English message for signInWithPassword / signUp / updateUser errors. */
export function friendlyPasswordError(e: AuthErr, action: "signin" | "signup" | "update"): { message: string; switchTo?: "signin" | "forgot" } {
  const msg = (e?.message ?? "").toLowerCase();
  const code = (e?.code ?? "").toLowerCase();
  if (code === "invalid_credentials" || /invalid login credentials/.test(msg)) return { message: "That email and password don't match. Check for typos, or reset your password.", switchTo: undefined };
  if (code === "email_not_confirmed" || /email not confirmed/.test(msg)) return { message: "Confirm your email first. Open the link we sent when you created your account." };
  if (code === "user_already_exists" || code === "email_exists" || /already (registered|exists)/.test(msg)) return { message: "There's already an account with that email. Sign in instead, or reset your password if you've forgotten it.", switchTo: "signin" };
  if (code === "same_password" || /different from the old/.test(msg)) return { message: "Choose a new password that's different from your current one." };
  if (code === "weak_password" || /password should|weak password|pwned|leaked/.test(msg)) return { message: `That password is too easy to guess. Use at least ${PASSWORD_MIN} characters with a letter and a number, and avoid common passwords.` };
  if (code === "session_not_found" || code === "session_expired" || /auth session missing|session.*(expired|not found)/.test(msg)) return { message: "Your reset link has expired. Ask for a new one and open it in this browser.", switchTo: "forgot" };
  if (code.includes("email_send_rate_limit")) return { message: friendlyAuthError(e, "reset").message };
  if (e?.status === 429 || code.includes("rate_limit") || /rate limit|too many/.test(msg)) return { message: "Too many attempts in a short time. Wait a minute and try again." };
  if (code === "signup_disabled" || /signups? not allowed|signup.*disabled/.test(msg)) return { message: "New sign-ups are paused right now. Try again later." };
  if (/invalid.*email|email.*invalid|unable to validate email/.test(msg)) return { message: "That email address doesn't look right. Check it and try again." };
  if (/fetch|network|load failed/.test(msg)) return { message: "Can't reach the sign-in service. Check your connection and try again." };
  return { message: action === "signin" ? "Couldn't sign you in just now. Try again in a moment." : action === "signup" ? "Couldn't create your account just now. Try again in a moment." : "Couldn't update your password just now. Try again in a moment." };
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Demo role switcher accounts. ALWAYS empty when Supabase is configured, so the switcher can never show in production. */
export async function demoSwitcherUsers(): Promise<{ id: string; label: string; role: string }[]> {
  if (supabaseConfigured()) return [];
  const { DEMO_USERS } = await import("./data/seed");
  return DEMO_USERS.map((u) => ({ id: u.id, label: u.label, role: u.role }));
}

export const RESEND_COOLDOWN_S = 60;
