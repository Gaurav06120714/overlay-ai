"use client";

import React from "react";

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
 * Wraps features that were planned for Pro. Overlay has no paid plans (nothing can be bought), so every feature
 * is open to everyone; the wrapper stays so a paid tier can gate them again later in one place.
 *
 *   <ProGate feature="Data export"><ExportButton /></ProGate>
 */
export function ProGate({ children }: { feature: string; children: React.ReactNode }) {
  return <>{children}</>;
}
