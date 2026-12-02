"use client";

// Signs the Overlay Mac app in with this website's account. The app opens this page with a random
// `state`; once the user is signed in here and confirms, the server mints a single-use code and the
// browser hands it (with the state) to the app listening on this Mac at 127.0.0.1. The app checks the
// state and trades the code for its token, so no token ever appears in a URL.
import { useEffect, useState } from "react";
import { apiFetch } from "@/utils/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "/api";
type Me = { displayName: string | null; handle: string; email: string | null; avatarUrl: string | null };

function params() {
  const q = new URLSearchParams(window.location.search);
  const state = q.get("state") || "";
  const port = Number(q.get("port") || 17321);
  return { state: /^[0-9a-f]{64}$/.test(state) ? state : "", port: Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : 17321 };
}

export default function AppLogin() {
  const [me, setMe] = useState<Me | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "sending" | "done" | "bad">("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    const { state } = params();
    if (!state) { setStatus("bad"); return; }
    (async () => {
      const r = await apiFetch(`${API_URL}/auth/me`, { credentials: "include", redirectOn401: false }).catch(() => null);
      if (r?.status === 401) {
        window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        return;
      }
      if (!r?.ok) { setError("Couldn't reach Overlay. Please try again in a minute."); setStatus("ready"); return; }
      setMe((await r.json()).user);
      setStatus("ready");
    })();
  }, []);

  const connect = async () => {
    const { state, port } = params();
    setStatus("sending"); setError("");
    try {
      const r = await apiFetch(`${API_URL}/auth/app/code`, { method: "POST", credentials: "include", body: "{}" });
      if (!r.ok) throw new Error(`Couldn't create the sign-in (${r.status}).`);
      const { code } = await r.json();
      setStatus("done");
      window.location.href = `http://127.0.0.1:${port}/auth?state=${state}&code=${code}`;
    } catch (e: any) {
      setError(e.message || "Something went wrong."); setStatus("ready");
    }
  };

  const name = me?.displayName || me?.handle || "";
  return (
    <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, background: "var(--paper)" }}>
      <div className="panel" style={{ width: "min(440px, 100%)", padding: 32, textAlign: "center" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/overlay-icon.png" alt="" width={52} height={52} style={{ borderRadius: 13 }} />
        <h1 style={{ fontSize: 24, margin: "16px 0 6px" }}>Sign in to Overlay for Mac</h1>
        {status === "bad" && <p style={{ color: "var(--muted)" }}>This link is incomplete. Open Overlay on your Mac and click <b>Sign in with Google</b> in General again.</p>}
        {status === "loading" && <p style={{ color: "var(--muted)" }}>Checking your account…</p>}
        {(status === "ready" || status === "sending") && me && (
          <>
            <p style={{ color: "var(--muted)", margin: "0 0 20px" }}>
              The app on this Mac will use your account{name ? <> as <b style={{ color: "var(--ink)" }}>{name}</b></> : null}
              {me.email ? <> ({me.email})</> : null}: your solved problems and practice record make its coding answers follow your own solutions.
            </p>
            <button className="btn btn-primary" style={{ width: "100%", justifyContent: "center" }} onClick={connect} disabled={status === "sending"}>
              {status === "sending" ? "Connecting…" : "Connect Overlay for Mac"}
            </button>
            <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 14 }}>
              Not you? <a href="/login" style={{ color: "var(--brand)" }}>Use another account</a>. You can disconnect the app any time in Settings or in the app.
            </p>
          </>
        )}
        {status === "done" && <p style={{ color: "var(--muted)" }}>Done. You can close this tab and go back to Overlay.</p>}
        {error && <p style={{ color: "var(--brand)", fontSize: 14 }}>{error}</p>}
      </div>
    </main>
  );
}
