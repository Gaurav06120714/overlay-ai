// "Sign in with Google" for the app, through overlayai.dev. The app opens /app-login in the browser with a random
// state; the user signs in there (Google, or the session they already have) and confirms; the page hands a
// single-use code back to the app on 127.0.0.1 (see bridge.ts /auth). We check the state, then trade the code for a
// token over HTTPS, so the token never appears in a URL. The token is a revocable app session on the server.
// Plain Node (no Electron imports) so tests can run it directly.
import crypto from "node:crypto";

/** The website the app signs in with. OVERLAY_SITE points a dev build at a local server. */
export const SITE = (process.env.OVERLAY_SITE || "https://overlayai.dev").replace(/\/+$/, "");
export interface Account { name: string; email: string; handle: string; picture: string }

const WAIT_MS = 10 * 60 * 1000; // how long a started sign-in stays valid
const TIMEOUT = 20_000; // the free server can take a while to wake up
let pending: { state: string; until: number } | null = null;

/** Starts a sign-in: returns the page to open in the browser. */
export function signInUrl(port: number): string {
  pending = { state: crypto.randomBytes(32).toString("hex"), until: Date.now() + WAIT_MS };
  return `${SITE}/app-login?state=${pending.state}${port === 17321 ? "" : `&port=${port}`}`;
}

/** True once for the state of the sign-in this app started (and not after it expired). */
export function takeState(state: unknown): boolean {
  const p = pending;
  if (!p || typeof state !== "string" || state.length !== p.state.length || Date.now() > p.until) return false;
  if (!crypto.timingSafeEqual(Buffer.from(state), Buffer.from(p.state))) return false;
  pending = null;
  return true;
}

async function call(path: string, init: RequestInit & { token?: string } = {}): Promise<any> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (init.body) headers["content-type"] = "application/json";
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  const r = await fetch(SITE + path, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT) });
  if (!r.ok) throw new Error(
    r.status === 401 ? "Your sign-in has expired. Sign in again."
    : r.status === 400 ? "That sign-in link was already used or has expired. Click Sign in with Google in Overlay again."
    : `Couldn't reach ${new URL(SITE).host} (HTTP ${r.status}).`);
  return r.json();
}

/** Trades the single-use code from the browser for the app's token. */
export async function exchange(code: unknown): Promise<string> {
  if (typeof code !== "string" || !/^[0-9a-f]{64}$/.test(code)) throw new Error("The sign-in link was incomplete.");
  const { token } = await call("/api/auth/app/exchange", { method: "POST", body: JSON.stringify({ code }) });
  if (typeof token !== "string" || !token) throw new Error("The sign-in didn't finish. Try again.");
  return token;
}

/** Who the token belongs to. */
export async function whoAmI(token: string): Promise<Account> {
  const { user: u } = await call("/api/auth/me", { token });
  return { name: u?.displayName || u?.handle || "", email: u?.email || "", handle: u?.handle || "", picture: u?.avatarUrl || "" };
}

/** Ends this app's session on the server (best effort: signing out locally always works). */
export async function revoke(token: string): Promise<void> {
  try {
    const jti = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")).jti;
    if (typeof jti === "string") await call(`/api/auth/extension/sessions/${encodeURIComponent(jti)}`, { method: "DELETE", token });
  } catch { /* offline or already revoked */ }
}
