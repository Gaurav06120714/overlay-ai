import type { Metadata } from "next";
import Link from "next/link";
import { PricingTracker } from "@/components/PricingTracker";

export const metadata: Metadata = {
  title: "Pricing — Overlay",
  description:
    "Overlay is free: the Mac app, the coding hub, analytics, contests and the browser extension. Colleges and bootcamps can contact us about cohorts.",
};

// Overlay has no paid plans (there's no way to pay), so everything is free and the page says so plainly.
const FREE = [
  "Overlay for Mac: full-screen mock interviews with a spoken AI interviewer",
  "Public shareable profile (overlayai.dev/u/your-handle)",
  "Stats across LeetCode, Codeforces, CodeChef and HackerRank",
  "Analytics, 12-month activity heatmap and data export",
  "Contests, Flash Arenas, Tournaments and Study Rooms",
  "Browser extension and the online compiler",
];

const NAV: [string, string][] = [["Features", "/features"], ["Coding hub", "/coding-hub"], ["Download", "/download"], ["FAQ", "/faq"]];

export default function PricingPage() {
  return (
    <main style={{ maxWidth: 1080, margin: "0 auto", padding: "28px 20px 80px" }}>
      <PricingTracker />
      {/* Same header links as the rest of overlayai.dev */}
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 48 }}>
        <a href="/" style={{ fontWeight: 800, fontSize: 20, color: "var(--ink)", display: "inline-flex", alignItems: "center", gap: 8, textDecoration: "none" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/overlay-icon.png" alt="" width={26} height={26} style={{ borderRadius: 7 }} />
          Overlay
        </a>
        <nav style={{ display: "flex", gap: 18, flexWrap: "wrap", fontSize: 14 }}>
          {NAV.map(([label, href]) => <a key={href} href={href} style={{ color: "var(--muted)", textDecoration: "none" }}>{label}</a>)}
        </nav>
        <Link className="btn btn-primary" href="/login">Sign in</Link>
      </header>

      <div style={{ textAlign: "center", marginBottom: 36 }}>
        <h1 style={{ fontSize: 38, margin: "0 0 10px", color: "var(--ink)" }}>Overlay is free</h1>
        <p style={{ color: "var(--muted)", fontSize: 16, maxWidth: 620, margin: "0 auto" }}>
          Every feature, for everyone. There are no paid plans and nothing to upgrade.
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 20, maxWidth: 820, margin: "0 auto" }}>
        <section className="panel" style={{ padding: 24, border: "2px solid var(--brand, #2B45D4)" }}>
          <h2 style={{ fontSize: 18, margin: "0 0 6px", color: "var(--ink)" }}>Free</h2>
          <div style={{ margin: "4px 0 14px" }}>
            <span style={{ fontSize: 34, fontWeight: 800, color: "var(--ink)" }}>₹0</span>
            <span style={{ color: "var(--muted)", fontSize: 14, marginLeft: 6 }}>forever</span>
          </div>
          <Link className="btn btn-primary" href="/login" style={{ width: "100%", textAlign: "center" }}>Get started</Link>
          <ul style={{ listStyle: "none", padding: 0, margin: "18px 0 0", display: "grid", gap: 8 }}>
            {FREE.map((f) => (
              <li key={f} style={{ display: "flex", gap: 8, fontSize: 13.5, color: "var(--ink)" }}>
                <span style={{ color: "var(--brand, #2B45D4)", fontWeight: 700 }}>✓</span><span>{f}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="panel" style={{ padding: 24 }}>
          <h2 style={{ fontSize: 18, margin: "0 0 6px", color: "var(--ink)" }}>Colleges &amp; bootcamps</h2>
          <p style={{ color: "var(--muted)", fontSize: 14, margin: "6px 0 14px" }}>
            Want Overlay for a whole cohort, with a shared dashboard of everyone&apos;s progress? Tell us what you need.
          </p>
          <a className="btn" href="mailto:hello@overlayai.dev?subject=Overlay%20for%20a%20cohort" style={{ width: "100%", textAlign: "center" }}>Contact us</a>
        </section>
      </div>

      <div style={{ textAlign: "center", marginTop: 32 }}>
        <a className="btn" href="/">← Back to home</a>
      </div>
    </main>
  );
}
