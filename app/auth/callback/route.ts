import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { supabaseConfigured } from "@/lib/config";

export const dynamic = "force-dynamic";

const EMAIL_OTP_TYPES = new Set<EmailOtpType>(["email", "magiclink", "signup", "invite", "recovery", "email_change"]);

/** Supabase magic-link / OAuth landing: exchange PKCE code or verify cross-browser token_hash for a session cookie. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const rawType = url.searchParams.get("type") as EmailOtpType | null;
  const next = /^\/(?![/\\])/.test(url.searchParams.get("next") ?? "") ? url.searchParams.get("next")! : "/upload";
  if (supabaseConfigured()) {
    const { supabaseServer } = await import("@/lib/supabase/server");
    const sb = await supabaseServer();
    if (tokenHash && rawType && EMAIL_OTP_TYPES.has(rawType)) {
      const { error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type: rawType });
      if (error) return NextResponse.redirect(new URL("/signin?error=link", url));
      return NextResponse.redirect(new URL(next, url));
    }
    if (code) {
      const { error } = await sb.auth.exchangeCodeForSession(code);
      if (error) return NextResponse.redirect(new URL("/signin?error=link", url));
      return NextResponse.redirect(new URL(next, url));
    }
  }
  return NextResponse.redirect(new URL(next, url));
}
