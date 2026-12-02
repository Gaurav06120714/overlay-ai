"use client";

import { useEffect, useState } from "react";
import { CoinIcon, BadgeIcon } from "@/components/BadgeShop";
import { RewardsHeader } from "@/components/RewardsNav";
import { badgeById } from "@/constants/badges";
import { getCoinsLeaderboard, type CoinLeader } from "@/lib/gameApi";

export default function LeaderboardPage() {
  const [leaders, setLeaders] = useState<CoinLeader[] | null>(null);
  useEffect(() => { getCoinsLeaderboard().then(setLeaders).catch(() => setLeaders([])); }, []);

  return (
    <div style={{ width: "100%", maxWidth: 1040, margin: "0 auto", padding: "6px 2px 40px" }}>
      <RewardsHeader title="Coins leaderboard" subtitle="Top members by coin balance." />

      <div style={{ maxWidth: 620, background: "var(--card,#fff)", border: "1px solid var(--border)", borderRadius: 14, padding: "6px 14px" }}>
        {leaders === null ? (
          <div style={{ color: "var(--faint)", fontSize: 13.5, padding: 16 }}>Loading…</div>
        ) : leaders.length === 0 ? (
          <div style={{ color: "var(--muted)", fontSize: 13.5, padding: 16 }}>No coins earned yet.</div>
        ) : (
          leaders.map((u, i) => {
            const b = badgeById(u.selectedBadge);
            return (
              <div key={u.handle} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 4px", borderBottom: i < leaders.length - 1 ? "1px solid var(--border)" : "none", fontSize: 14.5 }}>
                <span style={{ width: 26, textAlign: "right", fontWeight: 800, color: i < 3 ? "#d4a017" : "var(--faint)", fontFamily: "var(--mono)" }}>{i + 1}</span>
                <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontWeight: 600 }}>
                  {u.displayName || u.handle} {b && <BadgeIcon id={b.id} size={18} />}
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 800, color: "#8a5a00" }}><CoinIcon size={16} /> {u.coins.toLocaleString()}</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
