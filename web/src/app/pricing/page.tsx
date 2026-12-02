import type { Metadata } from "next";
import Link from "next/link";
import { PricingTracker, UpgradeButton } from "@/components/PricingTracker";

export const metadata: Metadata = {
  title: "Pricing — Overlay",
  description:
    "Simple, honest pricing. Start free, go Pro or Max for private repos + advanced analytics + AI, or bring your college/bootcamp cohort on Teams.",
};

type Tier = {
  name: string;
  price: string;
  period?: string;
  blurb: string;
  cta: { label: string; href?: string; soon?: boolean };
  features: string[];
  highlight?: boolean;
};

const TIERS: Tier[] = [
  {
    name: "Free",
    price: "₹0",
    period: "forever",
    blurb: "Everything you need to aggregate your practice and prove it publicly.",
    cta: { label: "Start free", href: "/login" },
    features: [
      "Public shareable profile (u/your-handle)",
      "Stats across LeetCode, Codeforces, CodeChef, HackerRank",
      "Accepted solutions auto-synced to GitHub",
      "Basic analytics + 12-month activity heatmap",
      "Browser extension capture",
    ],
  },
  {
    name: "Pro",
    price: "₹199",
    period: "/ month",
    blurb: "For serious solvers — private sync, deeper analytics, and AI help.",
    cta: { label: "Go Pro — coming soon", soon: true },
    highlight: true,
    features: [
      "Everything in Free",
      "Private repo sync",
      "Advanced analytics — topic mastery, trends, contest analysis",
      "AI hints & solution explanations",
      "Verified profile badge + custom branding",
      "Priority sync + data export",
    ],
  },
  {
    name: "Max",
    price: "₹599",
    period: "/ month",
    blurb: "For power users who want the full Overlay experience and premium support.",
    cta: { label: "Go Max — coming soon", soon: true },
    features: [
      "Everything in Pro",
      "Deeper analytics across platforms and contests",
      "Higher sync priority for faster updates",
      "Premium AI help and richer explanations",
      "Verified profile badge + custom branding",
      "Priority support + exports",
    ],
  },
  {
    name: "Teams / EDU",
    price: "Custom",
    period: "per seat",
    blurb: "Colleges, bootcamps and hiring teams — cohort dashboards, admin, and bulk management.",
    cta: { label: "Contact us", href: "https://github.com/Gaurav06120714/overlay-ai/issues" },
    features: [
      "Everything in Max for every seat",
      "Cohort dashboard + progress tracking",
      "Admin controls + bulk seat management",
      "Recruiter search + verified solved-code",
      "Volume pricing (annual) + priority support",
    ],
  },
];

export default function PricingPage() {
  return (
    <main style={{ maxWidth: 1080, margin: "0 auto", padding: "48px 20px 80px" }}>
      <PricingTracker />
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 40 }}>
        <Link href="/" style={{ fontWeight: 800, fontSize: 20, color: "var(--ink)", display: "inline-flex", alignItems: "center", gap: 8 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/overlay-icon.png" alt="" width={26} height={26} style={{ borderRadius: 7 }} />
          Overlay
        </Link>
        <Link className="btn btn-primary" href="/login">Sign in</Link>
      </div>

      {/* Hero */}
      <div style={{ textAlign: "center", marginBottom: 40 }}>
        <h1 style={{ fontSize: 38, margin: "0 0 10px", color: "var(--ink)" }}>Simple, honest pricing</h1>
        <p style={{ color: "var(--muted)", fontSize: 16, maxWidth: 620, margin: "0 auto" }}>
          Start free and stay free for as long as you like. Upgrade when you want private sync,
          deeper analytics and AI — choose Pro, Max, or bring your whole cohort on Teams.
        </p>
      </div>

      {/* Tiers */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
          gap: 20,
          alignItems: "stretch",
        }}
      >
        {TIERS.map((t) => (
          <section
            key={t.name}
            className="panel"
            style={{
              padding: 24,
              display: "flex",
              flexDirection: "column",
              border: t.highlight ? "2px solid var(--accent, #208AEF)" : undefined,
              position: "relative",
            }}
          >
            {t.highlight && (
              <span
                style={{
                  position: "absolute",
                  top: -11,
                  left: 24,
                  background: "var(--accent, #208AEF)",
                  color: "#fff",
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "3px 10px",
                  borderRadius: 999,
                }}
              >
                MOST POPULAR
              </span>
            )}
            <h2 style={{ fontSize: 18, margin: "0 0 6px", color: "var(--ink)" }}>{t.name}</h2>
            <div style={{ margin: "4px 0 2px" }}>
              <span style={{ fontSize: 34, fontWeight: 800, color: "var(--ink)" }}>{t.price}</span>
              {t.period && <span style={{ color: "var(--muted)", fontSize: 14, marginLeft: 6 }}>{t.period}</span>}
            </div>
            <p style={{ color: "var(--muted)", fontSize: 14, minHeight: 42, margin: "6px 0 14px" }}>{t.blurb}</p>

            {t.cta.soon ? (
              <UpgradeButton label={t.cta.label} />
            ) : (
              <Link
                className={t.highlight ? "btn btn-primary" : "btn"}
                href={t.cta.href || "/login"}
                style={{ width: "100%", textAlign: "center" }}
              >
                {t.cta.label}
              </Link>
            )}

            <ul style={{ listStyle: "none", padding: 0, margin: "18px 0 0", display: "grid", gap: 8 }}>
              {t.features.map((f) => (
                <li key={f} style={{ display: "flex", gap: 8, fontSize: 13.5, color: "var(--ink)" }}>
                  <span style={{ color: "var(--accent, #208AEF)", fontWeight: 700 }}>✓</span>
                  <span>{f}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {/* Notes */}
      <p style={{ color: "var(--muted)", fontSize: 12.5, textAlign: "center", marginTop: 28 }}>
        Prices shown in INR (India). Annual billing ≈ 2 months free. Regional (PPP) pricing applies
        outside India. Payments are being finalised — Pro and Max will be purchasable shortly.
      </p>

      <div style={{ textAlign: "center", marginTop: 24 }}>
        <Link className="btn" href="/">← Back to home</Link>
      </div>
    </main>
  );
}
