"use client";

// The original console panels, kept as they were: overview KPIs and live users, people (search, filters, actions),
// sign-in activity, sync runs, logs (sync errors + audit trail) and platform health, plus the person drawer.
// Rendered inside the control centre shell (page.tsx); every API call is permission-checked server-side.
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useUi, send } from "./ui";

const API = "/api/admin";
export const LEGACY_TABS = ["overview", "users", "activity", "syncs", "logs", "health"] as const;
type Tab = (typeof LEGACY_TABS)[number];

type Who = { id: string; handle: string; displayName: string | null; email: string | null; avatarUrl: string | null };
type Sync = {
  id: string; status: string; trigger: string; itemsFetched?: number; itemsPushed?: number; errorCode: string | null;
  startedAt?: string | null; finishedAt?: string | null; createdAt: string; user: Who; connection: { platform: string; username?: string } | null;
};
type Overview = {
  users: number; newDay: number; newWeek: number; activeNow: number; activeDay: number; signInsDay: number; signOutsDay: number;
  providers: { google: number; github: number }; platforms: Record<string, number>; signupsPerDay: { day: string; count: number }[];
  admins: number; activeSubscriptions: number; payments: number; revenueMinor: number; problemsSynced: number; syncRuns: number;
  failedSyncs: number; everLoggedIn: number;
  liveUsers: (Who & { lastSeenAt: string })[]; recentSignups: (Who & { createdAt: string })[];
  recentSubscribers: { id: string; plan: string; provider: string; currentPeriodEnd: string | null; createdAt: string; user: Who }[];
  recentSyncs: Sync[];
};
type Row = Who & {
  plan: string; coins: number; role: string; deletedAt: string | null; createdAt: string; lastSeenAt: string | null;
  providers: string[]; connections: { platform: string; username: string }[]; sessions: number;
};
type Session = { id: string; createdAt: string; revokedAt: string | null; expiresAt: string; device: string; ip: string | null };
type Detail = Omit<Row, "connections" | "providers" | "sessions"> & {
  rating: number; githubLogin: string | null; updatedAt: string; publicProfileEnabled: boolean; oauthIdentities: { provider: string }[];
  connections: { platform: string; username: string; solvedCount: number; verified: boolean; syncEnabled: boolean; tokenStatus: string; createdAt: string; lastSyncedAt: string | null }[];
  authSessions: Session[];
  subscription: { plan: string; status: string; provider: string; currentPeriodEnd: string | null; canceledAt: string | null; createdAt: string } | null;
  payments: { id: string; amount: number; currency: string; status: string; plan: string | null; provider: string; refundedAmt: number; createdAt: string }[];
  syncRuns: Sync[];
  statsSnapshots: { platform: string; payload: { total?: number } | null; fetchedAt: string }[];
  _count: { followers: number; following: number; notifications: number; problems: number; syncRuns: number };
};
type DetailRes = { user: Detail & { betaTester?: boolean }; problemsByPlatform: Record<string, number>; owner: boolean };
type Event = { kind: "sign-in" | "sign-out"; at: string; device: string; ip: string | null; user: Who };
type Audit = { id: string; action: string; targetType: string | null; targetId: string | null; ip: string | null; metadata: Record<string, unknown>; createdAt: string; user: Who | null };
type Health = { results: { name: string; status: "up" | "down"; responseMs: number; endpoint: string }[]; checkedAt: string };
type Page<T> = { items: T[]; total: number; skip: number; take: number };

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
const name = (u?: Who | null) => (u ? u.displayName || u.handle : "—");
const money = (minor: number, cur = "INR") => `${cur === "INR" ? "₹" : cur + " "}${(minor / 100).toLocaleString()}`;

/** Fetch with one silent session renewal on 401 (the access cookie is short-lived; the refresh cookie is shared). */
async function call<T>(path: string, init?: RequestInit): Promise<{ status: number; data?: T }> {
  const csrf = decodeURIComponent(document.cookie.match(/(?:^|; )csrf-token=([^;]*)/)?.[1] ?? "");
  const go = () => fetch(API + path, {
    credentials: "include", cache: "no-store", ...init,
    headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...(csrf ? { "x-csrf-token": csrf } : {}), ...init?.headers },
  });
  let r = await go();
  if (r.status === 401) {
    const ok = await fetch("/api/auth/refresh", { method: "POST", credentials: "include" }).then((x) => x.ok, () => false);
    if (ok) r = await go();
  }
  return { status: r.status, data: await r.json().catch(() => undefined) };
}

function Avatar({ u, big }: { u: Who; big?: boolean }) {
  return (
    <div className={`adm-who${big ? " big" : ""}`}>
      {u.avatarUrl ? <img src={u.avatarUrl} alt="" referrerPolicy="no-referrer" /> : <span>{name(u)[0]?.toUpperCase()}</span>}
      <div><b>{name(u)}</b><small>{u.email || "@" + u.handle}</small></div>
    </div>
  );
}

function Pager({ p, onPage }: { p: { total: number; skip: number; take: number }; onPage: (skip: number) => void }) {
  if (p.total <= p.take) return <p className="adm-muted adm-pager">{p.total} total</p>;
  return (
    <div className="adm-pager">
      <span className="adm-muted">Showing {p.skip + 1}–{Math.min(p.skip + p.take, p.total)} of {p.total}</span>
      <button className="adm-ghost" disabled={p.skip === 0} onClick={() => onPage(Math.max(0, p.skip - p.take))}>← Prev</button>
      <button className="adm-ghost" disabled={p.skip + p.take >= p.total} onClick={() => onPage(p.skip + p.take)}>Next →</button>
    </div>
  );
}

