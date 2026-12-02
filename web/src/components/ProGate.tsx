"use client";

import React from "react";
import Link from "next/link";
import { usePlan } from "@/lib/usePlan";

/** Small "PRO" pill for labelling gated features. */
export function ProBadge() {
  return (
    <span
      style={{
        fontSize: 10,
        fontWeight: 800,
        letterSpacing: 0.4,
        padding: "1px 6px",
        borderRadius: 999,
        background: "var(--accent, #208AEF)",
        color: "#fff",
        verticalAlign: "middle",
      }}
    >
      PRO
    </span>
  );
}

/**
 * Gate a Pro-only feature. Pro users see `children`; everyone else sees an upsell
 * that links to /pricing. Fails safe to the upsell (never unlocks on error).
 *
 *   <ProGate feature="Data export"><ExportButton /></ProGate>
 */
export function ProGate({
  feature,
  children,
}: {
  feature: string;
  children: React.ReactNode;
}) {
  const { isPro, loading } = usePlan();
  if (loading) return null; // avoid flashing the lock before the plan resolves
  if (isPro) return <>{children}</>;

  return (
    <Link
      href="/pricing"
      className="btn"
      title={`${feature} is a Pro feature`}
      style={{ display: "inline-flex", alignItems: "center", gap: 8, opacity: 0.9 }}
    >
      🔒 {feature} <ProBadge />
    </Link>
  );
}
