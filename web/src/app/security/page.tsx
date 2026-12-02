import Link from "next/link";

export const metadata = {
  title: "Security & Vulnerability Disclosure — Overlay",
  description:
    "How to report security vulnerabilities in Overlay, our safe-harbor policy, scope, and response timeline.",
};

export default function SecurityPage() {
  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "48px 24px 80px", lineHeight: 1.7 }}>
      <Link href="/" style={{ fontSize: 13, color: "var(--brand-d)" }}>← Overlay</Link>
      <h1 style={{ marginTop: 16 }}>Security &amp; Vulnerability Disclosure</h1>
      <p style={{ color: "var(--muted)" }}><em>Last updated: August 2026</em></p>

      <h2>Safe harbor</h2>
      <p>
        We consider security research and responsible disclosure of vulnerabilities to be a
        benefit to Overlay and its users. If you make a good-faith effort to comply with this
        policy during your research, we will not pursue or support legal action against you for
        that research. Please give us a reasonable time to fix an issue before any public
        disclosure, and avoid actions that degrade service for other users — no denial-of-service,
        no spam, no data exfiltration beyond a minimal proof of concept.
      </p>

      <h2>Scope</h2>
      <p>
        In scope: the Overlay web application (including the dashboard, public profiles at
        <code>/u/…</code>, and the API routes it serves), the Overlay browser extension, and the
        backend APIs the frontend talks to (auth/stats service and git sync service).
        Out of scope: third-party platforms we integrate with (LeetCode, Codeforces, CodeChef,
        HackerRank, GitHub) — report those to the respective platform&apos;s own program.
      </p>

      <h2>How to report</h2>
      <p>
        Email <a href="mailto:gauravganeshteegulla@gmail.com">gauravganeshteegulla@gmail.com</a> with
        a description of the issue, steps to reproduce (or a proof of concept), and the affected
        URL, endpoint, or extension version. Please do not open a public GitHub issue for security
        reports. Reports are acknowledged within <strong>48 hours</strong> and triaged within{" "}
        <strong>7 days</strong>; we will keep you informed as fixes land. We currently do not
        publish a PGP key — if encrypted disclosure is essential to you, say so in your first mail
        and we will arrange one.
      </p>

      <h2>Disclosure policy</h2>
      <p>
        Coordinated disclosure: we confirm the report, develop and ship a fix, then credit you
        (if you wish) in a release note once the issue is resolved. We ask for up to 90 days to
        remediate before public details are shared, and we will never seek legal action over a
        report made under this policy&apos;s safe-harbor terms.
      </p>

      <h2>Machine-readable policy</h2>
      <p>
        This program is also published at <a href="/.well-known/security.txt">/.well-known/security.txt</a>{" "}
        following RFC 9116.
      </p>
    </main>
  );
}
