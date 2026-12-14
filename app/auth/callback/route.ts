import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { classifyLinkError, safeNext, signInHref } from "@/lib/auth";
import { supabaseConfigured } from "@/lib/config";

export const dynamic = "force-dynamic";

const EMAIL_OTP_TYPES = new Set<EmailOtpType>(["email", "magiclink", "signup", "invite", "recovery", "email_change"]);

/**
 * Supabase magic-link / OAuth landing: exchange PKCE code or verify cross-browser token_hash for a session cookie.
 * Every failure lands back on /signin with a plain-English reason and the original destination kept.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const p = url.searchParams;
  const rawType = p.get("type") as EmailOtpType | null;
  // Password reset emails always land on /reset-password, even if the email template drops ?next.
  const isReset = rawType === "recovery" || (p.get("next") ?? "").startsWith("/reset-password");
  const next = isReset ? "/reset-password" : safeNext(p.get("next"), "/upload");
  const back = (error: Parameters<typeof signInHref>[1]) =>
    NextResponse.redirect(new URL(isReset ? "/signin?mode=forgot&error=reset" : signInHref(next, error), url));
  // Supabase sends expired / reused links here with error params instead of a code.
  const linkError = classifyLinkError({ error: p.get("error"), error_code: p.get("error_code"), error_description: p.get("error_description") });
  if (linkError) return back(linkError);
  if (!supabaseConfigured()) return NextResponse.redirect(new URL(next, url));
  const code = p.get("code");
  const tokenHash = p.get("token_hash");
  try {
    const { supabaseServer } = await import("@/lib/supabase/server");
    const sb = await supabaseServer();
    if (tokenHash && rawType && EMAIL_OTP_TYPES.has(rawType)) {
      const { error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type: rawType });
      if (error) return back(classifyLinkError({ error: "verify", error_code: error.code ?? null, error_description: error.message }) ?? "link");
      return NextResponse.redirect(new URL(next, url));
    }
    if (code) {
      const { error } = await sb.auth.exchangeCodeForSession(code);
      if (error) return back(classifyLinkError({ error: "exchange", error_code: error.code ?? null, error_description: error.message }) ?? "link");
      return NextResponse.redirect(new URL(next, url));
    }
  } catch {
    return back("link");
  }
  // Nothing usable in the link (e.g. opened from a mail preview that stripped the query).
  return back("link");
}
