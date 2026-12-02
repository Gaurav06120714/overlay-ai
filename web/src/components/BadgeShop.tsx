"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { badgeById } from "@/constants/badges";
import { getWallet } from "@/lib/gameApi";

// Gold coin icon (public/coin.svg).
export function CoinIcon({ size = 16 }: { size?: number }) {
   
  return <img src="/coin.svg" alt="coin" width={size} height={size} style={{ display: "inline-block", verticalAlign: "middle" }} />;
}

// A badge's SVG art (public/badges/*.svg).
export function BadgeIcon({ id, size = 34 }: { id: string; size?: number }) {
  const b = badgeById(id);
  if (!b) return null;
   
  return <img src={b.img} alt={b.name} width={size} height={Math.round(size * 168 / 150)} style={{ display: "inline-block", verticalAlign: "middle" }} />;
}

// The pinned badge, for a profile header. Refreshes when the user changes it.
export function ProfileBadge({ size = 22, style }: { size?: number, style?: React.CSSProperties }) {
  const [badge, setBadge] = useState<string | null>(null);
  const load = useCallback(() => { getWallet().then((w) => setBadge(w.selectedBadge)).catch(() => {}); }, []);
  useEffect(() => {
    load();
    const h = () => load();
    window.addEventListener("cv:badge-updated", h);
    return () => window.removeEventListener("cv:badge-updated", h);
  }, [load]);
  const b = badgeById(badge);
  if (!b) return null;
  return <span title={`${b.name} badge`} style={style}><BadgeIcon id={b.id} size={size} /></span>;
}

// Topbar coin chip → links to the full Rewards page (badges live there; gifting on /gift).
export function BadgeShop() {
  const [coins, setCoins] = useState<number | null>(null);
  const [bump, setBump] = useState(false);
  const prev = useRef<number | null>(null);

  const refresh = useCallback(() => {
    getWallet().then((w) => {
      if (prev.current !== null && w.coins > prev.current) { setBump(true); setTimeout(() => setBump(false), 700); }
      prev.current = w.coins;
      setCoins(w.coins);
    }).catch(() => { /* not signed in */ });
  }, []);

  useEffect(() => {
    refresh();
    const h = () => refresh();
    window.addEventListener("cv:coins-updated", h);
    return () => window.removeEventListener("cv:coins-updated", h);
  }, [refresh]);

  if (coins === null) return null;

  return (
    <>
      <style>{`@keyframes cvCoinBump{0%{transform:scale(1)}40%{transform:scale(1.25)}100%{transform:scale(1)}}`}</style>
      <Link href="/rewards" title="Rewards" style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "7px 13px", borderRadius: 999, border: "1px solid var(--border-2)", background: "linear-gradient(135deg,#fff7e6,#ffe9b8)", color: "#8a5a00", fontWeight: 800, fontSize: 14, textDecoration: "none" }}>
        <span style={{ display: "inline-flex", animation: bump ? "cvCoinBump .7s ease" : undefined }}><CoinIcon size={17} /></span>
        {coins.toLocaleString()}
        <span style={{ fontSize: 11, fontWeight: 600, color: "#b98a2e", borderLeft: "1px solid #e7d19a", paddingLeft: 7 }}>Rewards</span>
      </Link>
    </>
  );
}