function Chips<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="adm-chips" role="group">
      {options.map(([v, label]) => <button key={v || "all"} aria-pressed={value === v} onClick={() => onChange(v)}>{label}</button>)}
    </div>
  );
}

const STATUS_PILL: Record<string, string> = { success: "ok", partial: "warn", failed: "bad", expired: "bad", running: "info", queued: "info", skipped: "" };
const SyncStatus = ({ s }: { s: string }) => <span className={`adm-pill ${STATUS_PILL[s] ?? ""}`}>{s}</span>;

export function Legacy({ tab, perms, openUserId, onOpened }: { tab: Tab | "none"; perms: string[]; openUserId?: string | null; onOpened?: () => void }) {
  const has = (p: string) => perms.includes(p);
  const { confirm, toast } = useUi();
  const [state, setState] = useState<"loading" | "ok">("ok");
  const [ov, setOv] = useState<Overview | null>(null);
  const [users, setUsers] = useState<(Page<Row>) | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"" | "active" | "admins" | "pro" | "banned">("");
  const [events, setEvents] = useState<Event[] | null>(null);
  const [syncs, setSyncs] = useState<Page<Sync> | null>(null);
  const [syncStatus, setSyncStatus] = useState<"" | "success" | "partial" | "failed" | "running" | "queued" | "expired">("");
  const [logType, setLogType] = useState<"errors" | "audit">("errors");
  const [logs, setLogs] = useState<Page<Sync | Audit> | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [checking, setChecking] = useState(false);
  const [autoHealth, setAutoHealth] = useState(false);
  const [open, setOpen] = useState<DetailRes | null>(null);
  const [gift, setGift] = useState("");
  const [giftPlan, setGiftPlan] = useState<"pro" | "max">("pro");
  const [giftMonths, setGiftMonths] = useState("1");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  // Overview refreshes every 15 s so live users stay current.
  const load = useCallback(async () => {
    if (tab !== "overview") return;
    const o = await call<Overview>("/overview");
    if (o.data && o.status === 200) setOv(o.data);
  }, [tab]);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  void setState;

  const loadUsers = useCallback((skip = 0) => {
    call<Page<Row> & { users: Row[] }>(`/users?q=${encodeURIComponent(q)}&filter=${filter}&skip=${skip}`)
      .then((r) => r.data && setUsers({ ...r.data, items: r.data.users }));
  }, [q, filter]);
  const loadSyncs = useCallback((skip = 0) => {
    call<Page<Sync>>(`/syncs?status=${syncStatus}&skip=${skip}`).then((r) => r.data && setSyncs(r.data));
  }, [syncStatus]);
  const loadLogs = useCallback((skip = 0) => {
    call<Page<Sync | Audit>>(`/logs?type=${logType}&skip=${skip}`).then((r) => r.data && setLogs(r.data));
  }, [logType]);
  const checkHealth = useCallback(async () => {
    setChecking(true);
    const r = await call<Health>("/health");
    if (r.data) setHealth(r.data);
    setChecking(false);
  }, []);

  useEffect(() => {
    if (state !== "ok") return;
    if (tab === "users") { const t = setTimeout(() => loadUsers(0), 250); return () => clearTimeout(t); }
    if (tab === "activity") call<{ events: Event[] }>("/activity").then((r) => r.data && setEvents(r.data.events));
    if (tab === "syncs") loadSyncs(0);
    if (tab === "logs") { setLogs(null); loadLogs(0); }
    if (tab === "health" && !health) checkHealth();
  }, [state, tab, loadUsers, loadSyncs, loadLogs, checkHealth, health]);
  useEffect(() => {
    if (tab !== "health" || !autoHealth) return;
    const t = setInterval(checkHealth, 30000);
    return () => clearInterval(t);
  }, [tab, autoHealth, checkHealth]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open]);

  const openUser = useCallback(async (id: string) => {
    if (!has("users.read")) return;
    setNote(""); setGift("");
    const r = await call<DetailRes>(`/users/${id}`);
    if (r.data?.user) setOpen(r.data);
  }, [perms]);
  useEffect(() => { if (openUserId) { openUser(openUserId); onOpened?.(); } }, [openUserId, openUser, onOpened]);

  /** Owner action on the open person, then reload them (and the list). */
  const act = async (body: Record<string, unknown>, confirmText?: string) => {
    if (!open || (confirmText && !(await confirm({ title: confirmText, danger: body.action === "ban", confirm: body.action === "ban" ? "Ban" : "Confirm" })))) return;
    setBusy(true); setNote("");
    const r = await call<{ error?: string }>(`/users/${open.user.id}`, { method: "PATCH", body: JSON.stringify(body) });
    setBusy(false);
    if (r.status !== 200) { setNote(r.data?.error || "That didn’t work. Try again."); return; }
    setNote("Saved."); setGift(""); toast("Saved");
    await openUser(open.user.id);
    if (users) loadUsers(users.skip);
  };

  const retry = async (id: string) => {
    const r = await send(`/syncs/${id}/retry`, "POST", {});
    if (r.status === 200) { toast("Sync started again"); setTimeout(() => loadSyncs(syncs?.skip ?? 0), 1500); }
    else toast(r.data?.error || "Couldn’t retry", "bad");
  };
  const setBeta = async (on: boolean) => {
    if (!open) return;
    setBusy(true);
    const r = await send(`/users/${open.user.id}/beta`, "PATCH", { on });
    setBusy(false);
    if (r.status === 200) { toast(on ? "Added to beta testers" : "Removed from beta testers"); openUser(open.user.id); }
    else toast(r.data?.error || "That didn’t work", "bad");
  };

  const max = useMemo(() => Math.max(1, ...(ov?.signupsPerDay.map((d) => d.count) ?? [1])), [ov]);
  const d = open?.user;

  return (
    <div className="adm">
      <main className="adm-main">
        {tab === "overview" && !ov && <p className="adm-muted">Loading…</p>}
        {state === "ok" && tab === "overview" && ov && (
          <>
            <section className="adm-stats">
              {[
                ["Live now", ov.liveUsers.length, "active in the last 2 min", "live"],
                ["People", ov.users, `${ov.newWeek} new this week`],
                ["New today", ov.newDay, "sign-ups in 24 h"],
                ["Active today", ov.activeDay, "seen in 24 h"],
                ["Sign-ins", ov.signInsDay, "in the last 24 h"],
                ["Sign-outs", ov.signOutsDay, "in the last 24 h"],
                ["Ever signed in", ov.everLoggedIn, "have used the site"],
                ["Admins", ov.admins, "admin role"],
                ["Subscriptions", ov.activeSubscriptions, "active"],
                ["Payments", ov.payments, "all time"],
                ["Revenue", money(ov.revenueMinor), "after refunds"],
                ["Problems synced", ov.problemsSynced, "across all accounts"],
                ["Syncs", ov.syncRuns, "all time"],
                ["Failed syncs", ov.failedSyncs, "all time", ov.failedSyncs ? "bad" : ""],
              ].map(([k, v, s, tone]) => (
                <div className={`adm-stat ${tone || ""}`} key={String(k)}><span>{k}</span><b>{typeof v === "number" ? v.toLocaleString() : v}</b><small>{s}</small></div>
              ))}
            </section>

            <div className="adm-grid">
              <section className="adm-card">
                <h2>Sign-ups, last 14 days</h2>
                <div className="adm-bars" role="img" aria-label={`Sign-ups per day: ${ov.signupsPerDay.map((x) => `${x.day} ${x.count}`).join(", ")}`}>
                  {ov.signupsPerDay.map((x) => (
                    <div className="adm-bar" key={x.day} title={`${new Date(x.day).toLocaleDateString(undefined, { month: "short", day: "numeric" })}: ${x.count}`}>
                      <i style={{ height: `${(x.count / max) * 100}%` }} />
                      <span>{new Date(x.day).getDate()}</span>
                    </div>
                  ))}
                </div>
              </section>
              <section className="adm-card">
                <h2>Live users <small className="adm-muted">· {ov.liveUsers.length} online now</small></h2>
                {ov.liveUsers.length === 0 ? <p className="adm-muted">No one is online right now.</p> : (
                  <ul className="adm-list tight">{ov.liveUsers.map((u) => (
                    <li key={u.id} onClick={() => openUser(u.id)} className="click"><Avatar u={u} /><small><i className="adm-dot" /> {ago(u.lastSeenAt)}</small></li>
                  ))}</ul>
                )}
              </section>
            </div>

            <div className="adm-grid three">
              <section className="adm-card">
                <h2>Recent sign-ups</h2>
                {ov.recentSignups.length === 0 ? <p className="adm-muted">None yet.</p> : (
                  <ul className="adm-list tight">{ov.recentSignups.map((u) => (
                    <li key={u.id} onClick={() => openUser(u.id)} className="click"><Avatar u={u} /><small>{ago(u.createdAt)}</small></li>
                  ))}</ul>
                )}
              </section>
              <section className="adm-card">
                <h2>Active subscribers</h2>
                {ov.recentSubscribers.length === 0 ? <p className="adm-muted">No active subscriptions.</p> : (
                  <ul className="adm-list tight">{ov.recentSubscribers.map((s) => (
                    <li key={s.id} onClick={() => openUser(s.user.id)} className="click"><Avatar u={s.user} /><small>{s.plan} · {s.provider}{s.currentPeriodEnd ? ` · renews ${fmt(s.currentPeriodEnd)}` : ""}</small></li>
                  ))}</ul>
                )}
              </section>
              <section className="adm-card">
                <h2>Recent syncs</h2>
                {ov.recentSyncs.length === 0 ? <p className="adm-muted">No syncs yet.</p> : (
                  <ul className="adm-list tight">{ov.recentSyncs.map((s) => (
                    <li key={s.id} onClick={() => openUser(s.user.id)} className="click">
                      <div><b>{name(s.user)}</b><small> · {PLAT[s.connection?.platform ?? ""] ?? s.connection?.platform ?? "—"}</small></div>
                      <small><SyncStatus s={s.status} /> {ago(s.createdAt)}</small>
                    </li>
                  ))}</ul>
                )}
              </section>
            </div>

            <section className="adm-card">
              <h2>How people sign in · connected platforms</h2>
              <dl className="adm-dl wide">
                <dt>Google</dt><dd>{ov.providers.google}</dd><dt>GitHub</dt><dd>{ov.providers.github}</dd>
                {Object.keys(PLAT).map((p) => (<Fragment key={p}><dt>{PLAT[p]}</dt><dd>{ov.platforms[p] ?? 0}</dd></Fragment>))}
              </dl>
            </section>
          </>
        )}

        {state === "ok" && tab === "users" && (
          <section className="adm-card">
            <div className="adm-head">
              <h2>People</h2>
              <input className="adm-search" placeholder="Search name, email, handle or GitHub login" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Chips value={filter} onChange={setFilter} options={[["", "All"], ["active", "Active"], ["admins", "Admins"], ["pro", "Pro & Max"], ["banned", "Banned"]]} />
            {!users ? <p className="adm-muted">Loading…</p> : users.items.length === 0 ? <p className="adm-muted">No one matches.</p> : (
              <>
                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <thead><tr><th>Person</th><th>Status</th><th>Role · plan</th><th>Joined</th><th>Last seen</th><th>Signs in with</th><th>Platforms</th><th>Sessions</th></tr></thead>
                    <tbody>
                      {users.items.map((u) => (
                        <tr key={u.id} onClick={() => openUser(u.id)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && openUser(u.id)}>
                          <td><Avatar u={u} /></td>
                          <td><span className={`adm-pill ${u.deletedAt ? "bad" : "ok"}`}>{u.deletedAt ? "Banned" : "Active"}</span></td>
                          <td>{u.role} · {u.plan}</td>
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
                <Pager p={users} onPage={loadUsers} />
              </>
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
                    <span className={`adm-pill ${e.kind === "sign-in" ? "ok" : ""}`}>{e.kind === "sign-in" ? "Signed in" : "Signed out"}</span>
                    <b>{name(e.user)}</b>
                    <small>{e.user.email}</small>
                    <span className="adm-muted">{e.device}{e.ip ? ` · ${e.ip}` : ""}</span>
                    <time dateTime={e.at}>{fmt(e.at)}</time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {state === "ok" && tab === "syncs" && (
          <section className="adm-card">
            <div className="adm-head"><h2>Sync runs, all accounts</h2></div>
            <Chips value={syncStatus} onChange={setSyncStatus} options={[["", "All"], ["success", "Success"], ["partial", "Partial"], ["failed", "Failed"], ["running", "Running"], ["queued", "Queued"], ["expired", "Expired"]]} />
            {!syncs ? <p className="adm-muted">Loading…</p> : syncs.items.length === 0 ? <p className="adm-muted">No sync runs{syncStatus ? ` with status “${syncStatus}”` : ""}.</p> : (
              <>
                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <thead><tr><th>Person</th><th>Platform</th><th>Status</th><th>Trigger</th><th>Fetched</th><th>Pushed</th><th>Error</th><th>When</th>{has("syncs.retry") && <th />}</tr></thead>
                    <tbody>
                      {syncs.items.map((s) => (
                        <tr key={s.id} onClick={() => openUser(s.user.id)}>
                          <td><Avatar u={s.user} /></td>
                          <td>{PLAT[s.connection?.platform ?? ""] ?? s.connection?.platform ?? "—"}{s.connection?.username ? ` @${s.connection.username}` : ""}</td>
                          <td><SyncStatus s={s.status} /></td><td>{s.trigger}</td><td>{s.itemsFetched ?? 0}</td><td>{s.itemsPushed ?? 0}</td>
                          <td>{s.errorCode || "—"}</td><td>{fmt(s.createdAt)}</td>
                          {has("syncs.retry") && <td>{["failed", "expired", "partial"].includes(s.status) && <button className="adm-ghost sm" onClick={(e) => { e.stopPropagation(); retry(s.id); }}>Retry</button>}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pager p={syncs} onPage={loadSyncs} />
              </>
            )}
          </section>
        )}

        {state === "ok" && tab === "logs" && (
          <section className="adm-card">
            <div className="adm-head"><h2>Logs</h2></div>
            <Chips value={logType} onChange={setLogType} options={[["errors", "Sync errors"], ["audit", "Audit trail"]]} />
            {!logs ? <p className="adm-muted">Loading…</p> : logs.items.length === 0 ? <p className="adm-muted">{logType === "errors" ? "No sync errors. 🎉" : "No audit entries yet."}</p> : (
              <>
                <div className="adm-table-wrap">
                  {logType === "errors" ? (
                    <table className="adm-table">
                      <thead><tr><th>Person</th><th>Platform</th><th>Error</th><th>Trigger</th><th>Started</th><th>Finished</th></tr></thead>
                      <tbody>{(logs.items as Sync[]).map((s) => (
                        <tr key={s.id} onClick={() => openUser(s.user.id)}>
                          <td><Avatar u={s.user} /></td>
                          <td>{PLAT[s.connection?.platform ?? ""] ?? s.connection?.platform ?? "—"}{s.connection?.username ? ` @${s.connection.username}` : ""}</td>
                          <td><span className="adm-pill bad">{s.errorCode || "failed"}</span></td><td>{s.trigger}</td><td>{fmt(s.startedAt || s.createdAt)}</td><td>{fmt(s.finishedAt)}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  ) : (
                    <table className="adm-table">
                      <thead><tr><th>Who</th><th>Action</th><th>Target</th><th>Details</th><th>IP</th><th>When</th></tr></thead>
                      <tbody>{(logs.items as Audit[]).map((a) => (
                        <tr key={a.id} onClick={() => a.targetType === "user" && a.targetId && openUser(a.targetId)}>
                          <td>{a.user ? <Avatar u={a.user} /> : <span className="adm-muted">system</span>}</td>
                          <td><span className="adm-pill info">{a.action}</span></td>
                          <td>{a.targetType ? `${a.targetType}${a.targetId ? ` · ${a.targetId.slice(0, 10)}…` : ""}` : "—"}</td>
                          <td className="adm-mono">{Object.keys(a.metadata || {}).length ? JSON.stringify(a.metadata) : "—"}</td>
                          <td>{a.ip || "—"}</td><td>{fmt(a.createdAt)}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  )}
                </div>
                <Pager p={logs} onPage={loadLogs} />
              </>
            )}
          </section>
        )}

        {state === "ok" && tab === "health" && (
          <section className="adm-card">
            <div className="adm-head">
              <h2>Platform health</h2>
              <div className="adm-row">
                <label className="adm-toggle"><input type="checkbox" checked={autoHealth} onChange={(e) => setAutoHealth(e.target.checked)} /> Auto-refresh every 30 s</label>
                <button className="adm-btn" onClick={checkHealth} disabled={checking}>{checking ? "Checking…" : "Check now"}</button>
              </div>
            </div>
            <p className="adm-muted" style={{ margin: "0 0 14px" }}>Can Overlay reach each coding platform right now? Slow or down platforms delay stats and syncs.</p>
            {!health ? <p className="adm-muted">Checking…</p> : (
              <>
                <div className="adm-health">
                  {health.results.map((h) => (
                    <div key={h.name} className={`adm-hcard ${h.status}`}>
                      <div className="adm-row"><b>{h.name}</b><span className={`adm-pill ${h.status === "up" ? "ok" : "bad"}`}>{h.status === "up" ? "Up" : "Down"}</span></div>
                      <strong>{h.responseMs.toLocaleString()} ms</strong>
                      <small className="adm-mono">{h.endpoint}</small>
                    </div>
                  ))}
                </div>
                <p className="adm-muted" style={{ marginTop: 12 }}>Last checked {fmt(health.checkedAt)}</p>
              </>
            )}
          </section>
        )}
      </main>

      {open && d && (
        <div className="adm-drawer" role="dialog" aria-modal="true" aria-label={name(d)} onClick={() => setOpen(null)}>
          <aside onClick={(e) => e.stopPropagation()}>
            <button className="adm-x" onClick={() => setOpen(null)} aria-label="Close">✕</button>
            <Avatar u={d} big />
            <div className="adm-badges">
              <span className={`adm-pill ${d.deletedAt ? "bad" : "ok"}`}>{d.deletedAt ? "Banned" : "Active"}</span>
              <span className="adm-pill info">{d.role}</span>
              <span className={`adm-pill ${d.plan === "free" ? "" : "warn"}`}>{d.plan === "max" ? "Max" : d.plan === "pro" ? "Pro" : "Free"}</span>
              {open.owner && <span className="adm-pill warn">owner</span>}
            </div>

            <div className="adm-mini">
              {[["Coins", d.coins], ["Problems synced", d._count.problems], ["Total solved", d.statsSnapshots.reduce((s, x) => s + (x.payload?.total || 0), 0)], ["Syncs", d._count.syncRuns], ["Followers", d._count.followers], ["Following", d._count.following]].map(([k, v]) => (
                <div key={String(k)}><b>{Number(v).toLocaleString()}</b><small>{k}</small></div>
              ))}
            </div>

            <h3>Actions</h3>
            <div className="adm-actions">
              {!has("users.write") && !has("users.ban") && <p className="adm-muted" style={{ margin: 0 }}>Your role can view this person but not change them.</p>}
              {has("users.write") && <>
              <form className="adm-row" onSubmit={(e) => { e.preventDefault(); act({ action: "gift", amount: Number(gift) }); }}>
                <input className="adm-search small" type="number" min={1} max={10000000} placeholder="Coins" value={gift} onChange={(e) => setGift(e.target.value)} aria-label="Coins to gift" />
                <button className="adm-btn" disabled={busy || !gift}>🎁 Gift coins</button>
              </form>
              <form className="adm-row" onSubmit={(e) => { e.preventDefault(); act({ action: "plan", plan: giftPlan, months: Number(giftMonths) }, `Give ${name(d)} Overlay ${giftPlan === "max" ? "Max" : "Pro"} ${giftMonths === "0" ? "forever" : `for ${giftMonths} month${giftMonths === "1" ? "" : "s"}`}?`); }}>
                <select className="adm-search small" value={giftPlan} onChange={(e) => setGiftPlan(e.target.value as "pro" | "max")} aria-label="Plan to gift">
                  <option value="pro">Pro</option>
                  <option value="max">Max</option>
                </select>
                <select className="adm-search small" value={giftMonths} onChange={(e) => setGiftMonths(e.target.value)} aria-label="For how long">
                  <option value="1">1 month</option>
                  <option value="3">3 months</option>
                  <option value="6">6 months</option>
                  <option value="12">1 year</option>
                  <option value="0">Forever</option>
                </select>
                <button className="adm-btn" disabled={busy}>🎁 Gift plan</button>
              </form>
              {d.plan !== "free" && (
                <p className="adm-muted" style={{ margin: 0 }}>
                  On <b>{d.plan === "max" ? "Max" : "Pro"}</b>
                  {d.subscription?.status === "active" ? (d.subscription.currentPeriodEnd ? ` until ${fmt(d.subscription.currentPeriodEnd)}` : " with no end date") : ""}
                  {d.subscription?.provider === "gift" ? " (gifted)" : d.subscription ? ` (${d.subscription.provider})` : ""}
                  {" · "}<button type="button" className="adm-link" disabled={busy} onClick={() => act({ action: "plan", plan: "free" }, `Move ${name(d)} back to Free now?`)}>Move back to Free</button>
                </p>
              )}
              <label className="adm-toggle"><input type="checkbox" checked={!!d.betaTester} disabled={busy} onChange={(e) => setBeta(e.target.checked)} /> Beta tester (gets beta-only feature flags)</label>
              </>}
              <div className="adm-row">
                {has("admins.manage") && <button className="adm-ghost" disabled={busy} onClick={() => act({ role: d.role === "admin" ? "user" : "admin" }, d.role === "admin" ? `Remove the admin label from ${name(d)}?` : `Label ${name(d)} as admin?`)}>{d.role === "admin" ? "Remove admin label" : "Label as admin"}</button>}
                {has("users.ban") && (d.deletedAt
                  ? <button className="adm-ghost" disabled={busy} onClick={() => act({ action: "unban" }, `Unban ${name(d)}? They can sign in again.`)}>Unban</button>
                  : !open.owner && <button className="adm-danger" disabled={busy} onClick={() => act({ action: "ban" }, `Ban ${name(d)}? They are signed out everywhere and can't sign in until you unban them.`)}>Ban</button>)}
              </div>
              {note && <p className={note === "Saved." ? "adm-ok" : "adm-err"}>{note}</p>}
              <small className="adm-muted">The admin label doesn’t open the console. Console access and roles are managed under Team &amp; roles.</small>
            </div>

            <h3>Account</h3>
            <dl className="adm-dl">
              <dt>Profile</dt><dd><a href={`/u/${d.handle}`} target="_blank" rel="noreferrer">@{d.handle}</a> · {d.publicProfileEnabled ? "public" : "private"}</dd>
              {d.githubLogin && (<><dt>GitHub</dt><dd>{d.githubLogin}</dd></>)}
              <dt>Joined</dt><dd>{fmt(d.createdAt)}</dd>
              <dt>Last updated</dt><dd>{fmt(d.updatedAt)}</dd>
              <dt>Last seen</dt><dd>{ago(d.lastSeenAt)}</dd>
              {d.deletedAt && (<><dt>Banned at</dt><dd>{fmt(d.deletedAt)}</dd></>)}
              <dt>Signs in with</dt><dd>{[...new Set(d.oauthIdentities.map((o) => o.provider))].join(", ") || "email link"}</dd>
              <dt>Rating · notifications</dt><dd>{d.rating} · {d._count.notifications}</dd>
            </dl>

            <h3>Connected platforms</h3>
            {d.connections.length === 0 ? <p className="adm-muted">None connected.</p> : (
              <ul className="adm-list">{d.connections.map((c) => {
                const snap = d.statsSnapshots.find((s) => s.platform === c.platform);
                return (
                  <li key={c.platform}>
                    <b>{PLAT[c.platform] ?? c.platform}</b> @{c.username} · {(snap?.payload?.total || c.solvedCount || 0).toLocaleString()} solved
                    {c.verified ? " · verified" : ""} · {open.problemsByPlatform[c.platform] ?? 0} synced
                    <br /><small>Sync {c.syncEnabled ? "on" : "off"} · token {c.tokenStatus} · last synced {ago(c.lastSyncedAt)}{snap ? ` · stats ${ago(snap.fetchedAt)}` : ""}</small>
                  </li>
                );
              })}</ul>
            )}

            <h3>Subscription</h3>
            {!d.subscription ? <p className="adm-muted">No subscription (free plan).</p> : (
              <dl className="adm-dl">
                <dt>Plan</dt><dd>{d.subscription.plan}</dd><dt>Status</dt><dd>{d.subscription.status}</dd><dt>Provider</dt><dd>{d.subscription.provider}</dd>
                <dt>Renews / ends</dt><dd>{fmt(d.subscription.currentPeriodEnd)}</dd>
                {d.subscription.canceledAt && (<><dt>Canceled</dt><dd>{fmt(d.subscription.canceledAt)}</dd></>)}
              </dl>
            )}

            <h3>Payments</h3>
            {d.payments.length === 0 ? <p className="adm-muted">No payments.</p> : (
              <ul className="adm-list">{d.payments.map((p) => (
                <li key={p.id}><b>{money(p.amount, p.currency)}</b> · {p.status}{p.refundedAmt ? ` · refunded ${money(p.refundedAmt, p.currency)}` : ""} · {p.plan || "—"} · {p.provider}<br /><small>{fmt(p.createdAt)}</small></li>
              ))}</ul>
            )}

            <h3>Recent syncs</h3>
            {d.syncRuns.length === 0 ? <p className="adm-muted">No syncs.</p> : (
              <ul className="adm-list">{d.syncRuns.map((s) => (
                <li key={s.id}><SyncStatus s={s.status} /> <b>{PLAT[s.connection?.platform ?? ""] ?? s.connection?.platform ?? "—"}</b> · {s.trigger} · fetched {s.itemsFetched ?? 0}, pushed {s.itemsPushed ?? 0}{s.errorCode ? ` · ${s.errorCode}` : ""}<br /><small>{fmt(s.createdAt)}</small></li>
              ))}</ul>
            )}

            <h3>Sign-ins</h3>
            {d.authSessions.length === 0 ? <p className="adm-muted">No sessions.</p> : (
              <ul className="adm-list">
                {d.authSessions.map((s) => (
                  <li key={s.id}><b>{fmt(s.createdAt)}</b> · {s.device}{s.ip ? ` · ${s.ip}` : ""}<br /><small>{s.revokedAt ? `Signed out ${fmt(s.revokedAt)}` : new Date(s.expiresAt) < new Date() ? "Expired" : "Still signed in"}</small></li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      )}

      <style>{`
        .adm { background: transparent; color: var(--ink); }
        .adm-top { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 24px; padding: 14px clamp(16px, 4vw, 40px); background: rgba(245,246,248,.9); backdrop-filter: blur(10px); border-bottom: 1px solid var(--border); }
        .adm-brand { display: inline-flex; align-items: center; gap: 10px; font: 700 18px var(--font-display, inherit); color: var(--ink); text-decoration: none; flex: none; }
        .adm-brand img { border-radius: 7px; } .adm-brand span { color: var(--brand); font-weight: 600; }
        .adm-link { border: 0; background: none; padding: 0; font: inherit; color: var(--accent); text-decoration: underline; cursor: pointer; }
        .adm-tabs { display: flex; gap: 4px; padding: 4px; background: var(--raised); border-radius: 12px; overflow-x: auto; max-width: 100%; }
        .adm-tabs button { border: 0; background: transparent; padding: 8px 14px; border-radius: 9px; font: 600 14px inherit; color: var(--ink-2); cursor: pointer; white-space: nowrap; }
        .adm-tabs button[aria-selected="true"] { background: var(--card); color: var(--ink); box-shadow: 0 1px 2px rgba(0,0,0,.2); }
        .adm-main { padding: 0; display: grid; gap: 16px; }
        .adm-card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 20px 22px; min-width: 0; }
        .adm-card h2 { font-size: 16px; margin: 0 0 12px; } .adm-card h2 small { font-weight: 500; font-size: 13px; }
        .adm-gate { max-width: 520px; margin: 10vh auto; text-align: center; } .adm-gate h1 { font-size: 26px; margin: 0 0 6px; } .adm-gate p { color: var(--muted); margin: 0 0 18px; }
        .adm-btn { display: inline-flex; align-items: center; gap: 6px; padding: 10px 16px; border: 0; border-radius: 10px; background: var(--accent); color: var(--on-accent); font: 600 14px inherit; text-decoration: none; cursor: pointer; white-space: nowrap; }
        .adm-ghost.sm { padding: 5px 10px; font-size: 12px; } .adm-ghost, .adm-danger { padding: 9px 14px; border-radius: 10px; font: 600 14px inherit; cursor: pointer; background: var(--card); border: 1px solid var(--border-2); color: var(--ink); }
        .adm-danger { color: var(--bad); border-color: color-mix(in oklab, var(--bad) 45%, transparent); } .adm-danger:hover { background: var(--bad-bg); }
        .adm-btn:disabled, .adm-ghost:disabled, .adm-danger:disabled { opacity: .5; cursor: default; }
        .adm-stats { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 12px; }
        .adm-stat { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 14px 16px; display: grid; gap: 2px; min-width: 0; }
        .adm-stat span { color: var(--muted); font-size: 13px; font-weight: 600; } .adm-stat b { font: 800 26px/1.1 var(--font-display, inherit); overflow: hidden; text-overflow: ellipsis; } .adm-stat small { color: var(--faint); font-size: 12px; }
        .adm-stat.live b { color: var(--good); } .adm-stat.bad b { color: var(--bad); }
        .adm-grid { display: grid; grid-template-columns: 2fr 1fr; gap: 16px; } .adm-grid.three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        .adm-bars { display: grid; grid-template-columns: repeat(14, 1fr); gap: 6px; height: 180px; align-items: end; }
        .adm-bar { height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 6px; }
        .adm-bar i { display: block; width: 100%; min-height: 2px; background: var(--s1); border-radius: 4px 4px 0 0; }
        .adm-bar span { font-size: 11px; color: var(--muted); }
        .adm-dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 16px; margin: 0; } .adm-dl dt { color: var(--muted); } .adm-dl dd { margin: 0; font-weight: 600; text-align: right; }
        .adm-dl.wide { grid-template-columns: repeat(6, auto 1fr); } .adm-dl.wide dd { text-align: left; }
        .adm-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; } .adm-head h2 { margin: 0; }
        .adm-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: space-between; }
        .adm-search { width: min(380px, 100%); padding: 9px 12px; border: 1px solid var(--border-2); border-radius: 10px; font: inherit; } .adm-search.small { width: 130px; }
        .adm-chips { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
        .adm-chips button { border: 1px solid var(--border-2); background: var(--card); padding: 6px 12px; border-radius: 99px; font: 600 13px inherit; color: var(--ink-2); cursor: pointer; }
        .adm-chips button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
        .adm-pager { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 12px; } .adm-pager span { margin-right: auto; }
        .adm-table-wrap { overflow-x: auto; }
        .adm-table { width: 100%; border-collapse: collapse; font-size: 14px; }
        .adm-table th { text-align: left; font-size: 12.5px; color: var(--muted); font-weight: 600; padding: 8px 10px; border-bottom: 1px solid var(--border); white-space: nowrap; }
        .adm-table td { padding: 10px; border-bottom: 1px solid var(--border); white-space: nowrap; }
        .adm-table tbody tr { cursor: pointer; } .adm-table tbody tr:hover, .adm-table tbody tr:focus { background: var(--paper); outline: none; }
        .adm-mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; white-space: normal !important; word-break: break-all; max-width: 360px; }
        .adm-who { display: flex; align-items: center; gap: 10px; min-width: 0; } .adm-who img, .adm-who > span { width: 32px; height: 32px; border-radius: 50%; object-fit: cover; flex: none; }
        .adm-who > span { display: grid; place-items: center; background: var(--info-bg); color: var(--info); font-weight: 700; }
        .adm-who b, .adm-who small { display: block; overflow: hidden; text-overflow: ellipsis; } .adm-who small { color: var(--muted); }
        .adm-who.big img, .adm-who.big > span { width: 52px; height: 52px; } .adm-who.big b { font-size: 18px; }
        .adm-feed { list-style: none; margin: 0; padding: 0; }
        .adm-feed li { display: grid; grid-template-columns: 110px minmax(120px, 1fr) minmax(140px, 1.2fr) minmax(140px, 1.4fr) 170px; gap: 12px; align-items: center; padding: 10px 4px; border-bottom: 1px solid var(--border); font-size: 14px; cursor: pointer; }
        .adm-feed li:hover { background: var(--paper); } .adm-feed small { color: var(--muted); } .adm-feed time { color: var(--muted); text-align: right; }
        .adm-pill { display: inline-block; font-size: 12px; font-weight: 700; padding: 3px 9px; border-radius: 99px; justify-self: start; background: var(--raised); color: var(--ink-2); text-transform: capitalize; }
        .adm-pill.ok { background: var(--good-bg); color: var(--good); } .adm-pill.bad { background: var(--bad-bg); color: var(--bad); }
        .adm-pill.warn { background: var(--warn-bg); color: var(--warn); } .adm-pill.info { background: var(--info-bg); color: var(--info); }
        .adm-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--good); box-shadow: 0 0 0 3px var(--good-bg); margin-right: 4px; }
        .adm-muted { color: var(--muted); } .adm-ok { color: var(--good); margin: 0; font-weight: 600; } .adm-err { color: var(--bad); margin: 0; font-weight: 600; }
        .adm-toggle { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; color: var(--ink-2); cursor: pointer; }
        .adm-health { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
        .adm-hcard { border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; display: grid; gap: 6px; border-top: 3px solid var(--good); min-width: 0; }
        .adm-hcard.down { border-top-color: var(--bad); } .adm-hcard strong { font: 800 24px var(--font-display, inherit); } .adm-hcard small { color: var(--muted); }
        .adm-drawer { position: fixed; inset: 0; background: rgba(0,0,0,.5); display: flex; justify-content: flex-end; z-index: 20; }
        .adm-drawer aside { width: min(560px, 100%); height: 100%; overflow-y: auto; background: var(--card); padding: 24px; box-shadow: -20px 0 50px -20px rgba(0,0,0,.6); position: relative; }
        .adm-drawer h3 { font-size: 15px; margin: 22px 0 8px; }
        .adm-badges { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 12px; }
        .adm-mini { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 16px; }
        .adm-mini div { background: var(--paper); border-radius: 10px; padding: 10px 12px; } .adm-mini b { display: block; font-size: 18px; } .adm-mini small { color: var(--muted); }
        .adm-actions { display: grid; gap: 10px; padding: 14px; border: 1px solid var(--border); border-radius: 12px; } .adm-actions .adm-row { justify-content: flex-start; }
        .adm-x { position: absolute; top: 14px; right: 14px; border: 0; background: var(--raised); width: 34px; height: 34px; border-radius: 50%; cursor: pointer; }
        .adm-list { list-style: none; margin: 0; padding: 0; } .adm-list li { padding: 8px 0; border-bottom: 1px solid var(--border); font-size: 14px; } .adm-list small { color: var(--muted); }
        .adm-list.tight li { display: flex; justify-content: space-between; align-items: center; gap: 10px; } .adm-list li.click { cursor: pointer; } .adm-list li.click:hover { background: var(--paper); }
        @media (max-width: 1200px) { .adm-stats { grid-template-columns: repeat(4, minmax(0, 1fr)); } .adm-grid, .adm-grid.three { grid-template-columns: 1fr; } .adm-dl.wide { grid-template-columns: repeat(3, auto 1fr); } .adm-health { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
        @media (max-width: 640px) { .adm-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } .adm-feed li { grid-template-columns: 1fr; gap: 2px; } .adm-feed time { text-align: left; } .adm-top { flex-wrap: wrap; } .adm-dl.wide { grid-template-columns: auto 1fr; } .adm-health { grid-template-columns: 1fr; } .adm-mini { grid-template-columns: repeat(2, 1fr); } }
      `}</style>
    </div>
  );
}
