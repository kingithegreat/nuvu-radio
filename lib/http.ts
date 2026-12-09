import { NextResponse } from "next/server";
import { RepoError } from "./data/repo";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}
export function handleError(e: unknown) {
  if (e instanceof RepoError) return json({ error: e.message }, e.status);
  console.error(e);
  return json({ error: "Something went wrong" }, 500);
}
