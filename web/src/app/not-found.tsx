import Link from "next/link";

export const metadata = {
  title: "Page not found — Overlay",
  description: "The page you're looking for doesn't exist or has moved.",
};

export default function NotFound() {
  return (
    <div style={{ minHeight: "80vh", display: "grid", placeItems: "center", textAlign: "center", padding: 24 }}>
      <div>
        <div style={{ fontSize: 13, fontWeight: 700, color: "var(--brand)", letterSpacing: 1 }}>404</div>
        <h1 style={{ fontSize: 28, margin: "8px 0" }}>This page doesn&apos;t exist</h1>
        <p style={{ color: "var(--muted)", marginBottom: 20 }}>
          The link may be broken, or the page may have moved.
        </p>
        <Link href="/" className="btn btn-primary">Back to Overlay</Link>
      </div>
    </div>
  );
}
