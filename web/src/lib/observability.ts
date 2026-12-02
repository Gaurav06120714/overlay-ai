// Lightweight, dependency-free frontend error reporting — the FE half of the
// observability story (BE uses @sentry/node). Env-gated: does nothing unless
// NEXT_PUBLIC_SENTRY_DSN is set, so dev/CI stay quiet and no SDK is bundled.
//
// It captures uncaught errors + unhandled promise rejections and posts a minimal
// Sentry *envelope* to the DSN's ingest endpoint, tagged with the last request id
// (from utils/api) so FE errors line up with backend logs. It is intentionally
// minimal — no source maps, no tracing/replay. Swap in @sentry/nextjs later for
// those; this keeps the wiring + env contract in place today.

import { getLastRequestId } from "@/utils/api";

interface Dsn {
  host: string;
  projectId: string;
  key: string;
}

// DSN shape: https://<publicKey>@<host>/<projectId>
function parseDsn(dsn: string): Dsn | null {
  try {
    const u = new URL(dsn);
    const projectId = u.pathname.replace(/^\/+/, "");
    if (!u.username || !u.host || !projectId) return null;
    return { host: u.host, projectId, key: u.username };
  } catch {
    return null;
  }
}

function eventId(): string {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      return crypto.randomUUID().replace(/-/g, "");
    }
  } catch {
    /* fall through */
  }
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
}

let sent = 0;
const MAX_EVENTS = 10; // per page load — avoid flooding on an error loop

function send(dsn: Dsn, error: { type: string; value: string }): void {
  if (sent >= MAX_EVENTS) return;
  sent++;

  const id = eventId();
  const envelopeUrl = `https://${dsn.host}/api/${dsn.projectId}/envelope/?sentry_key=${dsn.key}&sentry_version=7`;
  const requestId = getLastRequestId();

  const header = JSON.stringify({ event_id: id, sent_at: new Date().toISOString() });
  const itemHeader = JSON.stringify({ type: "event" });
  const payload = JSON.stringify({
    event_id: id,
    timestamp: Date.now() / 1000,
    platform: "javascript",
    level: "error",
    environment: process.env.NODE_ENV,
    tags: requestId ? { request_id: requestId } : undefined,
    request: typeof location !== "undefined" ? { url: location.href } : undefined,
    exception: { values: [error] },
  });
  const body = `${header}\n${itemHeader}\n${payload}`;

  try {
    // sendBeacon survives page unload; fall back to fetch keepalive.
    if (typeof navigator !== "undefined" && navigator.sendBeacon) {
      navigator.sendBeacon(envelopeUrl, new Blob([body], { type: "application/x-sentry-envelope" }));
    } else {
      void fetch(envelopeUrl, { method: "POST", body, keepalive: true });
    }
  } catch {
    /* reporting must never throw into the app */
  }
}

let initialised = false;

/** Install global FE error handlers. No-op on the server or without a DSN. */
export function initObservability(): void {
  if (initialised || typeof window === "undefined") return;
  const raw = process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!raw) return;
  const dsn = parseDsn(raw);
  if (!dsn) return;
  initialised = true;

  window.addEventListener("error", (e) => {
    const err = e.error as Error | undefined;
    send(dsn, { type: err?.name || "Error", value: err?.message || e.message || "Unknown error" });
  });

  window.addEventListener("unhandledrejection", (e) => {
    const reason = (e as PromiseRejectionEvent).reason;
    const value = reason instanceof Error ? reason.message : String(reason);
    const type = reason instanceof Error ? reason.name : "UnhandledRejection";
    send(dsn, { type, value });
  });
}
