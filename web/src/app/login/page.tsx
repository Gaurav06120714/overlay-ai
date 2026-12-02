"use client";

import { useEffect, useRef, useState } from "react";
import { PlatformChip } from "../../components/PlatformChip";
import { apiFetch } from "@/utils/api";

const GITHUB_CLIENT_ID = process.env.NEXT_PUBLIC_GITHUB_CLIENT_ID || '';
const REDIRECT_URI = `${typeof window !== 'undefined' ? window.location.origin : ''}/login/callback`;
// The same public Google client as the overlayai.dev header button, so one sign-in covers the whole site.
const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || '120705840049-prm4epgq66bkp8174hekqnhv4l8nr2fg.apps.googleusercontent.com';
const API_URL = process.env.NEXT_PUBLIC_API_URL || "/api";

type Gis = { accounts: { id: { initialize: (o: object) => void; renderButton: (el: HTMLElement, o: object) => void } } };

/** Where to go after sign-in: ?next=/path on this site (or the admin console on our own subdomain), else the dashboard. */
function nextPath() {
  const n = new URLSearchParams(window.location.search).get("next") || "";
  if (n.startsWith("/") && !n.startsWith("//")) return n;
  try {
    const u = new URL(n);
    if (u.protocol === "https:" && u.hostname === `admin.${window.location.hostname}`) return u.href;
  } catch { /* not a URL */ }
  return "/dashboard";
}

