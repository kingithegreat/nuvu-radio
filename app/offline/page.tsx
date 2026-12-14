import Link from "next/link";

export const metadata = { title: "Offline · Nuvu Radio" };

export default function Offline() {
  return (
    <main className="container narrow">
      <div className="empty card">
        <p className="empty-title">You&apos;re offline</p>
        <p className="muted">Nuvu Radio is a live station, so it needs a connection to play. Reconnect and the station picks up right where everyone else is.</p>
        <Link className="btn btn-primary" href="/">Try again</Link>
      </div>
    </main>
  );
}
