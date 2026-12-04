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
      g.accounts.id.renderButton(googleBtn.current, { type: "standard", theme: "outline", size: "large", shape: "pill", text: "continue_with", width: 320 });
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
        <div className="form">
          <a className="back" href="/">← Back to home</a>
          <div className="m-brand"><span className="mark" role="img" aria-label="Overlay Logo">O</span> Overlay</div>
          <h2>Sign in to Overlay</h2>
          <div className="sub">One account for the whole site — your coding hub, practice and progress. No passwords to manage.</div>

          <div ref={googleBtn} style={{ display: "flex", justifyContent: "center", minHeight: 44 }} />
          {googleError && <p style={{ color: "var(--brand)", fontSize: 13, margin: "6px 0 0", textAlign: "center" }}>{googleError}</p>}

          <p className="why" style={{ textAlign: "center", marginTop: 10 }}>Used GitHub to sign in before? Use Google with the same email address and you&apos;ll get the same account.</p>

          <div className="alt">New to Overlay? Signing in creates your account. <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></div>
        </div>
      </div>
    </div>
  );
}
