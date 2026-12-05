"use client";

// admin.overlayai.dev — the Overlay control centre. A shell (sidebar, sign-in + 2FA gates) around
// sections that each call permission-checked /api/admin endpoints. Nothing here grants access: the server
// decides who can see and change what (RBAC in server/src/console/rbac.ts); the sidebar only hides what
// your role can't open.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Legacy } from "./legacy";
import { UiProvider, call, useLoad, ROLE_LABEL, type Me } from "./ui";
import { Account, Audit, Flags, Security, Team, TwoFactorSetup, TwoFactorVerify } from "./sections/security";
import { Ai, Analytics, Usage, Versions } from "./sections/insights";
import { Exports, Infra, Maintenance, SyncMonitor } from "./sections/ops";
import { Announcements, FeedbackView, Growth, Support } from "./sections/people";

type Item = { id: string; label: string; icon: string; perm?: string; group: string; legacy?: "overview" | "users" | "activity" | "syncs" | "logs" | "health"; sub?: string };
const NAV: Item[] = [
  { id: "overview", label: "Overview", icon: "◧", perm: "overview.read", group: "Dashboard", legacy: "overview", sub: "Live users, sign-ups and the latest activity" },
  { id: "analytics", label: "Analytics", icon: "↗", perm: "analytics.read", group: "Dashboard", sub: "Active people, growth, retention, revenue and conversion" },
  { id: "usage", label: "Product usage", icon: "▦", perm: "usage.read", group: "Dashboard", sub: "What people do in the Mac app, web app and extension" },
  { id: "ai", label: "AI", icon: "✦", perm: "ai.read", group: "Dashboard", sub: "Requests, latency, errors, tokens and estimated cost" },
  { id: "users", label: "People", icon: "◉", perm: "users.read", group: "Customers", legacy: "users", sub: "Search, gift plans and coins, ban, beta access" },
  { id: "activity", label: "Sign-ins", icon: "⇄", perm: "users.read", group: "Customers", legacy: "activity", sub: "Sign-ins and sign-outs, last 30 days" },
  { id: "support", label: "Support", icon: "✉", perm: "support.read", group: "Customers", sub: "Tickets, replies, internal notes and assignment" },
  { id: "feedback", label: "Feedback", icon: "☺", perm: "feedback.read", group: "Customers", sub: "Ideas, bug reports and ratings" },
  { id: "announcements", label: "Announcements", icon: "📣", perm: "announce.read", group: "Customers", sub: "In-app notifications to everyone, a plan or specific people" },
  { id: "growth", label: "Referrals & coupons", icon: "%", perm: "growth.read", group: "Customers", sub: "Invites, conversions, abuse flags and coupon codes" },
  { id: "flags", label: "Feature flags", icon: "⚑", perm: "flags.read", group: "Product", sub: "Remote config, gradual rollouts and kill switches" },
  { id: "versions", label: "App versions", icon: "⬡", perm: "versions.read", group: "Product", sub: "Versions in use, crashes, update failures and releases" },
  { id: "maintenance", label: "Maintenance", icon: "⚠", perm: "overview.read", group: "Product", sub: "Read-only or offline mode with a message" },
  { id: "infra", label: "Infrastructure", icon: "▤", perm: "infra.read", group: "Operations", sub: "API, database, cache, jobs, uptime and incidents" },
  { id: "syncmon", label: "Sync monitoring", icon: "⟳", perm: "syncs.read", group: "Operations", sub: "Success rates, failure reasons, duplicates and outages" },
  { id: "syncs", label: "Sync runs", icon: "≡", perm: "syncs.read", group: "Operations", legacy: "syncs", sub: "Every sync run, with retry" },
  { id: "health", label: "Platform health", icon: "♥", perm: "infra.read", group: "Operations", legacy: "health", sub: "Can Overlay reach each coding platform right now?" },
  { id: "exports", label: "Exports", icon: "⇩", perm: "export.run", group: "Operations", sub: "CSV, JSON and PDF exports" },
  { id: "team", label: "Team & roles", icon: "⚇", perm: "admins.manage", group: "Security", sub: "Who can open the console and what each role allows" },
  { id: "security", label: "Security", icon: "⛨", perm: "security.read", group: "Security", sub: "Suspicious sign-ins, 2FA policy and admin sessions" },
  { id: "audit", label: "Audit log", icon: "☰", perm: "audit.read", group: "Security", sub: "Every admin action, with before and after" },
  { id: "logs", label: "Sync errors", icon: "!", perm: "audit.read", group: "Security", legacy: "logs", sub: "Failed syncs and the older audit trail" },
  { id: "account", label: "My account", icon: "☻", group: "Security", sub: "Your role, permissions and two-factor authentication" },
];

type Gate = "loading" | "signin" | "denied" | "2fa" | "2fa-setup" | "offline" | "ok";

function readHash() { return typeof window === "undefined" ? "" : decodeURIComponent(location.hash.slice(1)); }

export default function ControlCentre() {
  return <Shell />;
}

