"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/utils/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

type ChatUser = { id: string; handle: string; displayName?: string | null; avatarUrl?: string | null };
type Conversation = {
  user: ChatUser;
  lastMessage: { content: string; createdAt: string; fromMe: boolean } | null;
  unread: number;
};

function ago(iso: string): string {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

function preview(msg: Conversation["lastMessage"]): string {
  if (!msg) return "No messages yet";
  const body = msg.content.startsWith("cvimg:") ? "📷 Photo" : msg.content;
  return msg.fromMe ? `You: ${body}` : body;
}

/**
 * Topbar mail icon with a dropdown of recent conversations.
 * Mirrors NotificationBell — polls /messages, refreshes on the `cv:refresh-messages` event.
 */
export function MessagesBell() {
  const [open, setOpen] = useState(false);
  const [convos, setConvos] = useState<Conversation[]>([]);
  const [unread, setUnread] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    apiFetch(`${API_URL}/messages`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        const list: Conversation[] = d.conversations || [];
        setConvos(list.slice(0, 6));
        setUnread(list.reduce((n, c) => n + (c.unread || 0), 0));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 15000);
    window.addEventListener("cv:refresh-messages", load);
    return () => { clearInterval(id); window.removeEventListener("cv:refresh-messages", load); };
  }, [load]);

  // Close on outside click or Escape.
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false); };
    const onEsc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onEsc);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onEsc); };
  }, [open]);

  return (
    <div className="cv-pop-wrap" ref={wrapRef}>
      <button className="ic-btn" title="Messages" onClick={() => setOpen((o) => !o)} style={{ position: "relative" }}>
        <svg className="ico"><use href="#ic-mail" /></svg>
        {unread > 0 && (
          <span style={{ position: "absolute", top: 0, right: 0, minWidth: 16, height: 16, padding: "0 4px", borderRadius: 8, background: "var(--brand)", color: "#fff", fontSize: 10, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="cv-pop" role="menu">
          <div className="cv-pop-head">
            <b>Messages{unread > 0 ? ` (${unread})` : ""}</b>
            <Link href="/messages" className="cv-pop-link" onClick={() => setOpen(false)}>Open inbox</Link>
          </div>
          <div className="cv-pop-body">
            {convos.length === 0 ? (
              <div className="cv-pop-empty"><span className="em-ico">✉️</span>No conversations yet.</div>
            ) : (
              convos.map((c) => (
                <Link
                  key={c.user.id}
                  href={`/messages?with=${encodeURIComponent(c.user.handle)}`}
                  className="cv-pop-item"
                  onClick={() => setOpen(false)}
                >
                  {c.user.avatarUrl ? (
                     
                    <img src={c.user.avatarUrl} alt="" style={{ width: 34, height: 34, borderRadius: 10, objectFit: "cover", flex: "none" }} />
                  ) : (
                    <span style={{ width: 34, height: 34, borderRadius: 10, flex: "none", background: "linear-gradient(135deg,var(--brand),var(--rose))", color: "#fff", display: "grid", placeItems: "center", fontWeight: 800, fontSize: 14 }}>
                      {(c.user.displayName || c.user.handle || "?").charAt(0).toUpperCase()}
                    </span>
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="cv-pop-title" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{c.user.displayName || c.user.handle}</span>
                      {c.unread > 0 && (
                        <span style={{ flex: "none", minWidth: 16, height: 16, padding: "0 5px", borderRadius: 8, background: "var(--brand)", color: "#fff", fontSize: 10, fontWeight: 700, display: "grid", placeItems: "center" }}>
                          {c.unread > 9 ? "9+" : c.unread}
                        </span>
                      )}
                    </div>
                    <div className="cv-pop-sub">{preview(c.lastMessage)}</div>
                    {c.lastMessage && <div className="cv-pop-time">{ago(c.lastMessage.createdAt)}</div>}
                  </div>
                </Link>
              ))
            )}
          </div>
          <Link href="/messages" className="cv-pop-foot" onClick={() => setOpen(false)}>
            View all messages →
          </Link>
        </div>
      )}
    </div>
  );
}
