"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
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

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notif[]>([]);
  const [unread, setUnread] = useState(0);
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    apiFetch(`${API_URL}/notifications`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setUnread(d.unread || 0);
        setItems((d.items || []).slice(0, 6));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 15000); // poll every 15s for near-instant delivery
    const onRefresh = () => load();
    window.addEventListener("cv:refresh-notifications", onRefresh);
    return () => { clearInterval(id); window.removeEventListener("cv:refresh-notifications", onRefresh); };
  }, [load]);

  // Close the popover on outside click or Escape.
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false); };
    const onEsc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onEsc);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onEsc); };
  }, [open]);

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
    <div className="cv-pop-wrap" ref={wrapRef}>
      <button className="ic-btn" title="Notifications" onClick={() => setOpen((o) => !o)} style={{ position: "relative" }}>
        <svg className="ico"><use href="#ic-bell" /></svg>
        {unread > 0 && (
          <span style={{ position: "absolute", top: 0, right: 0, minWidth: 16, height: 16, padding: "0 4px", borderRadius: 8, background: "var(--brand)", color: "#fff", fontSize: 10, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="cv-pop" role="menu">
          <div className="cv-pop-head">
            <b>Notifications{unread > 0 ? ` (${unread})` : ""}</b>
            {items.length > 0 && (
              <button className="cv-pop-link" onClick={markAllRead} disabled={busy}>
                {busy ? "Marking…" : "Mark all read"}
              </button>
            )}
          </div>
          <div className="cv-pop-body">
            {items.length === 0 ? (
              <div className="cv-pop-empty"><span className="em-ico">🔔</span>All caught up — no notifications yet.</div>
            ) : (
              items.map((n) => (
                <div key={n.id} className="cv-pop-item">
                  <span className="cv-pop-dot" style={{ background: n.readAt ? "transparent" : "var(--brand)" }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="cv-pop-title">{n.title}</div>
                    {n.body && <div className="cv-pop-sub">{n.body}</div>}
                    <div className="cv-pop-time">{ago(n.createdAt)}</div>
                  </div>
                </div>
              ))
            )}
          </div>
          <Link href="/notifications" className="cv-pop-foot" onClick={() => setOpen(false)}>
            View all notifications →
          </Link>
        </div>
      )}
    </div>
  );
}
