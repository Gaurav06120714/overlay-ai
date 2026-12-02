import Link from "next/link";

export default function AppNotFound() {
  return (
    <div style={{ minHeight: "60vh", display: "grid", placeItems: "center", textAlign: "center", padding: 24 }}>
      <div>
        <div style={{ fontSize: 13, fontWeight: 700, color: "var(--brand)", letterSpacing: 1 }}>404</div>
        <h1 style={{ fontSize: 24, margin: "8px 0" }}>Nothing here</h1>
        <p style={{ color: "var(--muted)", marginBottom: 20 }}>
          That page doesn&apos;t exist, or the link is out of date.
        </p>
        <Link href="/dashboard" className="btn btn-primary">Back to Dashboard</Link>
      </div>
    </div>
  );
}
