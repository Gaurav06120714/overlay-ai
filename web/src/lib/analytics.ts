// First-party funnel analytics — fire-and-forget, no PII, never throws into the UI.
// Posts a fixed funnel event to the backend, which counts it in Redis.

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

export type FunnelEvent =
  | "signup"
  | "connect_platform"
  | "sync_started"
  | "view_pricing"
  | "upgrade_click";

/** Record a funnel event. Best-effort — failures are swallowed. */
export function track(event: FunnelEvent): void {
  try {
    const body = JSON.stringify({ event });
    // sendBeacon survives navigation (e.g. clicking a CTA that routes away).
    if (typeof navigator !== "undefined" && navigator.sendBeacon) {
      navigator.sendBeacon(`${API_URL}/analytics/track`, new Blob([body], { type: "application/json" }));
      return;
    }
    void fetch(`${API_URL}/analytics/track`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      credentials: "include",
      keepalive: true,
    });
  } catch {
    /* analytics must never break the app */
  }
}
