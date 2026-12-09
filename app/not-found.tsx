import Link from "next/link";

export default function NotFound() {
  return (
    <main className="container prose">
      <h1>Not on air</h1>
      <p className="lead">That page doesn&apos;t exist, or it isn&apos;t public yet.</p>
      <Link className="btn btn-primary" href="/">Back to the live station</Link>
    </main>
  );
}