export default function Login() {
  const [email, setEmail] = useState("");
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailSuccess, setEmailSuccess] = useState(false);
  const [emailError, setEmailError] = useState("");

  // Wake the (possibly asleep on Render free tier) backend BEFORE redirecting to the
  // provider. The OAuth round-trip takes several seconds, during which the backend
  // cold-boots — so it's ready by the time the callback exchanges the code.
  // keepalive lets the request outlive this page's navigation.
  const prewarmBackend = () => {
    try {
      fetch(`${API_URL}/health`, { keepalive: true, cache: "no-store" }).catch(() => {});
    } catch {
      // ignore — this is best-effort warming
    }
  };

  const handleGitHubLogin = () => {
    // CSRF protection: generate a random state, stash it same-tab, and require the callback to
    // echo it back before exchanging the code.
    const state =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2) + Date.now().toString(36);
    sessionStorage.setItem("gh_oauth_state", state);
    prewarmBackend();
    const githubAuthUrl = `https://github.com/login/oauth/authorize?client_id=${GITHUB_CLIENT_ID}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&scope=repo,read:user,user:email&state=${encodeURIComponent(state)}&prompt=select_account`;
    window.location.href = githubAuthUrl;
  };

  // "Sign in with Google": Google gives us a signed ID token, the server checks it and starts the
  // session (the same one the overlayai.dev header uses), then we continue to the page asked for.
  const googleBtn = useRef<HTMLDivElement>(null);
  const [googleError, setGoogleError] = useState("");
  useEffect(() => {
    prewarmBackend();
    const signIn = async ({ credential }: { credential: string }, attempt = 0): Promise<void> => {
      setGoogleError("");
      try {
        const res = await apiFetch(`${API_URL}/auth/google`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ credential }),
        });
        // 503 = the server is still waking up; the ID token stays valid for an hour, so retry.
        if (res.status === 503 && attempt < 6) {
          await new Promise((r) => setTimeout(r, 3000));
          return signIn({ credential }, attempt + 1);
        }
        if (!res.ok) throw new Error(`Sign-in failed (${res.status})`);
        window.location.href = nextPath();
      } catch (err: any) {
        setGoogleError(err.message || "Sign-in failed. Please try again.");
      }
    };
    const render = () => {
      const g = (window as unknown as { google?: Gis }).google;
      if (!g || !googleBtn.current) return;
      g.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: signIn, ux_mode: "popup", auto_select: false });
      g.accounts.id.renderButton(googleBtn.current, { type: "standard", theme: "outline", size: "large", shape: "pill", text: "continue_with", width: 320 });
    };
    if ((window as unknown as { google?: Gis }).google) return render();
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = render;
    s.onerror = () => setGoogleError("Couldn't load Google sign-in. Check your connection or use an email link.");
    document.head.appendChild(s);
  }, []);

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;

    setEmailLoading(true);
    setEmailSuccess(false);
    setEmailError("");

    try {
      const res = await apiFetch(`${API_URL}/auth/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to send magic link");
      }

      setEmailSuccess(true);
    } catch (err: any) {
      setEmailError(err.message || "Something went wrong. Please try again.");
    } finally {
      setEmailLoading(false);
    }
  };

  return (
    <div className="auth">
      {/* LEFT PANEL */}
      <div className="auth-panel">
        <div className="glow2" aria-hidden="true"></div>
        <a className="brand" href="/">
          <span className="mark" role="img" aria-label="Overlay Logo">O</span> Overlay
        </a>
        <h1>Every problem you solve, finally in one place.</h1>
        <p>Connect your coding accounts once. Your stats stay in sync and your accepted solutions land in GitHub automatically.</p>
        <div className="plats">
          <PlatformChip platformId="leetcode" variant="dark" size="lg" href="https://leetcode.com" className="plat" />
          <PlatformChip platformId="codeforces" variant="dark" size="lg" href="https://codeforces.com" className="plat" />
          <PlatformChip platformId="codechef" variant="dark" size="lg" href="https://www.codechef.com" className="plat" />
          <PlatformChip platformId="hackerrank" variant="dark" size="lg" href="https://www.hackerrank.com" className="plat" />
        </div>
        <div className="quote">“I had three years of solved problems and nothing to link. Now there's one page that shows all of it.”</div>
      </div>

      {/* RIGHT FORM */}
      <div className="form-side">
        <div className="form">
          <a className="back" href="/">← Back to home</a>
          <div className="m-brand"><span className="mark" role="img" aria-label="Overlay Logo">O</span> Overlay</div>
          <span className="tag">Get started</span>
          <h2>Sign in to Overlay</h2>
          <div className="sub">One account for the whole site — your coding hub, practice and progress. No passwords to manage.</div>

          <div ref={googleBtn} style={{ display: "flex", justifyContent: "center", minHeight: 44 }} />
          {googleError && <p style={{ color: "var(--brand)", fontSize: 13, margin: "6px 0 0", textAlign: "center" }}>{googleError}</p>}

          <div className="divider">or</div>

          <button className="gh" type="button" onClick={handleGitHubLogin}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>
            Continue with GitHub
          </button>
          <p className="why">Use GitHub if you want your accepted solutions saved to a repository you own.</p>

          <div className="divider">or use a sign-in link</div>

          {emailSuccess ? (
            <div style={{ padding: "16px", borderRadius: "8px", background: "var(--brand-soft)", border: "1px solid var(--brand)", margin: "16px 0", color: "var(--brand)", fontSize: "14px" }}>
              ✅ Verification link sent! Check your email inbox to sign in.
            </div>
          ) : (
            <form onSubmit={handleEmailLogin}>
              <div className="field">
                <label htmlFor="email">Email</label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              {emailError && <p style={{ color: "var(--brand, #2B45D4)", fontSize: "12px", margin: "4px 0 12px 0" }}>⚠️ {emailError}</p>}
              <button className="submit" type="submit" disabled={emailLoading}>
                {emailLoading ? "Sending link..." : "Email me a sign-in link"}
              </button>
              <p className="nopass">Passwordless — we'll email you a secure one-time link. No password to remember.</p>
            </form>
          )}

          <div className="alt">New to Overlay? Any of these creates your account. <a href="/privacy.html">Privacy</a> · <a href="/terms.html">Terms</a></div>
        </div>
      </div>
    </div>
  );
}
