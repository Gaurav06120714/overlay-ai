/**
 * Authenticated fetch wrapper with automatic token refresh.
 *
 * - Sends `credentials: 'include'` so the HttpOnly access + refresh cookies
 *   are automatically attached by the browser.
 * - On 401: silently attempts POST /api/auth/refresh (which rotates the
 *   refresh cookie and sets a new access cookie), then retries the original
 *   request exactly once.
 * - If refresh also fails: clears auth state and redirects to /login.
 *
 * NOTE: The access token is now stored in an HttpOnly cookie (`cv_access`),
 * NOT in localStorage. The `Authorization: Bearer` header is no longer sent
 * by the web frontend — only the browser extension uses that path.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

// Last correlation id sent to the backend, exposed so the client error reporter
// can tag FE errors with the same id the backend logged (end-to-end tracing).
let lastRequestId = "";
export function getLastRequestId(): string {
  return lastRequestId;
}

function newRequestId(): string {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

let isRefreshing = false;
let refreshPromise: Promise<boolean> | null = null;

async function attemptRefresh(): Promise<boolean> {
  try {
    const res = await fetch(`${API_URL}/auth/refresh`, {
      method: "POST",
      credentials: "include",
    });

    if (!res.ok) {
      return false;
    }

    // The server sets new cv_access and cv_refresh cookies automatically.
    // We don't need to store anything in localStorage.
    return true;
  } catch {
    return false;
  }
}

/**
 * Refreshes the access token exactly once, deduplicating concurrent calls.
 * Returns true if refresh succeeded, false otherwise.
 */
async function refreshAccessToken(): Promise<boolean> {
  if (isRefreshing && refreshPromise) {
    return refreshPromise;
  }

  isRefreshing = true;
  refreshPromise = attemptRefresh().finally(() => {
    isRefreshing = false;
    refreshPromise = null;
  });

  return refreshPromise;
}

function clearAuthAndRedirect(): void {
  localStorage.removeItem("user");
  if (typeof window !== "undefined") {
    window.location.href = "/login";
  }
}

export async function apiFetch(
  path: string,
  options: RequestInit & { redirectOn401?: boolean } = {},
): Promise<Response> {
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  // Correlation id: mint one per call (unless the caller set it) so a browser
  // action can be traced across web-backend + git-service logs. Both services
  // reuse an inbound X-Request-Id and echo it back.
  if (!headers.has("X-Request-Id")) {
    lastRequestId = newRequestId();
    headers.set("X-Request-Id", lastRequestId);
  }

  // Attach CSRF token on mutating requests
  const mutatingMethods = ["POST", "PUT", "PATCH", "DELETE"];
  const method = (options.method || "GET").toUpperCase();
  if (mutatingMethods.includes(method) && typeof document !== "undefined") {
    const match = document.cookie.match(/(?:^|;\s*)csrf-token=([^;]*)/);
    if (match && match[1]) {
      headers.set("X-CSRF-Token", match[1]);
    }
  }

  // Callers pass the FULL path already including the API base (e.g. `${API_URL}/auth/github`),
  // exactly like the app's plain fetch() calls. Do NOT re-prepend
  // API_URL here — when API_URL is relative in prod (`/api`) that double-prefixes to
  // `/api/api/...`, which isn't CSRF-exempt and 403s. (Locally it was masked because API_URL
  // was an absolute http URL, so the old `startsWith("http")` branch skipped the prefix.)
  const url = path;

  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      headers,
      credentials: "include",
    });
  } catch (err) {
    // A thrown fetch means a genuine network/transport failure (offline, DNS,
    // CORS, server unreachable) — distinct from an HTTP error status. Surface a
    // single global toast, then rethrow so the caller's own catch still runs.
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("cv:network-error"));
    }
    throw err;
  }

  // If 401, try refreshing the access token cookie
  if (res.status === 401) {
    const refreshed = await refreshAccessToken();

    if (refreshed) {
      // Session is valid again — retry the original request once.
      res = await fetch(url, {
        ...options,
        headers,
        credentials: "include",
      });
      // If it STILL 401s, the session is fine (refresh worked) but this specific
      // endpoint/service rejected the token (e.g. the git-service). Do NOT log the
      // user out of the whole app — just return the 401 and let the caller handle it.
    } else {
      // Refresh failed → the session is genuinely dead → sign out.
      if (options.redirectOn401 !== false) {
        clearAuthAndRedirect();
      }
    }
  }

  return res;
}