function Shell() {
  const [gate, setGate] = useState<Gate>("loading");
  const [me, setMe] = useState<Me | null>(null);
  const [section, setSection] = useState("overview");
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [openUser, setOpenUser] = useState<string | null>(null);
  const [maint, setMaint] = useState<{ enabled: boolean; mode: string } | null>(null);
  const [search, setSearch] = useState("");

  const loadMe = useCallback(async () => {
    const r = await call<Me>("/me");
    if (r.status === 0) return setGate("offline");
    if (r.status === 401 && !r.data?.need2fa) return setGate("signin");
    if (r.status === 403) return setGate("denied");
    if (r.status !== 200 || !r.data) return setGate("offline");
    setMe(r.data);
    const tf = r.data.twoFactor;
    if (tf.required && !tf.enabled) return setGate("2fa-setup");
    if (tf.enabled && !tf.verified) return setGate("2fa");
    setGate("ok");
  }, []);

  useEffect(() => {
    loadMe();
    try {
      setCollapsed(localStorage.getItem("cc-collapsed") === "1");
    } catch { /* private mode */ }
    const onHash = () => { const h = readHash(); if (h) setSection(h.split("/")[0]); };
    onHash();
    addEventListener("hashchange", onHash);
    const on2fa = () => loadMe();
    addEventListener("adm:2fa", on2fa);
    return () => { removeEventListener("hashchange", onHash); removeEventListener("adm:2fa", on2fa); };
  }, [loadMe]);

  const loadMaint = useCallback(() => { call<{ maintenance: { enabled: boolean; mode: string } }>("/maintenance").then((r) => r.status === 200 && r.data && setMaint(r.data.maintenance)); }, []);
  useEffect(() => { if (gate === "ok") loadMaint(); }, [gate, loadMaint]);

  const nav = useMemo(() => NAV.filter((n) => !n.perm || me?.permissions.includes(n.perm)), [me]);
  const current = nav.find((n) => n.id === section) ?? nav[0];
  useEffect(() => { if (me && current && current.id !== section) setSection(current.id); }, [me, current, section]);

  const go = (id: string) => { setSection(id); setMobileNav(false); history.replaceState(null, "", `#${id}`); window.scrollTo({ top: 0 }); };

  // New-ticket alerts: tickets waiting on us show on Support and in the tab title; a ticket newer than the last one
  // this browser saw raises a desktop notification (once alerts are allowed). Polled every 30 s while open.
  const canSupport = gate === "ok" && !!me?.permissions.includes("support.read");
  const waiting = useLoad<{ open: number; newest: { number: number; subject: string } | null }>(canSupport ? "/support/waiting" : null, 30000);
  const [alerts, setAlerts] = useState<NotificationPermission | "unsupported">("unsupported");
  useEffect(() => { setAlerts(typeof Notification === "undefined" ? "unsupported" : Notification.permission); }, []);
  const newest = waiting.data?.newest;
  useEffect(() => {
    if (!newest) return;
    let seen = 0;
    try { seen = Number(localStorage.getItem("cc-seen-ticket") || 0); localStorage.setItem("cc-seen-ticket", String(newest.number)); } catch { /* private mode */ }
    if (!seen || newest.number <= seen || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const n = new Notification(`New support ticket #${newest.number}`, { body: newest.subject, tag: `ticket-${newest.number}` });
    n.onclick = () => { window.focus(); setSection("support"); history.replaceState(null, "", "#support"); n.close(); };
  }, [newest]);
  const open = waiting.data?.open ?? 0;
  useEffect(() => { document.title = `${open ? `(${open}) ` : ""}${document.title.replace(/^\(\d+\) /, "")}`; }, [open]);
  const onUser = useCallback((id: string) => setOpenUser(id), []);
  const toggleCollapse = () => { setCollapsed(!collapsed); try { localStorage.setItem("cc-collapsed", collapsed ? "0" : "1"); } catch { /* */ } };

  const loginHref = typeof window !== "undefined" && location.hostname.startsWith("admin.")
    ? `https://${location.hostname.replace(/^admin\./, "")}/login?next=${encodeURIComponent(location.href)}`
    : `/login?next=${encodeURIComponent("/admin")}`;

  const groups = [...new Set(nav.map((n) => n.group))];
  const filtered = search ? nav.filter((n) => (n.label + " " + (n.sub ?? "")).toLowerCase().includes(search.toLowerCase())) : null;

  let body: ReactNode = null;
  if (gate !== "ok") {
    body = (
      <div className="cc-gate">
        <div className="c-card cc-gate-card">
          <img src="/overlay-icon.png" alt="" width={40} height={40} />
          {gate === "loading" && <><h1>Overlay control centre</h1><p className="c-muted">Checking your access…</p></>}
          {gate === "offline" && <><h1>Can’t reach the server</h1><p className="c-muted">Check your connection and try again.</p><button className="c-btn" onClick={loadMe}>Try again</button></>}
          {gate === "signin" && <><h1>Sign in to continue</h1><p className="c-muted">The control centre is for the Overlay team.</p><a className="c-btn" href={loginHref}>Sign in with your Overlay account</a></>}
          {gate === "denied" && <><h1>No access</h1><p className="c-muted">This account isn’t on the Overlay team. Ask an owner to add you under Team &amp; roles.</p><a className="c-btn ghost" href={loginHref}>Use another account</a></>}
          {gate === "2fa" && <><h1>Two-factor check</h1><p className="c-muted">Signed in as {me?.email}. Enter the code from your authenticator app.</p><TwoFactorVerify onDone={loadMe} /></>}
          {gate === "2fa-setup" && <><h1>Set up two-factor</h1><p className="c-muted">The team requires two-factor authentication for the control centre.</p><TwoFactorSetup onDone={loadMe} /></>}
        </div>
      </div>
    );
  } else if (me && current) {
    const S = current.id;
    body = (
      <>
        {S === "analytics" && <Analytics />}
        {S === "usage" && <Usage />}
        {S === "ai" && <Ai />}
        {S === "support" && <Support me={me} onUser={onUser} />}
        {S === "feedback" && <FeedbackView me={me} onUser={onUser} />}
        {S === "announcements" && <Announcements me={me} />}
        {S === "growth" && <Growth me={me} onUser={onUser} />}
        {S === "flags" && <Flags me={me} />}
        {S === "versions" && <Versions me={me} />}
        {S === "maintenance" && <Maintenance me={me} onChange={loadMaint} />}
        {S === "infra" && <Infra me={me} />}
        {S === "syncmon" && <SyncMonitor me={me} onUser={onUser} />}
        {S === "exports" && <Exports />}
        {S === "team" && <Team me={me} />}
        {S === "security" && <Security me={me} />}
        {S === "audit" && <Audit onUser={onUser} />}
        {S === "account" && <Account me={me} reloadMe={loadMe} />}
        <Legacy tab={current.legacy ?? "none"} perms={me.permissions} openUserId={openUser} onOpened={() => setOpenUser(null)} />
      </>
    );
  }

  return (
    <div className={`cc ${collapsed ? "collapsed" : ""} ${gate !== "ok" ? "gated" : ""}`}>
      <UiProvider>
      {gate === "ok" && me && (
        <>
          <aside className={`cc-side ${mobileNav ? "open" : ""}`} aria-label="Sections">
            <div className="cc-brand">
              <img src="/overlay-icon.png" alt="" width={26} height={26} />
              <span className="cc-hide">Overlay <em>control</em></span>
              <button className="cc-collapse" onClick={toggleCollapse} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand" : "Collapse"}>{collapsed ? "»" : "«"}</button>
            </div>
            <div className="cc-search cc-hide"><input className="c-input sm" placeholder="Jump to…  ( / )" value={search} onChange={(e) => setSearch(e.target.value)} id="cc-jump"
              onKeyDown={(e) => { if (e.key === "Enter" && filtered?.[0]) { go(filtered[0].id); setSearch(""); } if (e.key === "Escape") setSearch(""); }} /></div>
            <nav>
              {(filtered ? [""] : groups).map((g) => (
                <div key={g || "results"} className="cc-group">
                  {g && <p className="cc-hide">{g}</p>}
                  {(filtered ?? nav.filter((n) => n.group === g)).map((n) => (
                    <button key={n.id} className="cc-link" aria-current={n.id === current?.id ? "page" : undefined} onClick={() => { go(n.id); setSearch(""); }} title={n.label}>
                      <i aria-hidden="true">{n.icon}</i><span className="cc-hide">{n.label}</span>
                      {n.id === "support" && open > 0 && <b className="cc-badge" aria-label={`${open} waiting`}>{open}</b>}
                    </button>
                  ))}
                </div>
              ))}
            </nav>
            <div className="cc-me">
              <div className="cc-hide cc-who"><b>{me.email}</b><small>{ROLE_LABEL[me.role] ?? me.role}{me.twoFactor.enabled ? " · 2FA on" : ""}</small></div>
            </div>
          </aside>
          {mobileNav && <div className="cc-scrim" onClick={() => setMobileNav(false)} />}
        </>
      )}
      <div className="cc-main">
        {gate === "ok" && current && (
          <header className="cc-top">
            <button className="cc-burger" onClick={() => setMobileNav(true)} aria-label="Open menu">☰</button>
            <div><h1>{current.label}</h1>{current.sub && <p>{current.sub}</p>}</div>
            <span className="c-grow" />
            {canSupport && alerts === "default" && <button className="c-pill cc-nudge" onClick={async () => setAlerts(await Notification.requestPermission())}>🔔 Alert me about new tickets</button>}
            {me && !me.twoFactor.enabled && <button className="c-pill warn cc-nudge" onClick={() => go("account")}>▲ Turn on 2FA</button>}
          </header>
        )}
        {maint?.enabled && gate === "ok" && (
          <div className="cc-banner" role="status">⚠ Maintenance mode is on ({maint.mode === "full" ? "offline" : "read-only"}) for everyone but the team. <button className="c-link" onClick={() => go("maintenance")}>Manage</button></div>
        )}
        <div className="cc-content">{body}</div>
      </div>
      <KeyNav onSlash={() => document.getElementById("cc-jump")?.focus()} />
      </UiProvider>
      <style>{CSS}</style>
    </div>
  );
}

function KeyNav({ onSlash }: { onSlash: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !/input|textarea|select/i.test(t.tagName) && !t.isContentEditable) { e.preventDefault(); onSlash(); }
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onSlash]);
  return null;
}

