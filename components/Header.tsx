import Link from "next/link";
import { appMode } from "@/lib/config";
import { getViewer } from "@/lib/session";
import { Wordmark } from "./Wordmark";

export async function Header() {
  const viewer = await getViewer();
  return (
    <header className="site-header">
      <div className="container header-row">
        <Link href="/" className="brand-link"><Wordmark /></Link>
        <nav aria-label="Main" className="main-nav">
          <Link href="/search">Search</Link>
          <Link href="/upload">Upload</Link>
          {viewer?.role === "admin" ? <Link href="/admin">Admin</Link> : null}
          {viewer ? (
            <Link href="/me" className="nav-chip nav-account" aria-label={`My account (${viewer.displayName})`}>
              <span className="avatar" aria-hidden="true">{viewer.displayName.trim().charAt(0).toUpperCase() || "?"}</span>
              <span className="nav-account-name">{viewer.displayName}</span>
            </Link>
          ) : <Link href="/signin" className="nav-chip">Sign in</Link>}
        </nav>
      </div>
      {appMode() === "demo" ? (
        <p className="demo-strip">Demo mode · in-memory data · every track is generated <strong>test audio</strong></p>
      ) : null}
    </header>
  );
}
