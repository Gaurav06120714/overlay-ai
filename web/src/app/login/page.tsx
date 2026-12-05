"use client";

import { useEffect, useRef, useState } from "react";
import { PlatformChip } from "../../components/PlatformChip";
import { apiFetch } from "@/utils/api";
import { WelcomeOverlay, welcomeDuration } from "@/components/WelcomeOverlay";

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
  // "Sign in with Google": Google gives us a signed ID token, the server checks it and starts the
  // session (the same one the overlayai.dev header uses), then we continue to the page asked for.
  const googleBtn = useRef<HTMLDivElement>(null);
  const [googleError, setGoogleError] = useState("");
  const [moment, setMoment] = useState<{ phase: "signing" | "welcome"; name?: string } | null>(null);
  useEffect(() => {
    // Invite links (/login?ref=CODE): remember the code; the app claims it once after sign-in.
    try { const ref = new URLSearchParams(location.search).get("ref"); if (ref && /^[A-Za-z0-9]{4,20}$/.test(ref)) localStorage.setItem("overlay-ref", ref.toUpperCase()); } catch { /* storage off */ }
    // Wake the server early (best effort) so the sign-in call below doesn't wait on a cold start.
    fetch(`${API_URL}/health`, { cache: "no-store" }).catch(() => {});
    const signIn = async ({ credential }: { credential: string }, attempt = 0): Promise<void> => {
      setGoogleError("");
      setMoment({ phase: "signing" });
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
        const data = await res.json().catch(() => ({}));
        const name: string = data?.user?.displayName || data?.user?.handle || "";
        setMoment({ phase: "welcome", name });
        setTimeout(() => { window.location.href = nextPath(); }, welcomeDuration(name));
      } catch (err: any) {
        setMoment(null);
        setGoogleError(err.message || "Sign-in failed. Please try again.");
      }
    };
    const render = () => {
      const g = (window as unknown as { google?: Gis }).google;
      if (!g || !googleBtn.current) return;
      g.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: signIn, ux_mode: "popup", auto_select: false });
      g.accounts.id.renderButton(googleBtn.current, { type: "standard", theme: "outline", size: "large", shape: "pill", text: "continue_with", width: Math.max(200, Math.min(320, googleBtn.current.clientWidth)) });
    };
    if ((window as unknown as { google?: Gis }).google) return render();
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = render;
    s.onerror = () => setGoogleError("Couldn't load Google sign-in. Check your connection and reload.");
    document.head.appendChild(s);
  }, []);

  if (moment) return <WelcomeOverlay phase={moment.phase} name={moment.name} />;

  return (
    <div className="auth">
      {/* LEFT PANEL */}
      <div className="auth-panel">
        <div className="glow2" aria-hidden="true"></div>
        <a className="brand" href="/">
          <span className="mark" role="img" aria-label="Overlay Logo">O</span> Overlay
        </a>
        <h1>Every problem you solve, finally in one place.</h1>
        <p>Connect your coding accounts once. Your stats stay in sync, all in one place.</p>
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
        <a className="auth-back" href="/">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          Back to home
        </a>
        <div className="form">
          <span className="form-logo" role="img" aria-label="Overlay" />
          <h2>Sign in to Overlay</h2>
          <div className="sub">One account for the whole site: your coding hub, practice and progress. No passwords to manage.</div>

          <div ref={googleBtn} className="g-slot" />
          {googleError && <p className="g-err">{googleError}</p>}

          <ul className="perks">
            <li>All your coding stats on one page</li>
            <li>Free AI interview practice</li>
            <li>Study rooms with friends</li>
          </ul>

          <p className="why">Used GitHub to sign in before? Use Google with the same email and you&apos;ll get the same account.</p>
        </div>
        <div className="alt">New to Overlay? Signing in creates your account. <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></div>
      </div>
    </div>
  );
}
