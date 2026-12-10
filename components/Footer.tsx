import Link from "next/link";
import { Wordmark } from "./Wordmark";

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div>
          <Wordmark />
          <p className="muted small">Say it <strong>NOO-voo</strong>. One live station for new, independent artists. Free to listen, free to upload.</p>
        </div>
        <nav aria-label="Legal" className="footer-links">
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/licence">Artist licence</Link>
          <Link href="/takedown">Takedown</Link>
        </nav>
      </div>
      <p className="container muted small">Rotation currently plays generated test audio only. Legal pages are drafts, not legal advice.</p>
    </footer>
  );
}
