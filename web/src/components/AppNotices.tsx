"use client";

// Signed-in app notices: the maintenance banner (from /api/config, refreshed every minute) and the one-time
// claim of an invite code remembered from /login?ref=CODE. Both are best effort and silent on failure.
import { useEffect, useState } from "react";
import { apiFetch } from "@/utils/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";
type Maint = { enabled: boolean; mode?: "read_only" | "full"; message?: string; endsAt?: string | null };

export function AppNotices() {
  const [m, setM] = useState<Maint | null>(null);
  const [invite, setInvite] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => fetch(`${API_URL}/config?client=web`, { credentials: "include", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null)).then((c) => { if (alive && c?.maintenance) setM(c.maintenance); }).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  useEffect(() => {
    let code: string | null = null;
    try { code = localStorage.getItem("overlay-ref"); } catch { /* storage off */ }
    if (!code) return;
    try { localStorage.removeItem("overlay-ref"); } catch { /* */ }
    apiFetch(`${API_URL}/referrals/claim`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) })
      .then((r) => { if (r.ok) setInvite("You joined with a friend’s invite — thanks! They’ll get a reward."); })
      .catch(() => {});
  }, []);

  if (!m?.enabled && !invite) return null;
  return (
    <div style={{ display: "grid", gap: 10, marginBottom: 16 }}>
      {m?.enabled && (
        <div role="status" style={{ padding: "12px 16px", borderRadius: 12, background: "#FEF4E6", color: "#93520B", fontWeight: 600, fontSize: 14 }}>
          {m.mode === "full" ? "Overlay is down for maintenance." : "Overlay is in read-only mode for maintenance — changes won’t save right now."}
          {m.message ? ` ${m.message}` : ""}
          {m.endsAt ? ` Back around ${new Date(m.endsAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}.` : ""}
        </div>
      )}
      {invite && (
        <div role="status" style={{ padding: "12px 16px", borderRadius: 12, background: "#E3F3EA", color: "#137A49", fontWeight: 600, fontSize: 14, display: "flex", justifyContent: "space-between", gap: 12 }}>
          {invite}<button onClick={() => setInvite(null)} aria-label="Dismiss" style={{ border: 0, background: "none", color: "inherit", cursor: "pointer", fontSize: 16 }}>✕</button>
        </div>
      )}
    </div>
  );
}
