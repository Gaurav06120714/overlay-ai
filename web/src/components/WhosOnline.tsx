"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { getOnlineUsers, type OnlineUser } from "@/lib/gameApi";
import { BadgeIcon } from "@/components/BadgeShop";

// Topbar "who's online" chip + popover. Shows a live green count and, on click,
// the list of members active in the last 2 minutes. Polls every 30s while open.
export function WhosOnline() {
  const [data, setData] = useState<{ online: OnlineUser[]; count: number; everLoggedIn: number } | null>(null);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    getOnlineUsers().then(setData).catch(() => {});
  }, []);

  // Poll the count in the background (60s) so the chip stays fresh; faster (20s) while open.
  useEffect(() => {
    load();
    const t = setInterval(load, open ? 20000 : 60000);
    return () => clearInterval(t);
  }, [load, open]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);

  if (!data) return null;

  return (
    <div ref={boxRef} style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => { setOpen((o) => !o); load(); }}
        title="Who's online"
        style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "7px 12px", borderRadius: 999, border: "1px solid var(--border-2)", background: "var(--paper,#faf8f4)", color: "var(--text,#1a1a1a)", fontWeight: 700, fontSize: 14, cursor: "pointer" }}
      >
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#22c55e", boxShadow: "0 0 0 3px rgba(34,197,94,.25)" }} />
        {data.count}
        <span style={{ fontSize: 11, fontWeight: 600, color: "var(--muted,#8a8378)", borderLeft: "1px solid var(--border-2)", paddingLeft: 7 }}>Online</span>
      </button>

      {open && (
        <div
          style={{ position: "absolute", top: "calc(100% + 8px)", right: 0, zIndex: 3000, width: "min(320px, 92vw)", maxHeight: 420, overflowY: "auto", background: "var(--card,#fff)", border: "1px solid var(--border)", borderRadius: 14, padding: 12, boxShadow: "0 18px 50px rgba(0,0,0,.22)" }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
            <span style={{ fontWeight: 800, fontSize: 14 }}>Online now</span>
            <span style={{ fontSize: 11.5, color: "var(--muted,#8a8378)" }}>{data.everLoggedIn.toLocaleString()} joined Overlay</span>
          </div>

          {data.online.length === 0 ? (
            <p style={{ fontSize: 13, color: "var(--muted,#8a8378)", margin: "10px 4px" }}>No one else is online right now.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column" }}>
              {data.online.map((u) => (
                <Link
                  key={u.handle}
                  href={`/u/${u.handle}`}
                  onClick={() => setOpen(false)}
                  style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 6px", borderRadius: 10, textDecoration: "none", color: "inherit" }}
                >
                  <span style={{ position: "relative", flexShrink: 0 }}>
                    {u.avatarUrl
                       
                      ? <img src={u.avatarUrl} alt="" width={30} height={30} style={{ borderRadius: "50%" }} />
                      : <span style={{ width: 30, height: 30, borderRadius: "50%", background: "var(--brand,#2B45D4)", color: "#fff", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 700 }}>{(u.displayName || u.handle || "?").charAt(0).toUpperCase()}</span>}
                    <span style={{ position: "absolute", right: -1, bottom: -1, width: 10, height: 10, borderRadius: "50%", background: "#22c55e", border: "2px solid var(--card,#fff)" }} />
                  </span>
                  <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontWeight: 600, fontSize: 13.5 }}>
                    {u.displayName || u.handle}
                    {u.selectedBadge && <span style={{ marginLeft: 6 }}><BadgeIcon id={u.selectedBadge} size={15} /></span>}
                  </span>
                  <span style={{ fontSize: 11.5, color: "var(--muted,#8a8378)" }}>@{u.handle}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
