"use client";

import { useEffect, useState } from "react";
import { track } from "@/lib/analytics";

/** Fires a `view_pricing` funnel event once when the pricing page mounts. Renders nothing. */
export function PricingTracker() {
  useEffect(() => {
    track("view_pricing");
  }, []);
  return null;
}

/**
 * Clickable CTA for the not-yet-purchasable tiers. Tracks `upgrade_click` (upgrade
 * intent) and acknowledges "coming soon" — so we can measure demand before payments
 * are wired. Swap for a real checkout link once Razorpay/Stripe is integrated.
 */
export function UpgradeButton({ label }: { label: string }) {
  const [clicked, setClicked] = useState(false);
  return (
    <button
      className="btn"
      style={{ width: "100%", opacity: clicked ? 0.85 : 1 }}
      onClick={() => {
        track("upgrade_click");
        setClicked(true);
      }}
      title="Payments are coming soon"
    >
      {clicked ? "Thanks — we'll notify you 🎉" : label}
    </button>
  );
}
