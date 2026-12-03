"use client";

// admin.overlayai.dev: the owner console. Who signed up, who is active, every sign-in and sign-out, and each
// person's devices and platforms. The server allows only the owner accounts (ADMIN_EMAILS); this page just shows
// what it returns.
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";

const API = "/api/admin";

type Overview = {
  users: number; newDay: number; newWeek: number; activeNow: number; activeDay: number; signInsDay: number; signOutsDay: number;
  providers: { google: number; github: number }; platforms: Record<string, number>; signupsPerDay: { day: string; count: number }[];
};
type Row = {
  id: string; handle: string; displayName: string | null; email: string | null; avatarUrl: string | null; plan: string; coins: number;
  createdAt: string; lastSeenAt: string | null; providers: string[]; connections: { platform: string; username: string }[]; sessions: number;
};
type Session = { id: string; createdAt: string; revokedAt: string | null; expiresAt: string; device: string; ip: string | null };
type Detail = Omit<Row, "connections"> & {
  role: string; rating: number; githubLogin: string | null; oauthIdentities: { provider: string }[];
  connections: { platform: string; username: string; solvedCount: number; verified: boolean; createdAt: string; lastSyncedAt: string | null }[];
  authSessions: Session[]; _count: { followers: number; following: number; notifications: number };
};
type Event = { kind: "sign-in" | "sign-out"; at: string; device: string; ip: string | null; user: { id: string; handle: string; displayName: string | null; email: string | null } };

