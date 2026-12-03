"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CoinIcon } from "@/components/BadgeShop";

// Shared header for the reward pages: keeps the title, subtitle, and sub-nav in the SAME
// position across Badges / Gift / Leaderboard (fixed width + fixed subtitle height) so the
// tabs don't jump when switching pages.
export function RewardsHeader({ title, subtitle, coins }: { title: string; subtitle: string; coins?: number | null }) {
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>{title}</h2>
        {coins != null && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 800, fontSize: 18, color: "#8a5a00" }}><CoinIcon size={22} /> {coins.toLocaleString()} coins</span>
        )}
      </div>
      <p style={{ color: "var(--muted,#8a8378)", fontSize: 14, margin: "6px 0 0", minHeight: 40, maxWidth: 620 }}>{subtitle}</p>
      <RewardsNav />
    </>
  );
}

// Shared sub-nav across the reward pages: Badges / Gift coins / Leaderboard.
export function RewardsNav() {
  const path = usePathname();
  const link = (href: string, label: string) => (
    <Link
      key={href}
      href={href}
      style={{
        padding: "8px 14px", borderRadius: 999, fontSize: 13.5, fontWeight: 700, textDecoration: "none",
        background: path === href ? "var(--brand-soft,#ffe9e6)" : "transparent",
        color: path === href ? "var(--brand-d,#c23a22)" : "var(--muted,#8a8378)",
      }}
    >
      {label}
    </Link>
  );
  return (
    <div style={{ display: "flex", gap: 6, margin: "14px 0 18px", flexWrap: "wrap" }}>
      {link("/rewards", "Badges")}
      {link("/gift", "Gift coins")}
      {link("/leaderboard", "Leaderboard")}
    </div>
  );
}
