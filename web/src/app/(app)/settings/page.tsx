"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { PlatformChip } from "@/components/PlatformChip";
import { OverlayLoader } from "@/components/OverlayLoader";
import { useToast } from "@/components/ToastProvider";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { getStoredTheme, setTheme, watchSystemTheme, type Theme } from "@/utils/theme";
import { PLATFORMS, PLATFORM_ORDER } from "@/constants/platforms";
import { apiFetch } from "@/utils/api";

/** "Chrome on macOS" from a user-agent string; app sign-ins are already labelled ("Overlay for Mac"). */
function deviceName(ua?: string): string {
  if (!ua) return "Unknown device";
  if (!/Mozilla\//.test(ua)) return ua;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X|Macintosh/.test(ua) ? "macOS"
    : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

export default function SettingsPage() {
  const router = useRouter();
  const [user, setUser] = useState<{ id: string; githubLogin: string; handle?: string; displayName: string | null; email?: string; avatarUrl?: string | null } | null>(null);
  const avatarInputRef = React.useRef<HTMLInputElement>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [activeSection, setActiveSection] = useState("account");
  const [activeTheme, setActiveTheme] = useState<Theme>("System");
  const { success: toastOk, error: toastErr } = useToast();
  const [pendingDelete, setPendingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pendingDisconnect, setPendingDisconnect] = useState<string | null>(null);
  const [pendingDisconnectAll, setPendingDisconnectAll] = useState(false);
  const [disconnectingAll, setDisconnectingAll] = useState(false);

  // ── Extension sessions (browser-extension token revocation) ────────────────
  interface ExtSession { jti: string; issuedAt: number; userAgent: string }
  const [extSessions, setExtSessions] = useState<ExtSession[] | null>(null);
  const [revokingJti, setRevokingJti] = useState<string | null>(null);
  const [extRevokingAll, setExtRevokingAll] = useState(false);

  const loadExtSessions = React.useCallback(async () => {
    try {
      const res = await apiFetch(`${API_URL}/auth/extension/sessions`, { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        setExtSessions(Array.isArray(data.sessions) ? data.sessions : []);
      } else {
        setExtSessions([]);
      }
    } catch {
      setExtSessions([]);
    }
  }, []);

  useEffect(() => {
    void loadExtSessions();
  }, [loadExtSessions]);

  const formatExtDate = (ms: number) => {
    try {
      return `Signed in ${new Date(ms).toLocaleString()}`;
    } catch {
      return "Signed in";
    }
  };

  const revokeExtensionSession = async (jti: string) => {
    setRevokingJti(jti);
    try {
      const res = await apiFetch(`${API_URL}/auth/extension/sessions/${encodeURIComponent(jti)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        toastOk("Extension session revoked");
        await loadExtSessions();
      } else {
        toastErr("Could not revoke that session");
      }
    } catch {
      toastErr("Could not revoke that session");
    } finally {
      setRevokingJti(null);
    }
  };

  const revokeAllExtensionSessions = async () => {
    setExtRevokingAll(true);
    try {
      const res = await apiFetch(`${API_URL}/auth/extension/sessions`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        toastOk("All extension sessions revoked");
        await loadExtSessions();
      } else {
        toastErr("Could not revoke sessions");
      }
    } catch {
      toastErr("Could not revoke sessions");
    } finally {
      setExtRevokingAll(false);
    }
  };

  const handleExport = async () => {
    try {
      const res = await apiFetch(`${API_URL}/settings/export`, { credentials: "include" });
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "overlay-export.json";
      a.click();
      URL.revokeObjectURL(url);
      toastOk("Your data export has downloaded.");
    } catch {
      toastErr("Could not export data. Please try again.");
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      const res = await apiFetch(`${API_URL}/settings/account`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Delete failed");
      router.replace("/login");
    } catch {
      setDeleting(false);
      setPendingDelete(false);
      toastErr("Could not delete account. Please try again.");
    }
  };

  const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";
  const PLATFORMS_LIST = PLATFORM_ORDER.map((id) => PLATFORMS[id]);
  // platform -> repo full name (owner/name), loaded from and saved to /api/github-repos
  const [repos, setRepos] = useState<Record<string, string>>({});
  const [repoStatus, setRepoStatus] = useState<Record<string, string>>({});
  
  // New Settings State
  const [settingsForm, setSettingsForm] = useState({
    displayName: "",
    handle: "",
    publicProfileEnabled: true,
    sync: {
      autoSync: true,
      frequency: "Every 6 hours",
      includeQuestion: true,
      maintainReadme: true,
      onlyAccepted: true
    },
    notifications: {
      signInAlerts: true,
      productUpdates: true,
      weeklySummary: true,
    },
    appearance: {
      theme: "System"
    }
  });
  const [savingAccount, setSavingAccount] = useState(false);
  const [accountError, setAccountError] = useState("");
  const [accountSuccess, setAccountSuccess] = useState(false);

  // Load existing per-platform repo mappings.
  useEffect(() => {
    apiFetch(`${API_URL}/github-repos`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: Array<{ platform: string; repoFullName: string }>) => {
        const map: Record<string, string> = {};
        (rows || []).forEach((row) => { map[row.platform] = row.repoFullName; });
        setRepos(map);
      })
      .catch(() => {});
  }, [API_URL]);

  // Load Settings
  useEffect(() => {
    apiFetch(`${API_URL}/settings`, { credentials: 'include' })
      .then((r) => r.ok ? r.json() : null)
      .then((data) => {
        if (!data || data.error) return;
        setUser(data);
        setSettingsForm({
          displayName: data.displayName || "",
          handle: data.handle || "",
          publicProfileEnabled: data.publicProfileEnabled ?? true,
          sync: {
            autoSync: data.settings?.sync?.autoSync ?? true,
            frequency: data.settings?.sync?.frequency ?? "Every 6 hours",
            includeQuestion: data.settings?.sync?.includeQuestion ?? true,
            maintainReadme: data.settings?.sync?.maintainReadme ?? true,
            onlyAccepted: data.settings?.sync?.onlyAccepted ?? true,
          },
          notifications: {
            signInAlerts: data.settings?.notifications?.signInAlerts ?? true,
            productUpdates: data.settings?.notifications?.productUpdates ?? true,
            weeklySummary: data.settings?.notifications?.weeklySummary ?? true,
          },
          appearance: {
            theme: data.settings?.appearance?.theme ?? "System"
          }
        });
        setActiveTheme(data.settings?.appearance?.theme ?? "System");
      })
      .catch(console.error);
  }, [API_URL]);

  // Save (upsert) one platform's repo link.
  const saveRepo = async (platform: string) => {
    const repoFullName = (repos[platform] || "").trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repoFullName)) {
      setRepoStatus((s) => ({ ...s, [platform]: "error" }));
      return;
    }
    setRepoStatus((s) => ({ ...s, [platform]: "saving" }));
    try {
      const res = await apiFetch(`${API_URL}/github-repos`, {
        method: "POST",
        credentials: 'include',
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform, repoFullName }),
      });
      setRepoStatus((s) => ({ ...s, [platform]: res.ok ? "saved" : "error" }));
    } catch {
      setRepoStatus((s) => ({ ...s, [platform]: "error" }));
    }
  };

  const saveAccountDetails = async () => {
    setSavingAccount(true);
    setAccountError("");
    setAccountSuccess(false);
    try {
      const res = await apiFetch(`${API_URL}/settings`, {
        method: "PATCH",
        credentials: 'include',
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: settingsForm.displayName,
          handle: settingsForm.handle,
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setAccountError(data.error || "Failed to save");
      } else {
        setAccountSuccess(true);
        setUser(data);
        setTimeout(() => setAccountSuccess(false), 3000);
      }
    } catch (e: any) {
      setAccountError(e.message || "Failed to save");
    } finally {
      setSavingAccount(false);
    }
  };

  const updateSetting = async (category: "sync" | "notifications" | "appearance", key: string, value: any) => {
    // Optimistic update
    setSettingsForm((prev) => ({
      ...prev,
      [category]: {
         ...(prev[category as keyof typeof prev] as any),
         [key]: value
      }
    }));
    
    if (category === "appearance" && key === "theme") {
      setActiveTheme(value);
    }

    try {
      await apiFetch(`${API_URL}/settings`, {
        method: "PATCH",
        credentials: 'include',
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          settings: {
            [category]: { [key]: value }
          }
        })
      });
    } catch(e) { console.error(e); }
  };

  const updatePublicProfile = async (enabled: boolean) => {
    setSettingsForm((prev) => ({ ...prev, publicProfileEnabled: enabled }));
    try {
      await apiFetch(`${API_URL}/settings`, {
        method: "PATCH",
        credentials: 'include',
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publicProfileEnabled: enabled })
      });
    } catch(e) { console.error(e); }
  };

  // Real connected platforms + solved counts (no more hardcoded rows).
  type Conn = { platform: string; username: string; tokenStatus?: string; verified?: boolean };
  const [connections, setConnections] = useState<Conn[] | null>(null);
  const [solved, setSolved] = useState<Record<string, number>>({});

  // Ownership verification (docs/PLATFORM_OWNERSHIP_VERIFICATION.md, Method B —
  // paste a one-time token into the platform's public profile).
  const [verifyOpenFor, setVerifyOpenFor] = useState<string | null>(null);
  const [verifyToken, setVerifyToken] = useState<string | null>(null);
  const [verifyField, setVerifyField] = useState<string | null>(null);
  const [verifyChecking, setVerifyChecking] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const loadConnections = React.useCallback(() => {
    apiFetch(`${API_URL}/platforms`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: Conn[]) => setConnections(Array.isArray(rows) ? rows : []))
      .catch(() => setConnections([]));
    apiFetch(`${API_URL}/stats`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const p = d?.platforms || {};
        const m: Record<string, number> = {};
        Object.keys(p).forEach((k) => { if (typeof p[k]?.total === "number") m[k] = p[k].total; });
        setSolved(m);
      })
      .catch(() => {});
  }, [API_URL]);

  useEffect(() => { loadConnections(); }, [loadConnections]);

  const startVerify = async (platform: string) => {
    setVerifyError(null);
    setVerifyOpenFor(platform);
    setVerifyToken(null);
    setVerifyField(null);
    try {
      const res = await apiFetch(`${API_URL}/platforms/${platform}/verify/start`, { method: "POST", credentials: "include" });
      const d = await res.json();
      if (!res.ok) throw new Error(d?.error || "Could not start verification");
      setVerifyToken(d.token);
      setVerifyField(d.field);
    } catch (e: any) {
      setVerifyError(e.message || "Could not start verification");
    }
  };

  const checkVerify = async (platform: string) => {
    setVerifyChecking(true);
    setVerifyError(null);
    try {
      const res = await apiFetch(`${API_URL}/platforms/${platform}/verify/check`, { method: "POST", credentials: "include" });
      const d = await res.json();
      if (!res.ok) throw new Error(d?.error || "Check failed");
      if (d.verified) {
        setVerifyOpenFor(null);
        toastOk("Platform verified.");
        loadConnections();
      } else {
        setVerifyError("Token not found on your public profile yet. Save it there, then check again.");
      }
    } catch (e: any) {
      setVerifyError(e.message || "Check failed");
    } finally {
      setVerifyChecking(false);
    }
  };

  const disconnectPlatform = async (platform: string) => {
    setPendingDisconnect(null);
    await apiFetch(`${API_URL}/platforms/${platform}`, {
      method: "DELETE",
      credentials: 'include',
    }).catch(() => {});
    loadConnections();
  };

  const handleDisconnectAll = async () => {
    setDisconnectingAll(true);
    try {
      const rows = connections || [];
      await Promise.all(
        rows.map((c) =>
          apiFetch(`${API_URL}/platforms/${c.platform}`, { method: "DELETE", credentials: "include" }).catch(() => {})
        )
      );
      setPendingDisconnectAll(false);
      loadConnections();
      toastOk("All platforms disconnected.");
    } finally {
      setDisconnectingAll(false);
    }
  };

  // Initialize the theme from the stored preference and keep it in sync with the
  // OS setting while "System" is selected.
  useEffect(() => {
    const stored = getStoredTheme();
    setActiveTheme(stored);
    setTheme(stored);
    return watchSystemTheme(() => getStoredTheme());
  }, []);

  // Scroll-spy: highlight the active subnav item as its section scrolls into view.
  // Uses IntersectionObserver so it works regardless of which element scrolls
  // (the previous window-scroll listener never fired inside the app's scroll area).
  useEffect(() => {
    const ids = ["account", "platforms", "github", "sync", "profile", "notif", "extsessions", "appearance", "danger"];
    const els = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
    if (els.length === 0) return;

    // Find the nearest scrollable ancestor so the observer + bottom check use the
    // real scroll container (falls back to the viewport/window).
    const getScrollParent = (node: HTMLElement): HTMLElement | null => {
      let el = node.parentElement;
      while (el) {
        const oy = getComputedStyle(el).overflowY;
        if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight) return el;
        el = el.parentElement;
      }
      return null;
    };
    const scrollParent = getScrollParent(els[0]);

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]) setActiveSection(visible[0].target.id);
      },
      { root: scrollParent, rootMargin: "-88px 0px -60% 0px", threshold: [0, 0.2, 0.5, 1] },
    );
    els.forEach((el) => observer.observe(el));

    // Bottom fallback: the last section (Danger zone) is short and sits at the
    // very bottom, so it can never reach the top band — force it active once the
    // container is scrolled to the end.
    const scrollTarget: HTMLElement | Window = scrollParent ?? window;
    const onScroll = () => {
      const st = scrollParent ? scrollParent.scrollTop : window.scrollY;
      const ch = scrollParent ? scrollParent.clientHeight : window.innerHeight;
      const sh = scrollParent ? scrollParent.scrollHeight : document.documentElement.scrollHeight;
      if (st + ch >= sh - 4) setActiveSection(ids[ids.length - 1]);
    };
    scrollTarget.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    return () => {
      observer.disconnect();
      scrollTarget.removeEventListener("scroll", onScroll);
    };
  }, [user]);

  if (!user) {
    return <OverlayLoader text="Loading settings" />;
  }

  const initial = (user.displayName || user.handle || user.githubLogin || "user").charAt(0).toUpperCase();
  const hasGithub = !!user.githubLogin; // set only by a GitHub sign-in, which also stores the repo token

  const onAvatarPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-picking the same file later
    if (!file) return;
    if (!/^image\/(png|jpe?g|gif|webp)$/i.test(file.type)) {
      toastErr("Please choose a PNG, JPG, GIF or WebP image.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toastErr("Image is too large — the limit is 10 MB.");
      return;
    }
    setUploadingAvatar(true);
    try {
      const dataUrl: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("read failed"));
        reader.readAsDataURL(file);
      });
      const res = await apiFetch(`${API_URL}/settings/avatar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ dataUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setUser((prev) => (prev ? { ...prev, avatarUrl: data.avatarUrl } : prev));
      toastOk("Profile photo updated.");
    } catch (err: any) {
      toastErr(err?.message || "Could not upload photo. Please try again.");
    } finally {
      setUploadingAvatar(false);
    }
  };

  return (
    <>
      <nav className="subnav" aria-label="Settings sections">
        {[
          { id: "account", label: "Account" },
          { id: "platforms", label: "Platforms" },
          { id: "github", label: "GitHub" },
          ...(hasGithub ? [{ id: "sync", label: "Sync" }] : []),
          { id: "profile", label: "Public profile" },
          { id: "notif", label: "Notifications" },
          { id: "extsessions", label: "Apps & devices" },
          { id: "danger", label: "Danger zone" },
        ].map((sec) => (
          <a
            key={sec.id}
            href={`#${sec.id}`}
            className={activeSection === sec.id ? "on" : ""}
            onClick={(e) => {
              e.preventDefault();
              document.getElementById(sec.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
              setActiveSection(sec.id);
            }}
          >
            {sec.label}
          </a>
        ))}
      </nav>

      <div className="sections">
        {/* ACCOUNT */}
        <section className="panel" id="account">
          <h2>Account</h2>
          <p className="desc">Your basic profile details.</p>
          <div className="avrow">
            <div className="av" style={{ overflow: "hidden", padding: 0 }}>
              {user.avatarUrl ? (
                 
                <img src={user.avatarUrl} alt="Your profile picture" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              ) : (
                initial
              )}
            </div>
            <div>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                style={{ display: "none" }}
                onChange={onAvatarPicked}
              />
              <button
                className="btn sm"
                type="button"
                disabled={uploadingAvatar}
                onClick={() => avatarInputRef.current?.click()}
              >
                {uploadingAvatar ? "Uploading…" : "Change avatar"}
              </button>
              <div style={{ fontSize: "12px", color: "var(--faint)", marginTop: "6px" }}>PNG, JPG, GIF or WebP, up to 10 MB</div>
            </div>
          </div>
          <div className="two">
            <div className="field">
              <label className="fl" htmlFor="name">Full name</label>
              <input 
                className="txt" 
                id="name" 
                type="text" 
                value={settingsForm.displayName} 
                onChange={(e) => setSettingsForm({ ...settingsForm, displayName: e.target.value })} 
              />
            </div>
            <div className="field">
              <label className="fl" htmlFor="handle">Profile handle</label>
              <input 
                className="txt" 
                id="handle" 
                type="text" 
                value={settingsForm.handle} 
                onChange={(e) => setSettingsForm({ ...settingsForm, handle: e.target.value })} 
              />
            </div>
          </div>
          {accountError && (
            <div style={{ color: "var(--brand-d)", fontSize: 13, marginBottom: 12 }}>
              {accountError}
            </div>
          )}
          <div className="field">
            <label className="fl" htmlFor="email">Email</label>
            <input className="txt" id="email" type="email" defaultValue={user.email || `${user.githubLogin}@users.noreply.github.com`} readOnly />
          </div>
          <div className="save-bar">
            <button className="btn brand" type="button" onClick={saveAccountDetails} disabled={savingAccount}>
              {savingAccount ? "Saving..." : accountSuccess ? "Saved ✓" : "Save changes"}
            </button>
          </div>
        </section>

        {/* PLATFORMS */}
        <section className="panel" id="platforms">
          <h2>Connected platforms</h2>
          <p className="desc">Stats come from public profiles; code sync needs an authorized connection.</p>
          {connections === null ? (
            <p className="desc">Loading connections…</p>
          ) : connections.length === 0 ? (
            <p className="desc">No platforms connected yet. <Link href="/connect">Connect one</Link>.</p>
          ) : (
            connections.map((c) => {
              const meta = PLATFORMS_LIST.find((p) => p.id === c.platform);
              const expired = c.tokenStatus === "expired";
              const count = solved[c.platform];
              return (
                <React.Fragment key={c.platform}>
                  <div className="row">
                    <PlatformChip platformId={c.platform} size="sm" showName={false} variant="ghost" />
                    <div className="rt">
                      <div className="n">
                        {meta?.name || c.platform}{" "}
                        {expired
                          ? <span className="st-pill exp">Session expired</span>
                          : <span className="st-pill ok">Connected</span>}{" "}
                        {c.verified
                          ? <span className="st-pill ok">✓ Verified</span>
                          : <span className="st-pill muted">Unverified</span>}
                      </div>
                      <div className="m">@{c.username}{typeof count === "number" ? ` · ${count.toLocaleString()} solved` : ""}</div>
                    </div>
                    {!c.verified && !expired && (
                      <button className="btn sm right" type="button" onClick={() => startVerify(c.platform)}>Verify</button>
                    )}
                    {expired ? (
                      <Link className="btn brand sm right" href="/connect">Reconnect</Link>
                    ) : (
                      <button className="btn danger sm right" type="button" onClick={() => setPendingDisconnect(c.platform)}>Disconnect</button>
                    )}
                  </div>
                  {verifyOpenFor === c.platform && (
                    <div className="row" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
                      {!verifyToken ? (
                        <p className="desc">Starting verification…</p>
                      ) : (
                        <>
                          <p className="desc">
                            Paste this token into <b>{verifyField}</b>, save it, then click Check. You can remove it afterwards.
                          </p>
                          <code className="verify-token">{verifyToken}</code>
                          {verifyError && <p className="desc" style={{ color: "var(--rose-d)" }}>{verifyError}</p>}
                          <div style={{ display: "flex", gap: 8 }}>
                            <button className="btn brand sm" type="button" disabled={verifyChecking} onClick={() => checkVerify(c.platform)}>
                              {verifyChecking ? "Checking…" : "I've added it — Check"}
                            </button>
                            <button className="btn sm" type="button" onClick={() => setVerifyOpenFor(null)}>Cancel</button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </React.Fragment>
              );
            })
          )}
          <div className="save-bar">
            <Link className="btn" href="/connect">+ Add platform</Link>
          </div>
        </section>

        {/* GITHUB */}
        <section className="panel" id="github">
          <h2>GitHub</h2>
          <p className="desc">Where your accepted solutions are pushed.</p>
          <div className="row">
            <span className="badge-ic" style={{ background: "#16160f" }}>
              <svg className="ico sm" style={{ stroke: "#fff" }} aria-hidden="true"><use href="#ic-github"/></svg>
            </span>
            {hasGithub ? (
              <div className="rt">
                <div className="n">{user.githubLogin} <span className="st-pill ok">Connected</span></div>
                <div className="m">Accepted solutions are pushed to the repositories below.</div>
              </div>
            ) : (
              <div className="rt">
                <div className="n">Not connected</div>
                <div className="m">Pushing solutions to GitHub isn&apos;t available on overlayai.dev yet. Your stats still sync from each platform.</div>
              </div>
            )}
          </div>
          {hasGithub && (<>
          <div className="field" style={{ marginTop: "14px" }}>
            <label className="fl">Target repository per platform</label>
            <p className="m" style={{ marginBottom: 12 }}>
              Paste the GitHub repo (<code>owner/name</code>) where each platform&apos;s accepted solutions get pushed. Each platform can have its own repo.
            </p>
            {PLATFORMS_LIST.map((p) => (
              <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 140 }}>
                  <PlatformChip platformId={p.id} size="sm" showName={false} variant="ghost" />
                  <span style={{ fontWeight: 600 }}>{p.name}</span>
                </div>
                <input
                  className="txt"
                  aria-label={`${p.name} repository`}
                  placeholder={`${user.githubLogin}/${p.id}-solutions`}
                  value={repos[p.id] || ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    setRepos((r) => ({ ...r, [p.id]: v }));
                    setRepoStatus((s) => ({ ...s, [p.id]: "" }));
                  }}
                  style={{ flex: 1, minWidth: 200 }}
                />
                <button className="btn brand sm" type="button" onClick={() => saveRepo(p.id)}>
                  {repoStatus[p.id] === "saving" ? "Saving…" : repoStatus[p.id] === "saved" ? "Saved ✓" : "Save"}
                </button>
                {repoStatus[p.id] === "error" && (
                  <span style={{ color: "var(--brand-d)", fontSize: 12, fontWeight: 600, flexBasis: "100%" }}>
                    Enter a valid <code>owner/name</code> repo.
                  </span>
                )}
              </div>
            ))}
          </div>
          <div className="two">
            <div className="field">
              <label className="fl" htmlFor="vis">Repository visibility</label>
              <select id="vis">
                <option>Public</option>
                <option>Private</option>
              </select>
            </div>
            <div className="field">
              <label className="fl" htmlFor="folder">Folder naming</label>
              <select id="folder">
                <option>By problem number — 0369/</option>
                <option>By difficulty — Medium/0369/</option>
                <option>By topic — DP/0369/</option>
              </select>
            </div>
          </div>
          <div className="row">
            <div className="rt">
              <div className="n">Commit author</div>
              <div className="m">{user.displayName || user.githubLogin} &lt;{user.email || `${user.githubLogin}@users.noreply.github.com`}&gt;</div>
            </div>
          </div>
          </>)}
        </section>

        {/* SYNC (only with GitHub connected: it controls what gets pushed there) */}
        {hasGithub && (
        <section className="panel" id="sync">
          <h2>Sync preferences</h2>
          <p className="desc">Control when and what Overlay pushes.</p>
          <div className="row">
            <div className="rt">
              <div className="n">Automatic sync</div>
              <div className="m">Run on a schedule in the background</div>
            </div>
            <label className="switch right">
              <input 
                type="checkbox" 
                checked={settingsForm.sync.autoSync} 
                onChange={(e) => updateSetting("sync", "autoSync", e.target.checked)} 
              />
              <span className="sl"></span>
            </label>
          </div>
          <div className="row">
            <div className="rt">
              <div className="n">Frequency</div>
              <div className="m">How often to check for new submissions</div>
            </div>
            <select 
              className="right" 
              style={{ width: "auto" }}
              value={settingsForm.sync.frequency}
              onChange={(e) => updateSetting("sync", "frequency", e.target.value)}
            >
              <option>Every 3 hours</option>
              <option>Every 6 hours</option>
              <option>Once a day</option>
            </select>
          </div>
          <div className="row">
            <div className="rt">
              <div className="n">Include question.md</div>
              <div className="m">Save the problem statement next to your solution</div>
            </div>
            <label className="switch right">
              <input 
                type="checkbox" 
                checked={settingsForm.sync.includeQuestion} 
                onChange={(e) => updateSetting("sync", "includeQuestion", e.target.checked)} 
              />
              <span className="sl"></span>
            </label>
          </div>
          <div className="row">
            <div className="rt">
              <div className="n">Maintain README index</div>
              <div className="m">Regenerate the repo's index table after each sync</div>
            </div>
            <label className="switch right">
              <input 
                type="checkbox" 
                checked={settingsForm.sync.maintainReadme} 
                onChange={(e) => updateSetting("sync", "maintainReadme", e.target.checked)} 
              />
              <span className="sl"></span>
            </label>
          </div>
          <div className="row">
            <div className="rt">
              <div className="n">Only accepted submissions</div>
              <div className="m">Skip partials and wrong answers</div>
            </div>
            <label className="switch right">
              <input 
                type="checkbox" 
                checked={settingsForm.sync.onlyAccepted}
                onChange={(e) => updateSetting("sync", "onlyAccepted", e.target.checked)}
              />
              <span className="sl"></span>
            </label>
          </div>
        </section>
        )}

        {/* PUBLIC PROFILE */}
        <section className="panel" id="profile">
          <h2>Public profile</h2>
          <p className="desc">A shareable page with your total analysis.</p>
          <div className="row">
            <div className="rt">
              <div className="n">Enable public profile</div>
              <div className="m mono">{typeof window !== "undefined" ? window.location.host : "overlayai.dev"}/u/{settingsForm.handle || user.githubLogin}</div>
            </div>
            <label className="switch right">
              <input 
                type="checkbox" 
                checked={settingsForm.publicProfileEnabled} 
                onChange={(e) => updatePublicProfile(e.target.checked)} 
              />
              <span className="sl"></span>
            </label>
          </div>
          <div className="save-bar">
            <Link className="btn" href={`/u/${settingsForm.handle || user.githubLogin}`}>View public profile →</Link>
          </div>
        </section>

        {/* NOTIFICATIONS */}
        <section className="panel" id="notif">
          <h2>Notifications</h2>
          <p className="desc">Emails go to {user.email || "your account's email address"}.</p>
          <div className="row">
            <div className="rt">
              <div className="n">Sign-in alerts</div>
              <div className="m">Email me each time someone signs in to my account, with the device and time</div>
            </div>
            <label className="switch right">
              <input
                type="checkbox"
                checked={settingsForm.notifications.signInAlerts}
                onChange={(e) => updateSetting("notifications", "signInAlerts", e.target.checked)}
              />
              <span className="sl"></span>
            </label>
          </div>
          <div className="row">
            <div className="rt">
              <div className="n">Product updates</div>
              <div className="m">Email me when a new version of the Mac app or new features on overlayai.dev come out</div>
            </div>
            <label className="switch right">
              <input
                type="checkbox"
                checked={settingsForm.notifications.productUpdates}
                onChange={(e) => updateSetting("notifications", "productUpdates", e.target.checked)}
              />
              <span className="sl"></span>
            </label>
          </div>
          <div className="row">
            <div className="rt">
              <div className="n">Weekly progress</div>
              <div className="m">On Sundays, email me how my practice went that week and which questions to try again (only in weeks I practised)</div>
            </div>
            <label className="switch right">
              <input
                type="checkbox"
                checked={settingsForm.notifications.weeklySummary}
                onChange={(e) => updateSetting("notifications", "weeklySummary", e.target.checked)}
              />
              <span className="sl"></span>
            </label>
          </div>
        </section>

        {/* EXTENSION SESSIONS */}
        <section className="panel" id="extsessions">
          <h2>Signed-in apps and devices</h2>
          <p className="desc">
            Overlay for Mac and browser extensions signed in as you. Signing one out here stops it
            straight away.
          </p>
          {extSessions === null ? (
            <p className="desc">Loading…</p>
          ) : extSessions.length === 0 ? (
            <div className="empty-devices">
              <b>Nothing signed in yet</b>
              <span>
                Sign in from Overlay for Mac (General → Account) to connect your solved problems to interviews.{" "}
                <a href="/download">Download Overlay</a> · <a href="/extension">Get the extension</a>
              </span>
            </div>
          ) : (
            <>
              {extSessions.map((s) => (
                <div className="row" key={s.jti}>
                  <div className="rt">
                    <div className="n">{deviceName(s.userAgent)}</div>
                    <div className="m">{formatExtDate(s.issuedAt)}</div>
                  </div>
                  <button
                    type="button"
                    className="btn right"
                    disabled={revokingJti === s.jti}
                    onClick={() => revokeExtensionSession(s.jti)}
                  >
                    {revokingJti === s.jti ? "Signing out…" : "Sign out"}
                  </button>
                </div>
              ))}
              <div className="save-bar">
                <button
                  type="button"
                  className="btn"
                  style={{ color: "var(--rose-d)" }}
                  disabled={extRevokingAll}
                  onClick={revokeAllExtensionSessions}
                >
                  {extRevokingAll ? "Signing out…" : "Sign out everywhere"}
                </button>
              </div>
            </>
          )}
        </section>


        {/* SUPPORT */}
        <section className="panel" id="support">
          <h2>Support</h2>
          <p className="desc">Need help? We're here for you.</p>
          <div className="row">
            <div className="rt">
              <div className="n">Contact us</div>
              <div className="m">If you have any issues, please reach out to our support team.</div>
            </div>
            <a href="mailto:hello@overlayai.dev" className="btn right" style={{ textDecoration: 'none' }}>Email Support</a>
          </div>
        </section>

        {/* DANGER */}
        <section className="panel danger" id="danger">
          <h2 style={{ color: "var(--rose-d)" }}>Danger zone</h2>
          <p className="desc">These actions can't be undone.</p>
          <div className="row">
            <div className="rt">
              <div className="n">Disconnect all platforms</div>
              <div className="m">Stops all syncing. Your GitHub repos are kept.</div>
            </div>
            <button className="btn danger right" type="button" onClick={() => setPendingDisconnectAll(true)}>Disconnect all</button>
          </div>
          <div className="row">
            <div className="rt">
              <div className="n">Export my data</div>
              <div className="m">Download everything we store about you as JSON (GDPR).</div>
            </div>
            <button className="btn right" type="button" onClick={handleExport}>Export data</button>
          </div>
          <div className="row">
            <div className="rt">
              <div className="n">Delete account</div>
              <div className="m">Permanently remove your Overlay account and data.</div>
            </div>
            <button className="btn dangerfill right" type="button" onClick={() => setPendingDelete(true)}>Delete account</button>
          </div>
        </section>
      </div>
      <ConfirmDialog
        open={pendingDelete}
        title="Delete your account?"
        message="This permanently removes your Overlay account, connections and stored tokens. Your GitHub repos are kept. This cannot be undone."
        confirmLabel="Delete account"
        cancelLabel="Keep account"
        danger
        busy={deleting}
        confirmPhrase={user.handle || user.githubLogin || "delete my account"}
        onConfirm={handleDeleteAccount}
        onCancel={() => setPendingDelete(false)}
      />
      <ConfirmDialog
        open={!!pendingDisconnect}
        title="Disconnect platform"
        message={`Disconnect ${pendingDisconnect ?? "this platform"}? Its stats stop updating; your GitHub repos are kept. You can reconnect anytime.`}
        confirmLabel="Disconnect"
        cancelLabel="Keep connected"
        danger
        onConfirm={() => pendingDisconnect && disconnectPlatform(pendingDisconnect)}
        onCancel={() => setPendingDisconnect(null)}
      />
      <ConfirmDialog
        open={pendingDisconnectAll}
        title="Disconnect all platforms?"
        message="This stops all syncing across every connected platform. Your GitHub repos are kept. You can reconnect later."
        confirmLabel="Disconnect all"
        cancelLabel="Keep connected"
        danger
        busy={disconnectingAll}
        confirmPhrase="disconnect all"
        onConfirm={handleDisconnectAll}
        onCancel={() => setPendingDisconnectAll(false)}
      />
    </>
  );
}

