"use client";

import { useEffect, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

export type Plan = "free" | "pro" | "max";

// Cache the plan for the page's lifetime so multiple gated components don't each
// hit /auth/me. Cleared on full reload (which is when plan realistically changes).
let cached: Plan | null = null;

/**
 * Returns the signed-in user's plan and an `isPro` convenience flag.
 * Fails safe to "free" (never accidentally unlock Pro if the check errors).
 */
/** Max includes everything in Pro, so isPro is true for both. */
export function usePlan(): { plan: Plan; isPro: boolean; isMax: boolean; loading: boolean } {
  const [plan, setPlan] = useState<Plan>(cached ?? "free");
  const [loading, setLoading] = useState(cached === null);

  useEffect(() => {
    if (cached !== null) return;
    let alive = true;
    fetch(`${API_URL}/auth/me`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const p: Plan = d?.user?.plan === "max" ? "max" : d?.user?.plan === "pro" ? "pro" : "free";
        cached = p;
        if (alive) setPlan(p);
      })
      .catch(() => {
        if (alive) setPlan("free");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  return { plan, isPro: plan !== "free", isMax: plan === "max", loading };
}