const fmt = (s?: string | null) => (s ? new Date(s).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");
function ago(s?: string | null) {
  if (!s) return "never";
  const m = Math.round((Date.now() - +new Date(s)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
const PLAT: Record<string, string> = { leetcode: "LeetCode", codeforces: "Codeforces", codechef: "CodeChef", hackerrank: "HackerRank" };

async function get<T>(path: string): Promise<{ status: number; data?: T }> {
  const call = () => fetch(API + path, { credentials: "include", cache: "no-store" });
  let r = await call();
  // The access cookie is short-lived; renew it from the (shared) refresh cookie once, then retry.
  if (r.status === 401) {
    const ok = await fetch("/api/auth/refresh", { method: "POST", credentials: "include" }).then((x) => x.ok, () => false);
    if (ok) r = await call();
  }
  return { status: r.status, data: r.ok ? await r.json() : undefined };
}

export default function Admin() {
  const [state, setState] = useState<"loading" | "signin" | "denied" | "ok">("loading");
  const [tab, setTab] = useState<"overview" | "users" | "activity">("overview");
  const [ov, setOv] = useState<Overview | null>(null);
  const [users, setUsers] = useState<Row[] | null>(null);
  const [events, setEvents] = useState<Event[] | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Detail | null>(null);

  const load = useCallback(async () => {
    const o = await get<Overview>("/overview");
    if (o.status === 401) return setState("signin");
    if (o.status === 403) return setState("denied");
    if (o.data) { setOv(o.data); setState("ok"); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);
  useEffect(() => {
    if (state !== "ok") return;
    if (tab === "users") get<{ users: Row[] }>(`/users?q=${encodeURIComponent(q)}`).then((r) => r.data && setUsers(r.data.users));
    if (tab === "activity") get<{ events: Event[] }>("/activity").then((r) => r.data && setEvents(r.data.events));
  }, [state, tab, q]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open]);

  const openUser = async (id: string) => {
    const r = await get<{ user: Detail }>(`/users/${id}`);
    if (r.data) setOpen(r.data.user);
  };

  const max = useMemo(() => Math.max(1, ...(ov?.signupsPerDay.map((d) => d.count) ?? [1])), [ov]);
  const loginHref = typeof window !== "undefined" && location.hostname.startsWith("admin.")
    ? `https://${location.hostname.replace(/^admin\./, "")}/login?next=${encodeURIComponent(location.href)}`
    : `/login?next=${encodeURIComponent("/admin")}`;

  return (
    <div className="adm">
      <header className="adm-top">
        <a className="adm-brand" href="/"><img src="/overlay-icon.png" alt="" width={28} height={28} />Overlay <span>admin</span></a>
        {state === "ok" && (
          <nav className="adm-tabs" role="tablist">
            {(["overview", "users", "activity"] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>
            ))}
          </nav>
        )}
      </header>

      <main className="adm-main">
        {state === "loading" && <p className="adm-muted">Loading…</p>}
        {state === "signin" && (
          <div className="adm-card adm-gate"><h1>Sign in to continue</h1><p>The admin console is for the Overlay owner accounts.</p><a className="adm-btn" href={loginHref}>Sign in with your Overlay account</a></div>
        )}
        {state === "denied" && (
          <div className="adm-card adm-gate"><h1>No access</h1><p>This account isn&apos;t an owner account. Sign in with an owner account to use the admin console.</p><a className="adm-btn" href={loginHref}>Use another account</a></div>
        )}

        {state === "ok" && tab === "overview" && ov && (
          <>
            <section className="adm-stats">
              {[
                ["People", ov.users, `${ov.newWeek} new this week`],
                ["New today", ov.newDay, "sign-ups in 24 h"],
                ["Online now", ov.activeNow, "active in the last 5 min"],
                ["Active today", ov.activeDay, "seen in 24 h"],
                ["Sign-ins", ov.signInsDay, "in the last 24 h"],
                ["Sign-outs", ov.signOutsDay, "in the last 24 h"],
              ].map(([k, v, s]) => (
                <div className="adm-stat" key={String(k)}><span>{k}</span><b>{Number(v).toLocaleString()}</b><small>{s}</small></div>
              ))}
            </section>
            <div className="adm-grid">
              <section className="adm-card">
                <h2>Sign-ups, last 14 days</h2>
                <div className="adm-bars" role="img" aria-label={`Sign-ups per day: ${ov.signupsPerDay.map((d) => `${d.day} ${d.count}`).join(", ")}`}>
                  {ov.signupsPerDay.map((d) => (
                    <div className="adm-bar" key={d.day} title={`${new Date(d.day).toLocaleDateString(undefined, { month: "short", day: "numeric" })}: ${d.count}`}>
                      <i style={{ height: `${(d.count / max) * 100}%` }} />
                      <span>{new Date(d.day).getDate()}</span>
                    </div>
                  ))}
                </div>
              </section>
              <section className="adm-card">
                <h2>How people sign in</h2>
                <dl className="adm-dl"><dt>Google</dt><dd>{ov.providers.google}</dd><dt>GitHub</dt><dd>{ov.providers.github}</dd></dl>
                <h2 style={{ marginTop: 18 }}>Connected platforms</h2>
                <dl className="adm-dl">
                  {Object.keys(PLAT).map((p) => (<Fragment key={p}><dt>{PLAT[p]}</dt><dd>{ov.platforms[p] ?? 0}</dd></Fragment>))}
                </dl>
              </section>
            </div>
          </>
        )}

        {state === "ok" && tab === "users" && (
          <section className="adm-card">
            <div className="adm-head"><h2>People</h2><input className="adm-search" placeholder="Search name, email or handle" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            {!users ? <p className="adm-muted">Loading…</p> : users.length === 0 ? <p className="adm-muted">No one matches.</p> : (
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead><tr><th>Person</th><th>Joined</th><th>Last seen</th><th>Signs in with</th><th>Platforms</th><th>Sessions</th></tr></thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id} onClick={() => openUser(u.id)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && openUser(u.id)}>
                        <td><div className="adm-who">{u.avatarUrl ? <img src={u.avatarUrl} alt="" referrerPolicy="no-referrer" /> : <span>{(u.displayName || u.handle)[0]?.toUpperCase()}</span>}<div><b>{u.displayName || u.handle}</b><small>{u.email || "@" + u.handle}</small></div></div></td>
                        <td>{fmt(u.createdAt)}</td>
                        <td>{ago(u.lastSeenAt)}</td>
                        <td>{u.providers.length ? u.providers.join(", ") : "email link"}</td>
                        <td>{u.connections.map((c) => PLAT[c.platform] ?? c.platform).join(", ") || "—"}</td>
                        <td>{u.sessions}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {state === "ok" && tab === "activity" && (
          <section className="adm-card">
            <h2>Sign-ins and sign-outs, last 30 days</h2>
            {!events ? <p className="adm-muted">Loading…</p> : events.length === 0 ? <p className="adm-muted">Nothing yet.</p> : (
              <ul className="adm-feed">
                {events.map((e, i) => (
                  <li key={i} onClick={() => openUser(e.user.id)}>
                    <span className={`adm-pill ${e.kind}`}>{e.kind === "sign-in" ? "Signed in" : "Signed out"}</span>
                    <b>{e.user.displayName || e.user.handle}</b>
                    <small>{e.user.email}</small>
                    <span className="adm-muted">{e.device}{e.ip ? ` · ${e.ip}` : ""}</span>
                    <time dateTime={e.at}>{fmt(e.at)}</time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </main>

      {open && (
        <div className="adm-drawer" role="dialog" aria-modal="true" aria-label={open.displayName || open.handle} onClick={() => setOpen(null)}>
          <aside onClick={(e) => e.stopPropagation()}>
            <button className="adm-x" onClick={() => setOpen(null)} aria-label="Close">✕</button>
            <div className="adm-who big">{open.avatarUrl ? <img src={open.avatarUrl} alt="" referrerPolicy="no-referrer" /> : <span>{(open.displayName || open.handle)[0]?.toUpperCase()}</span>}<div><b>{open.displayName || open.handle}</b><small>{open.email}</small></div></div>
            <dl className="adm-dl">
              <dt>Profile</dt><dd><a href={`/u/${open.handle}`} target="_blank" rel="noreferrer">@{open.handle}</a></dd>
              <dt>Joined</dt><dd>{fmt(open.createdAt)}</dd>
              <dt>Last seen</dt><dd>{ago(open.lastSeenAt)}</dd>
              <dt>Signs in with</dt><dd>{[...new Set(open.oauthIdentities.map((o) => o.provider))].join(", ") || "email link"}</dd>
              <dt>Plan · coins · rating</dt><dd>{open.plan} · {open.coins} · {open.rating}</dd>
              <dt>Followers · following</dt><dd>{open._count.followers} · {open._count.following}</dd>
            </dl>
            <h3>Platforms</h3>
            {open.connections.length === 0 ? <p className="adm-muted">None connected.</p> : (
              <ul className="adm-list">{open.connections.map((c) => <li key={c.platform}><b>{PLAT[c.platform] ?? c.platform}</b> @{c.username} · {c.solvedCount} solved{c.verified ? " · verified" : ""}</li>)}</ul>
            )}
            <h3>Sign-ins</h3>
            {open.authSessions.length === 0 ? <p className="adm-muted">No sessions.</p> : (
              <ul className="adm-list">
                {open.authSessions.map((s) => (
                  <li key={s.id}><b>{fmt(s.createdAt)}</b> · {s.device}{s.ip ? ` · ${s.ip}` : ""}<br /><small>{s.revokedAt ? `Signed out ${fmt(s.revokedAt)}` : new Date(s.expiresAt) < new Date() ? "Expired" : "Still signed in"}</small></li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      )}

      <style>{`
        .adm { min-height: 100dvh; background: var(--paper); color: var(--ink); }
        .adm-top { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 24px; padding: 14px clamp(16px, 4vw, 40px); background: rgba(245,246,248,.9); backdrop-filter: blur(10px); border-bottom: 1px solid var(--border); }
        .adm-brand { display: inline-flex; align-items: center; gap: 10px; font: 700 18px var(--font-display, inherit); color: var(--ink); text-decoration: none; }
        .adm-brand img { border-radius: 7px; } .adm-brand span { color: var(--brand); font-weight: 600; }
        .adm-tabs { display: flex; gap: 4px; padding: 4px; background: #ECEEF2; border-radius: 12px; }
        .adm-tabs button { border: 0; background: transparent; padding: 8px 16px; border-radius: 9px; font: 600 14px inherit; color: var(--ink-2); cursor: pointer; }
        .adm-tabs button[aria-selected="true"] { background: #fff; color: var(--ink); box-shadow: 0 1px 2px rgba(18,21,28,.08); }
        .adm-main { max-width: 1440px; margin: 0 auto; padding: 24px clamp(16px, 4vw, 40px) 64px; display: grid; gap: 16px; }
        .adm-card { background: #fff; border: 1px solid var(--border); border-radius: 14px; padding: 20px 22px; }
        .adm-card h2 { font-size: 16px; margin: 0 0 12px; }
        .adm-gate { max-width: 520px; margin: 10vh auto; text-align: center; } .adm-gate h1 { font-size: 26px; margin: 0 0 6px; } .adm-gate p { color: var(--muted); margin: 0 0 18px; }
        .adm-btn { display: inline-flex; padding: 11px 18px; border-radius: 10px; background: var(--brand); color: #fff; font-weight: 600; text-decoration: none; }
        .adm-stats { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 12px; }
        .adm-stat { background: #fff; border: 1px solid var(--border); border-radius: 14px; padding: 16px 18px; display: grid; gap: 2px; }
        .adm-stat span { color: var(--muted); font-size: 13px; font-weight: 600; } .adm-stat b { font: 800 30px/1.1 var(--font-display, inherit); } .adm-stat small { color: var(--faint); font-size: 12.5px; }
        .adm-grid { display: grid; grid-template-columns: 2fr 1fr; gap: 16px; }
        .adm-bars { display: grid; grid-template-columns: repeat(14, 1fr); gap: 6px; height: 180px; align-items: end; }
        .adm-bar { height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 6px; }
        .adm-bar i { display: block; width: 100%; min-height: 2px; background: var(--brand); border-radius: 4px 4px 0 0; }
        .adm-bar span { font-size: 11px; color: var(--muted); }
        .adm-dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 16px; margin: 0; } .adm-dl dt { color: var(--muted); } .adm-dl dd { margin: 0; font-weight: 600; text-align: right; }
        .adm-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; } .adm-head h2 { margin: 0; }
        .adm-search { width: min(360px, 100%); padding: 9px 12px; border: 1px solid var(--border-2); border-radius: 10px; font: inherit; }
        .adm-table-wrap { overflow-x: auto; }
        .adm-table { width: 100%; border-collapse: collapse; font-size: 14px; }
        .adm-table th { text-align: left; font-size: 12.5px; color: var(--muted); font-weight: 600; padding: 8px 10px; border-bottom: 1px solid var(--border); white-space: nowrap; }
        .adm-table td { padding: 10px; border-bottom: 1px solid var(--border); white-space: nowrap; }
        .adm-table tbody tr { cursor: pointer; } .adm-table tbody tr:hover, .adm-table tbody tr:focus { background: var(--paper); outline: none; }
        .adm-who { display: flex; align-items: center; gap: 10px; } .adm-who img, .adm-who > span { width: 32px; height: 32px; border-radius: 50%; object-fit: cover; }
        .adm-who > span { display: grid; place-items: center; background: #E8EBFB; color: #1D2F9C; font-weight: 700; }
        .adm-who b, .adm-who small { display: block; } .adm-who small { color: var(--muted); }
        .adm-who.big img, .adm-who.big > span { width: 52px; height: 52px; } .adm-who.big b { font-size: 18px; }
        .adm-feed { list-style: none; margin: 0; padding: 0; }
        .adm-feed li { display: grid; grid-template-columns: 110px minmax(120px, 1fr) minmax(140px, 1.2fr) minmax(140px, 1.4fr) 170px; gap: 12px; align-items: center; padding: 10px 4px; border-bottom: 1px solid var(--border); font-size: 14px; cursor: pointer; }
        .adm-feed li:hover { background: var(--paper); } .adm-feed small { color: var(--muted); } .adm-feed time { color: var(--muted); text-align: right; }
        .adm-pill { font-size: 12px; font-weight: 700; padding: 3px 9px; border-radius: 99px; justify-self: start; }
        .adm-pill.sign-in { background: #E3F3EA; color: #137A49; } .adm-pill.sign-out { background: #ECEEF2; color: #353B49; }
        .adm-muted { color: var(--muted); }
        .adm-drawer { position: fixed; inset: 0; background: rgba(18,21,28,.28); display: flex; justify-content: flex-end; z-index: 20; }
        .adm-drawer aside { width: min(520px, 100%); height: 100%; overflow-y: auto; background: #fff; padding: 24px; box-shadow: -20px 0 50px -20px rgba(18,21,28,.4); position: relative; }
        .adm-drawer h3 { font-size: 15px; margin: 22px 0 8px; } .adm-drawer .adm-dl { margin-top: 16px; }
        .adm-x { position: absolute; top: 14px; right: 14px; border: 0; background: #ECEEF2; width: 34px; height: 34px; border-radius: 50%; cursor: pointer; }
        .adm-list { list-style: none; margin: 0; padding: 0; } .adm-list li { padding: 8px 0; border-bottom: 1px solid var(--border); font-size: 14px; } .adm-list small { color: var(--muted); }
        @media (max-width: 1100px) { .adm-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); } .adm-grid { grid-template-columns: 1fr; } }
        @media (max-width: 640px) { .adm-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } .adm-feed li { grid-template-columns: 1fr; gap: 2px; } .adm-feed time { text-align: left; } .adm-top { flex-wrap: wrap; } }
      `}</style>
    </div>
  );
}
