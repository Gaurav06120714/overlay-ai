"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { BADGES } from "@/constants/badges";
import { BadgeIcon } from "@/components/BadgeShop";
import { RewardsHeader } from "@/components/RewardsNav";
import { getWallet, redeemBadge, selectBadge, type Wallet } from "@/lib/gameApi";

export default function RewardsPage() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [justUnlocked, setJustUnlocked] = useState<string | null>(null);
  const prevCoins = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    try { const w = await getWallet(); prevCoins.current = w.coins; setWallet(w); } catch { /* not signed in */ }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  if (!wallet) return <div style={{ padding: 40, color: "var(--faint)" }}>Loading…</div>;
  const owns = (id: string) => wallet.badges.includes(id);

  const doRedeem = async (id: string) => {
    setBusy(id); setError("");
    try {
      const w = await redeemBadge(id);
      prevCoins.current = w.coins; setWallet(w);
      window.dispatchEvent(new Event("cv:coins-updated"));
      setJustUnlocked(id); setTimeout(() => setJustUnlocked(null), 1400);
    } catch (e) { setError(e instanceof Error ? e.message : "Redeem failed"); }
    finally { setBusy(null); }
  };
  const doSelect = async (id: string | null) => {
    setBusy(id ?? "clear"); setError("");
    try { setWallet(await selectBadge(id)); window.dispatchEvent(new Event("cv:badge-updated")); }
    catch (e) { setError(e instanceof Error ? e.message : "Failed"); }
    finally { setBusy(null); }
  };

  return (
    <div style={{ width: "100%", maxWidth: 1040, margin: "0 auto", padding: "6px 2px 40px" }}>
      <style>{`@keyframes cvUnlock{0%{transform:scale(.4) rotate(-12deg);opacity:0}60%{transform:scale(1.15) rotate(6deg);opacity:1}100%{transform:scale(1) rotate(0)}}.cv-badge{transition:transform .15s}.cv-badge:hover{transform:translateY(-2px)}`}</style>

      <RewardsHeader title="Badges" subtitle="Unlock badges with coins — higher ranks cost more — then pin one to your profile." coins={wallet.coins} />

      {error && <div style={{ marginBottom: 12, padding: "9px 13px", borderRadius: 9, background: "#fef2f2", color: "#b91c1c", fontSize: 13.5 }}>{error}</div>}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 20 }}>
        {BADGES.map((b) => {
          const owned = owns(b.id), selected = wallet.selectedBadge === b.id, affordable = wallet.coins >= b.cost, unlocking = justUnlocked === b.id;
          return (
            <div key={b.id} className="cv-badge" style={{ display: "flex", flexDirection: "column", alignItems: "center", border: `2px solid ${selected ? b.color : "var(--border)"}`, borderRadius: 18, padding: "22px 16px 20px", textAlign: "center", background: "var(--card,#fff)", boxShadow: selected ? `0 0 0 3px ${b.color}33` : "0 1px 4px rgba(0,0,0,.05)" }}>
              <div style={{ lineHeight: 0, animation: unlocking ? "cvUnlock 1.2s ease" : undefined, filter: owned ? "none" : "grayscale(.8) opacity(.55)" }}><BadgeIcon id={b.id} size={72} /></div>
              <div style={{ fontSize: 15, fontWeight: 700, margin: "14px 0 16px" }}>{b.name}</div>
              {owned ? (
                selected
                  ? <button onClick={() => doSelect(null)} disabled={busy !== null} style={cardBtn("#fff", b.color, b.color)}>Pinned ✓</button>
                  : <button onClick={() => doSelect(b.id)} disabled={busy !== null} style={cardBtn(b.color, "#fff", b.color)}>{busy === b.id ? "…" : "Pin to profile"}</button>
              ) : (
                <button onClick={() => doRedeem(b.id)} disabled={busy !== null || !affordable} title={affordable ? "" : "Not enough coins"} style={cardBtn(affordable ? "#111" : "#e5e0d8", affordable ? "#fff" : "#a89f92", "transparent")}>
                  {busy === b.id ? "…" : b.cost.toLocaleString()}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function cardBtn(bg: string, color: string, border: string): React.CSSProperties {
  return { width: "100%", maxWidth: 190, padding: "11px 8px", borderRadius: 999, border: `1px solid ${border}`, background: bg, color, fontSize: 14, fontWeight: 700, cursor: "pointer" };
}
