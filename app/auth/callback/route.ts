import { NextResponse } from "next/server";
import { supabaseConfigured } from "@/lib/config";

export const dynamic = "force-dynamic";

/** Supabase magic-link landing: exchange the one-time code for a session cookie. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const next = /^\/(?![/\\])/.test(url.searchParams.get("next") ?? "") ? url.searchParams.get("next")! : "/upload";
  if (supabaseConfigured() && code) {
    const { supabaseServer } = await import("@/lib/supabase/server");
    const { error } = await (await supabaseServer()).auth.exchangeCodeForSession(code);
    if (error) return NextResponse.redirect(new URL("/signin?error=link", url));
  }
  return NextResponse.redirect(new URL(next, url));
}
