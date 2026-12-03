// Socket.IO client for live CodeContest rooms (presence, chat, leaderboard).
// Connects to the backend ORIGIN (cookies carry the JWT via withCredentials).

import { io, type Socket } from "socket.io-client";

// Sockets connect to the backend ORIGIN directly (the same-origin /api proxy
// doesn't tunnel WebSockets). In prod set NEXT_PUBLIC_SOCKET_URL to the backend
// public URL; locally it derives from the API URL.
const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

let socket: Socket | null = null;
let cachedOrigin: string | null = null;

// Resolve the backend socket origin: build-time env first, then a runtime config
// endpoint (works without rebuilding the bundle), then derive from the API URL.
export async function resolveSocketOrigin(): Promise<string> {
  if (cachedOrigin != null) return cachedOrigin;
  const build = process.env.NEXT_PUBLIC_SOCKET_URL;
  if (build) return (cachedOrigin = build);
  try {
    const r = await fetch("/socket-config");
    if (r.ok) {
      const d = (await r.json()) as { url?: string };
      if (d.url) return (cachedOrigin = d.url);
    }
  } catch {
    /* fall through */
  }
  const derived = API_URL.replace(/\/api\/?$/, "");
  return (cachedOrigin = /^https?:\/\//.test(derived) ? derived : "");
}

// The cv_access cookie lives on the FRONTEND origin (set via the /api proxy),
// so a cross-origin socket to the backend never receives it. We instead mint a
// short-lived token through the same-origin proxy and pass it as socket auth.
export async function fetchSocketToken(): Promise<string | undefined> {
  try {
    // A short, untracked token: the site's own socket isn't a "signed-in app" (extension-token would list one per page load).
    const r = await fetch("/api/auth/socket-token", { credentials: "include" });
    if (!r.ok) return undefined;
    const d = (await r.json()) as { token?: string };
    return d.token;
  } catch {
    return undefined;
  }
}

export function getSocket(token?: string, origin?: string): Socket {
  if (!socket) {
    const target = origin ?? cachedOrigin ?? "";
    // Diagnostics: surface the target + any failure in the browser console.
     
    console.info("[socket] connecting to", target || "(same-origin — SOCKET_URL not set!)");
    socket = io(target, {
      withCredentials: true,
      transports: ["websocket", "polling"],
      autoConnect: false,
      auth: token ? { token } : {},
    });
     
    socket.on("connect", () => console.info("[socket] connected", socket?.id));
     
    socket.on("connect_error", (e) => console.error("[socket] connect_error:", e.message));
    socket.connect();
  } else if (token) {
    (socket.auth as Record<string, unknown>) = { token };
    if (!socket.connected) socket.connect();
  }
  return socket;
}

export type LeaderRow = { id: string; handle: string; displayName: string | null; avatarUrl: string | null; score: number; solved: number };
export type ChatEvent = { user: { id: string; handle: string; displayName: string | null }; text: string; ts: number; system?: boolean };