const CSS = `
/* Light only, like the rest of overlayai.dev. */
.cc {
  --border: var(--line); --border-2: var(--line-2); --paper: var(--bg); --brand: var(--accent);
  --bg: #F6F7F9; --side: #FFFFFF; --card: #FFFFFF; --raised: #F0F2F5; --hover: #EBEEF3; --line: #E3E6EC; --line-2: #D3D8E0;
  --ink: #12151C; --ink-2: #3A4150; --muted: #5B6170; --faint: #808797; --accent: #2B45D4; --on-accent: #fff;
  --s1: #257de0; --s2: #f47230; --s3: #00b894; --s4: #f2a600; --s5: #ee7fac; --s6: #008a17; --s7: #6a4ce2; --s8: #ec4647; --neutral: #C5CAD3;
  --good: #137A49; --good-bg: #E3F3EA; --warn: #93520B; --warn-bg: #FEF4E6; --bad: #B42318; --bad-bg: #FDECEA; --info: #1D2F9C; --info-bg: #E8EBFB;
  color-scheme: light;
}
.cc { min-height: 100dvh; background: var(--bg); color: var(--ink); display: grid; grid-template-columns: 232px minmax(0, 1fr); font: 14px/1.45 var(--font-sans, system-ui); }
.cc.collapsed { grid-template-columns: 60px minmax(0, 1fr); }
.cc.gated { grid-template-columns: 1fr; }
.cc *, .cc *::before, .cc *::after { box-sizing: border-box; }
.cc h1, .cc h2, .cc h3 { color: var(--ink); }
.cc a:not([class]) { color: var(--accent); }

.cc-side { position: sticky; top: 0; height: 100dvh; background: var(--side); border-right: 1px solid var(--line); display: flex; flex-direction: column; overflow: hidden; z-index: 30; }
.cc-brand { display: flex; align-items: center; gap: 10px; padding: 16px 14px 12px; font: 700 15px var(--font-display, inherit); white-space: nowrap; }
.cc-brand img { border-radius: 7px; flex: none; } .cc-brand em { font-style: normal; color: var(--accent); font-weight: 600; }
.cc-collapse { margin-left: auto; border: 0; background: transparent; color: var(--muted); cursor: pointer; font-size: 16px; padding: 4px 6px; border-radius: 6px; }
.cc-collapse:hover { background: var(--hover); color: var(--ink); }
.cc.collapsed .cc-hide { display: none; } .cc.collapsed .cc-brand { flex-direction: column; gap: 6px; } .cc.collapsed .cc-collapse { margin: 0; }
.cc-search { padding: 0 12px 8px; }
.cc-side nav { flex: 1; overflow-y: auto; padding: 4px 8px 12px; scrollbar-width: thin; }
.cc-group { margin-bottom: 10px; } .cc-group p { margin: 10px 10px 4px; font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--faint); }
.cc-link { display: flex; align-items: center; gap: 10px; width: 100%; border: 0; background: transparent; color: var(--ink-2); padding: 7px 10px; border-radius: 8px; font: 500 13.5px inherit; cursor: pointer; text-align: left; white-space: nowrap; }
.cc-badge { margin-left: auto; min-width: 18px; padding: 0 6px; border-radius: 9px; background: #d93025; color: #fff; font: 700 11px/18px inherit; text-align: center; }
.cc-link i { font-style: normal; width: 18px; text-align: center; color: var(--muted); flex: none; }
.cc-link:hover { background: var(--hover); color: var(--ink); }
.cc-link[aria-current="page"] { background: var(--raised); color: var(--ink); box-shadow: inset 2px 0 0 var(--accent); } .cc-link[aria-current="page"] i { color: var(--accent); }
.cc.collapsed .cc-link { justify-content: center; padding: 9px 0; }
.cc-me { border-top: 1px solid var(--line); padding: 8px; } .cc-who { padding: 6px 10px; display: grid; } .cc-who b { font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; } .cc-who small { color: var(--muted); }

.cc-main { min-width: 0; }
.cc-top { position: sticky; top: 0; z-index: 10; display: flex; align-items: center; gap: 14px; padding: 16px clamp(16px, 3vw, 32px); background: color-mix(in oklab, var(--bg) 88%, transparent); backdrop-filter: blur(10px); border-bottom: 1px solid var(--line); }
.cc-top h1 { margin: 0; font: 700 20px/1.2 var(--font-display, inherit); letter-spacing: -.01em; } .cc-top p { margin: 2px 0 0; color: var(--muted); font-size: 13px; }
.cc-burger { display: none; border: 1px solid var(--line-2); background: var(--card); color: var(--ink); border-radius: 8px; width: 36px; height: 36px; cursor: pointer; }
.cc-nudge { cursor: pointer; border: 0; text-transform: none; }
.cc-banner { margin: 12px clamp(16px, 3vw, 32px) 0; padding: 10px 14px; border-radius: 10px; background: var(--warn-bg); color: var(--warn); font-weight: 600; }
.cc-content { padding: 20px clamp(16px, 3vw, 32px) 64px; display: grid; gap: 16px; max-width: 1560px; }
.cc-gate { min-height: 100dvh; display: grid; place-items: center; padding: 16px; }
.cc-gate-card { width: min(440px, 100%); text-align: center; display: grid; gap: 10px; justify-items: center; padding: 32px 28px; }
.cc-gate-card h1 { margin: 6px 0 0; font: 700 22px var(--font-display, inherit); } .cc-gate-card p { margin: 0; }
.cc-gate-card .c-stack, .cc-gate-card form { width: 100%; text-align: left; }
.cc-scrim { display: none; }

/* components */
.c-card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 18px 20px; min-width: 0; position: relative; }
.c-card.nopad > .c-table-wrap { margin: 0 -20px -18px; } .c-card.nopad .c-table th:first-child, .c-card.nopad .c-table td:first-child { padding-left: 20px; }
.c-card-h { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.c-card-h h2 { margin: 0; font: 650 15px/1.3 var(--font-sans, inherit); } .c-card-h p { margin: 3px 0 0; color: var(--muted); font-size: 12.5px; max-width: 70ch; }
.c-h3 { margin: 18px 0 8px; font-size: 13px; color: var(--ink-2); }
.c-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
.c-card .c-stats { margin-bottom: 14px; }
.c-stat { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 13px 15px; display: grid; gap: 3px; min-width: 0; }
.c-card .c-stat { background: var(--raised); border: 0; }
.c-stat > span { color: var(--muted); font-size: 12px; font-weight: 600; }
.c-stat > b { font: 700 24px/1.15 var(--font-display, inherit); letter-spacing: -.01em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink); }
.c-stat > small { color: var(--faint); font-size: 12px; } .c-stat i { font-style: normal; font-weight: 700; margin-right: 4px; } .c-stat i.up { color: var(--good); } .c-stat i.down { color: var(--bad); }
.c-stat.good > b { color: var(--good); } .c-stat.bad > b { color: var(--bad); } .c-stat.warn > b { color: var(--warn); }
.c-grid { display: grid; gap: 16px; } .c-grid.g2 { grid-template-columns: repeat(2, minmax(0, 1fr)); } .c-grid.g3 { grid-template-columns: repeat(3, minmax(0, 1fr)); } .c-grid.g2-1 { grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); }
.c-toolbar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.c-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; } .c-row.end { justify-content: flex-end; } .c-row.start { justify-content: flex-start; }
.c-grow { flex: 1; }
.c-stack { display: grid; gap: 12px; }
.c-muted { color: var(--muted); } .c-block { display: block; } .c-bad { color: var(--bad); font-weight: 600; } .c-err { color: var(--bad); margin: 0; font-weight: 600; }
.c-mono, .cc code { font-family: var(--font-mono, ui-monospace); font-size: 12px; } .cc code { background: var(--raised); padding: 1px 5px; border-radius: 4px; color: var(--ink-2); }
.c-key { color: var(--ink) !important; font-weight: 600; }
.c-clip { display: inline-block; max-width: 42ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: bottom; }
.c-foot { margin: 12px 0 0; font-size: 12.5px; }
.c-big { font: 700 32px var(--font-display, inherit); margin: 0 0 10px; }
.c-pre { margin: 0; white-space: pre-wrap; font: 12px var(--font-mono, monospace); color: var(--ink-2); } .c-pre-wrap { white-space: pre-wrap; }
.c-link { border: 0; background: none; padding: 0; font: inherit; color: var(--accent); cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.c-plain { border: 0; background: none; padding: 0; font: inherit; color: inherit; cursor: pointer; text-align: left; }

.c-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 14px; border: 1px solid transparent; border-radius: 8px; background: var(--accent); color: var(--on-accent); font: 600 13px inherit; cursor: pointer; white-space: nowrap; text-decoration: none; }
.c-btn:hover { filter: brightness(1.08); } .c-btn:disabled { opacity: .45; cursor: default; filter: none; }
.c-btn.ghost { background: transparent; border-color: var(--line-2); color: var(--ink); } .c-btn.ghost:hover { background: var(--hover); }
.c-btn.danger { background: transparent; border-color: color-mix(in oklab, var(--bad) 50%, transparent); color: var(--bad); } .c-btn.danger:hover { background: var(--bad-bg); }
.c-btn.sm { padding: 4px 10px; font-size: 12px; }
.c-input { width: 100%; background: var(--bg); border: 1px solid var(--line-2); color: var(--ink); border-radius: 8px; padding: 8px 10px; font: 13.5px inherit; }
.c-input:focus { outline: 2px solid color-mix(in oklab, var(--accent) 55%, transparent); outline-offset: 0; border-color: var(--accent); }
.c-input.sm { width: auto; min-width: 180px; padding: 5px 9px; font-size: 12.5px; } select.c-input.sm { min-width: 0; }
.c-input.otp { font: 600 20px var(--font-mono, monospace); letter-spacing: .25em; max-width: 220px; }
.c-input:disabled { opacity: .6; }
.c-field { display: grid; gap: 5px; } .c-field > span { font-size: 12px; font-weight: 600; color: var(--ink-2); } .c-field > small { color: var(--faint); font-size: 11.5px; }
.c-form { display: grid; gap: 12px; padding: 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--raised); margin-bottom: 14px; }
.c-form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; } .c-form-grid.four { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
.c-checks { display: flex; gap: 6px 14px; flex-wrap: wrap; padding: 4px 0; } .c-checks label, .c-check { display: inline-flex; gap: 6px; align-items: center; font-size: 13px; color: var(--ink-2); cursor: pointer; }
.c-switch { display: flex; gap: 10px; align-items: center; cursor: pointer; font-weight: 600; } .c-switch input { width: 18px; height: 18px; accent-color: var(--accent); }
.cc input[type="range"] { accent-color: var(--accent); width: 100%; }
.c-file { position: relative; overflow: hidden; } .c-file input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.c-steps { margin: 0; padding-left: 18px; display: grid; gap: 10px; color: var(--ink-2); } .c-code { display: block; margin: 8px 0 4px; padding: 10px !important; font-size: 15px !important; letter-spacing: .08em; word-break: break-all; }
.c-perms { display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; }

.c-pill { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; font-weight: 650; padding: 2px 8px; border-radius: 99px; background: var(--raised); color: var(--ink-2); text-transform: capitalize; white-space: nowrap; }
.c-pill i { font-style: normal; font-size: 8px; }
.c-pill.good { background: var(--good-bg); color: var(--good); } .c-pill.bad { background: var(--bad-bg); color: var(--bad); }
.c-pill.warn { background: var(--warn-bg); color: var(--warn); } .c-pill.info { background: var(--info-bg); color: var(--info); }
.c-chips { display: inline-flex; gap: 2px; padding: 3px; background: var(--raised); border-radius: 9px; flex-wrap: wrap; }
.c-chips button { border: 0; background: transparent; color: var(--muted); padding: 5px 10px; border-radius: 7px; font: 600 12.5px inherit; cursor: pointer; }
.c-chips button:hover { color: var(--ink); } .c-chips button[aria-pressed="true"] { background: var(--card); color: var(--ink); box-shadow: 0 1px 2px rgba(0,0,0,.25); }
.c-filters { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }

.c-table-wrap { overflow-x: auto; }
.c-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.c-table th { text-align: left; font-size: 11.5px; font-weight: 650; color: var(--muted); padding: 8px 10px; border-bottom: 1px solid var(--line); white-space: nowrap; text-transform: uppercase; letter-spacing: .03em; }
.c-table td { padding: 9px 10px; border-bottom: 1px solid var(--line); vertical-align: middle; }
.c-table tr:last-child td { border-bottom: 0; }
.c-table tr.click { cursor: pointer; } .c-table tr.click:hover td { background: var(--hover); }
.c-table .num { text-align: right; font-variant-numeric: tabular-nums; }
.c-subrow td { background: var(--raised); }
.c-matrix td:not(:first-child), .c-matrix th:not(:first-child) { text-align: center; color: var(--good); }
.c-cohort td { font-variant-numeric: tabular-nums; } .c-heatcell { text-align: center; color: var(--ink); font-weight: 600; }
.c-pager { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin: 12px 0 0; font-size: 12.5px; }
.c-who { display: flex; align-items: center; gap: 9px; min-width: 0; }
.c-who img, .c-who > span { width: 28px; height: 28px; border-radius: 50%; flex: none; object-fit: cover; }
.c-who > span { display: grid; place-items: center; background: var(--info-bg); color: var(--info); font-weight: 700; font-size: 12px; }
.c-who div { display: grid; min-width: 0; } .c-who b { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .c-who small { color: var(--muted); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.c-dl { display: grid; grid-template-columns: auto 1fr; gap: 7px 16px; margin: 0; } .c-dl dt { color: var(--muted); } .c-dl dd { margin: 0; text-align: right; font-weight: 600; }
.c-list { list-style: none; margin: 0; padding: 0; } .c-list li { padding: 7px 0; border-bottom: 1px solid var(--line); font-size: 13px; } .c-list li:last-child { border: 0; }
.c-timeline { list-style: none; margin: 0; padding: 0 0 0 14px; border-left: 2px solid var(--line); display: grid; gap: 12px; } .c-notes { margin: 4px 0 0; white-space: pre-wrap; color: var(--ink-2); font-size: 12.5px; }
.c-meter { display: flex; align-items: center; gap: 8px; min-width: 110px; } .c-meter i { display: block; height: 6px; border-radius: 3px; background: var(--s1); } .c-meter span { font-size: 12px; color: var(--muted); }
.c-exports { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 10px; }
.c-export { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--raised); }

.c-empty { display: grid; justify-items: center; gap: 4px; padding: 28px 12px; text-align: center; color: var(--muted); }
.c-empty > span { font-size: 22px; opacity: .6; } .c-empty b { color: var(--ink-2); font-weight: 600; } .c-empty p { margin: 0; max-width: 52ch; font-size: 12.5px; }
.c-errbox { padding: 16px; border-radius: 10px; background: var(--bad-bg); color: var(--bad); display: grid; gap: 6px; justify-items: start; } .c-errbox p { margin: 0; color: var(--ink-2); }
.c-skel { border-radius: 10px; background: linear-gradient(90deg, var(--raised) 0%, var(--hover) 50%, var(--raised) 100%); background-size: 200% 100%; animation: c-shim 1.2s linear infinite; }
.c-skel-rows { display: grid; gap: 8px; }
@keyframes c-shim { to { background-position: -200% 0; } }

/* charts */
.c-chart { position: relative; min-width: 0; }
.c-chart svg { display: block; overflow: visible; }
.c-grid-l { stroke: var(--line); stroke-width: 1; } .c-axis { fill: var(--faint); color: var(--faint); font-size: 10.5px; font-variant-numeric: tabular-nums; }
.c-cross { stroke: var(--ink-2); stroke-width: 1; stroke-dasharray: 3 3; }
.c-tip { position: absolute; z-index: 5; pointer-events: none; background: var(--raised); border: 1px solid var(--line-2); border-radius: 8px; padding: 8px 10px; font-size: 12px; min-width: 150px; box-shadow: 0 8px 24px rgba(0,0,0,.35); }
.c-tip b { display: block; margin-bottom: 4px; } .c-tip div { display: flex; align-items: center; gap: 6px; color: var(--ink-2); } .c-tip div span { margin-left: auto; color: var(--ink); font-weight: 600; font-variant-numeric: tabular-nums; }
.c-tip i { width: 8px; height: 8px; border-radius: 2px; display: inline-block; }
.c-tip.mini { bottom: calc(100% + 6px); left: 50%; transform: translateX(-50%); white-space: nowrap; }
.c-legend { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-bottom: 8px; font-size: 12px; color: var(--ink-2); }
.c-legend span { display: inline-flex; align-items: center; gap: 6px; } .c-legend i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; } .c-legend small { color: var(--muted); }
.c-bars { display: flex; align-items: flex-end; gap: 2px; position: relative; padding-top: 14px; }
.c-bars-max { position: absolute; top: 0; left: 0; }
.c-bar { flex: 1; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: stretch; gap: 4px; position: relative; min-width: 0; outline: none; }
.c-bar-col { display: flex; flex-direction: column-reverse; gap: 2px; min-height: 2px; }
.c-bar-col i { display: block; min-height: 2px; } .c-bar-col i:last-child { border-radius: 4px 4px 0 0; }
.c-bar:hover .c-bar-col, .c-bar:focus .c-bar-col { filter: brightness(1.2); }
.c-bar small { text-align: center; height: 14px; overflow: visible; white-space: nowrap; }
.c-barlist { list-style: none; margin: 0; padding: 0; display: grid; gap: 7px; }
.c-barlist li { display: grid; grid-template-columns: minmax(90px, 1.2fr) minmax(60px, 2fr) auto; align-items: center; gap: 10px; font-size: 12.5px; }
.c-bl-l { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .c-bl-l small { color: var(--muted); }
.c-bl-b { height: 8px; background: var(--raised); border-radius: 4px; overflow: hidden; } .c-bl-b i { display: block; height: 100%; border-radius: 4px; }
.c-barlist b { font-variant-numeric: tabular-nums; font-weight: 600; text-align: right; min-width: 3ch; }
.c-split-bar { display: flex; gap: 2px; height: 12px; border-radius: 6px; overflow: hidden; margin-bottom: 10px; } .c-split-bar i { display: block; min-width: 3px; }
.c-heat-grid { display: grid; grid-template-columns: 30px repeat(24, minmax(0, 1fr)); gap: 2px; align-items: center; }
.c-heat-grid i { aspect-ratio: 1; border-radius: 3px; min-height: 8px; } .c-heat-grid i:hover { outline: 2px solid var(--ink); }
.c-heat-cap { margin: 8px 0 0; font-size: 12px; }
.c-uptime { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 10px; }
.c-up { padding: 12px; border: 1px solid var(--line); border-radius: 10px; display: grid; gap: 8px; } .c-up.down { border-color: color-mix(in oklab, var(--bad) 60%, transparent); }
.c-up .c-row { justify-content: space-between; }
.c-up-bars { display: flex; gap: 2px; height: 22px; } .c-up-bars i { flex: 1; border-radius: 2px; background: var(--good); } .c-up-bars i.part { background: var(--warn); } .c-up-bars i.bad { background: var(--bad); }
.c-diff { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; } .c-diff small { display: block; color: var(--muted); }
.c-difft { width: 100%; border-collapse: collapse; font: 12px var(--font-mono, monospace); } .c-difft th { text-align: left; color: var(--muted); padding: 4px 8px; }
.c-difft td { padding: 4px 8px; border-top: 1px solid var(--line); word-break: break-all; } .c-difft .was { color: var(--bad); } .c-difft .now { color: var(--good); }

/* ticket */
.c-ticket { display: grid; gap: 14px; } .c-ticket h2 { margin: 0; font-size: 18px; } .c-ticket > p { margin: 0; }
.c-thread { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.c-thread li { padding: 12px 14px; border-radius: 10px; border: 1px solid var(--line); background: var(--raised); }
.c-thread li.staff { border-color: color-mix(in oklab, var(--accent) 40%, transparent); } .c-thread li.note { background: var(--warn-bg); border-color: color-mix(in oklab, var(--warn) 40%, transparent); }
.c-thread header { display: flex; gap: 8px; align-items: center; font-size: 12.5px; } .c-thread time { margin-left: auto; color: var(--muted); font-size: 12px; }
.c-thread p { margin: 6px 0 0; white-space: pre-wrap; }
.c-reply { border-top: 1px solid var(--line); padding-top: 14px; }

/* drawer, modal, toasts */
.c-drawer { position: fixed; inset: 0; background: rgba(0,0,0,.5); display: flex; justify-content: flex-end; z-index: 60; }
.c-drawer aside { width: min(560px, 100%); height: 100%; overflow-y: auto; background: var(--card); border-left: 1px solid var(--line); padding: 24px; position: relative; animation: c-slide .18s ease-out; }
.c-drawer aside.wide { width: min(760px, 100%); }
@keyframes c-slide { from { transform: translateX(24px); opacity: 0; } }
.c-x { position: absolute; top: 14px; right: 14px; border: 0; background: var(--raised); color: var(--ink); width: 32px; height: 32px; border-radius: 50%; cursor: pointer; }
.c-modal { position: fixed; inset: 0; z-index: 90; background: rgba(0,0,0,.55); display: grid; place-items: center; padding: 16px; }
.c-modal-box { width: min(460px, 100%); background: var(--card); border: 1px solid var(--line-2); border-radius: 14px; padding: 20px; display: grid; gap: 14px; box-shadow: 0 24px 60px rgba(0,0,0,.5); }
.c-modal-box h3 { margin: 0; font-size: 16px; }
.c-toasts { position: fixed; bottom: 18px; right: 18px; z-index: 100; display: grid; gap: 8px; }
.c-toast { background: var(--raised); color: var(--ink); border: 1px solid var(--line-2); border-left: 3px solid var(--good); padding: 10px 14px; border-radius: 10px; font-weight: 600; box-shadow: 0 10px 30px rgba(0,0,0,.4); max-width: 380px; }
.c-toast.bad { border-left-color: var(--bad); }

/* the original panels inside the shell */
.cc .adm-card { border-radius: 12px; }
.cc .adm-search, .cc .adm-drawer input, .cc .adm-drawer select { background: var(--bg); color: var(--ink); border: 1px solid var(--line-2); }
.cc .adm-drawer aside { border-left: 1px solid var(--line); }
.cc .adm-bar i { background: var(--s1); }

@media (max-width: 1100px) { .c-grid.g2, .c-grid.g3, .c-grid.g2-1 { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 820px) {
  .cc, .cc.collapsed { grid-template-columns: minmax(0, 1fr); }
  .cc-side { position: fixed; left: 0; top: 0; width: 260px; transform: translateX(-100%); transition: transform .2s; }
  .cc-side.open { transform: none; box-shadow: 0 0 40px rgba(0,0,0,.6); }
  .cc.collapsed .cc-hide { display: initial; } .cc.collapsed .cc-link { justify-content: flex-start; padding: 7px 10px; }
  .cc-collapse { display: none; }
  .cc-scrim { display: block; position: fixed; inset: 0; z-index: 25; background: rgba(0,0,0,.45); }
  .cc-burger { display: inline-grid; place-items: center; }
  .cc-top { padding: 12px 16px; } .cc-top p { display: none; }
  .cc-content { padding: 16px 16px 48px; }
  .c-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .c-card { padding: 14px; }
  .c-clip { max-width: 22ch; }
  .c-barlist li { grid-template-columns: minmax(70px, 1fr) minmax(40px, 1fr) auto; }
}
@media (prefers-reduced-motion: reduce) { .c-skel, .c-drawer aside, .cc-side { animation: none; transition: none; } }
`;
