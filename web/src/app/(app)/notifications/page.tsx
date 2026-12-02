"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/utils/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

type Notif = { id: string; type: string; title: string; body?: string | null; readAt?: string | null; createdAt: string };

function ago(iso: string): string {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export default function NotificationsPage() {
  const router = useRouter();
  const [items, setItems] = useState<Notif[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await apiFetch(`${API_URL}/notifications`, { credentials: "include" });
      if (!r.ok) return;
      const d = await r.json();
      setItems(d.items || []);
      setUnread(d.unread || 0);
    } catch {
      // silent — page shows whatever we have
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 15000); // poll — same cadence as the topbar bell
    return () => clearInterval(id);
  }, [load]);

  const markAllRead = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await apiFetch(`${API_URL}/notifications/read-all`, { method: "POST", credentials: "include" });
      setUnread(0);
      setItems((prev) => prev.map((n) => ({ ...n, readAt: n.readAt || new Date().toISOString() })));
      window.dispatchEvent(new Event("cv:refresh-notifications"));
    } catch {
      // ignore
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: 640, width: "100%", margin: "0 auto", display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="filters">
        <div className="seg" role="tablist">
          <button type="button" className="on">
            Notifications {unread > 0 && <span className="tag">{unread}</span>}
          </button>
        </div>
        {items.length > 0 && (
          <div style={{ marginLeft: "auto" }}>
            <button className="btn" type="button" onClick={markAllRead} disabled={busy}>
              {busy ? "Marking…" : "Mark all read"}
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <section className="panel">
          <div style={{ padding: "28px 14px", textAlign: "center", color: "var(--muted)", fontSize: 14 }}>Loading notifications…</div>
        </section>
      ) : items.length === 0 ? (
        <section className="panel">
          <div style={{ padding: "48px 14px", textAlign: "center", color: "var(--muted)", fontSize: 14 }}>
            <div style={{ fontSize: 32, marginBottom: 8 }}>🔔</div>
            All caught up — you have no notifications yet.
          </div>
        </section>
      ) : (
        <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
          <h2 className="h">Recent</h2>
          {items.map((n) => (
            <div
              key={n.id}
              style={{
                display: "flex",
                gap: 12,
                padding: "14px 16px",
                borderBottom: "1px solid var(--border)",
                background: n.readAt ? "none" : "var(--paper)",
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  flexShrink: 0,
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  marginTop: 6,
                  background: n.readAt ? "transparent" : "var(--brand)",
                }}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>{n.title}</div>
                {n.body && <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 2 }}>{n.body}</div>}
                <div style={{ fontSize: 11.5, color: "var(--faint)", marginTop: 4 }}>{ago(n.createdAt)}</div>
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
