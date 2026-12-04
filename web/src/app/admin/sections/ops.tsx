"use client";

// Operations: infrastructure monitoring + incidents, advanced sync monitoring, maintenance mode, export centre.
import { useState } from "react";
import {
  BarList, Bars, Card, Chips, Days, Empty, Field, Grid, LineChart, Loaded, Pill, Stat, Stats, Table,
  PLAT, SERIES, ago, compact, download, dur, fmt, num, pct, useAct, useLoad, useUi, type Me,
} from "../ui";

// ── Infrastructure ───────────────────────────────────────────────────────────
type Infra = {
  api: { windowMin: number; count: number; errors: number; clientErrors: number; errorRate: number; avgMs: number; p50: number; p95: number; p99: number;
    series: { t: number; count: number; errors: number; p50: number; p95: number }[]; slowRoutes: { route: string; count: number; errors: number; avgMs: number; maxMs: number }[] };
  process: { cpuPercent: number; rssMb: number; heapUsedMb: number; heapTotalMb: number; uptimeSec: number; node: string };
  host: { loadavg: number[]; cpus: number; totalMemMb: number; freeMemMb: number; platform: string };
  database: { ok: boolean; latencyMs: number; sizeMb: number | null; connections: number | null; version: string | null; tables: { table: string; sizeMb: number; rows: number }[];
    slowQueries: { query: string; calls: number; meanMs: number; totalMs: number }[] | null; slowQueriesNote: string | null };
  redis: { ok: boolean; latencyMs: number; usedMemory: string | null };
  storage: { attachmentsMb: number };
  backups: { provider: string; note: string };
  checks: { target: string; hour: string; ok: number; total: number; avgMs: number }[];
  uptime: { target: string; up24: number | null; up7d: number | null; lastOk: boolean | null; lastMs: number | null; lastAt: string | null }[];
  jobs: { job: string; runs: number; failed: number; avgMs: number; lastAt: string; lastOk: boolean }[];
  jobFailures: { id: string; job: string; info: { error?: string } | null; startedAt: string }[];
  incidents: Incident[];
};
type Incident = { id: string; title: string; component: string; severity: string; status: string; auto: boolean; notes: string | null; startedAt: string; resolvedAt: string | null };
const TARGET: Record<string, string> = { database: "Database", redis: "Redis", api: "API", ...PLAT };

export function Infra({ me }: { me: Me }) {
  const [win, setWin] = useState("60");
  const q = useLoad<Infra>(`/infra?window=${win}`, 30000);
  const canWrite = me.permissions.includes("maintenance.write");
  return (
    <>
      <div className="c-toolbar">
        <Chips label="API window" value={win} onChange={setWin} options={[["15", "15 min"], ["60", "1 h"], ["360", "6 h"], ["1440", "24 h"]]} />
        <span className="c-muted">Refreshes every 30 s · API figures are this server instance since its last restart</span>
      </div>
      <Loaded q={q}>{(d) => {
        const a = d.api;
        const memUsed = 1 - d.host.freeMemMb / d.host.totalMemMb;
        return (
          <>
            <Stats>
              <Stat label="API requests" value={compact(a.count)} sub={`${(a.count / Math.max(1, a.windowMin)).toFixed(1)}/min · ${a.clientErrors} 4xx`} />
              <Stat label="5xx error rate" value={pct(a.errorRate, 2)} tone={a.errorRate > 0.01 ? "bad" : a.errorRate > 0.002 ? "warn" : "good"} sub={`${a.errors} errors`} />
              <Stat label="Latency" value={`${a.p50} ms`} sub={`median · p95 ${a.p95} · p99 ${a.p99} ms`} tone={a.p95 > 1500 ? "warn" : ""} />
              <Stat label="CPU" value={`${d.process.cpuPercent}%`} sub={`load ${d.host.loadavg[0].toFixed(2)} · ${d.host.cpus} cores`} tone={d.process.cpuPercent > 80 ? "bad" : ""} />
              <Stat label="Memory" value={`${d.process.rssMb} MB`} sub={`heap ${d.process.heapUsedMb}/${d.process.heapTotalMb} · host ${pct(memUsed)}`} />
              <Stat label="Uptime" value={dur(d.process.uptimeSec)} sub={d.process.node} />
            </Stats>
            <Grid>
              <Card title="Requests per minute">
                <LineChart labels={a.series.map((s) => String(s.t))} fmtX={(t) => new Date(Number(t)).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                  series={[{ name: "Requests", values: a.series.map((s) => s.count) }, { name: "5xx", values: a.series.map((s) => s.errors), color: "var(--bad)" }]} />
              </Card>
              <Card title="Response time">
                <LineChart labels={a.series.map((s) => String(s.t))} fmtX={(t) => new Date(Number(t)).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                  series={[{ name: "Median", values: a.series.map((s) => (s.count ? s.p50 : null)) }, { name: "p95", values: a.series.map((s) => (s.count ? s.p95 : null)) }]} fmtY={(v) => `${Math.round(v)}ms`} />
              </Card>
            </Grid>
            <Card title="Uptime" sub="Checked every 5 minutes. Two failures in a row open an incident automatically; it resolves when the check passes.">
              <div className="c-uptime">
                {d.uptime.length === 0 ? <Empty title="No checks recorded yet (first run is 30 s after the server starts)" /> : d.uptime.map((u) => {
                  const hours = d.checks.filter((c) => c.target === u.target);
                  return (
                    <div key={u.target} className={`c-up ${u.lastOk === false ? "down" : ""}`}>
                      <div className="c-row"><b>{TARGET[u.target] ?? u.target}</b><Pill tone={u.lastOk === false ? "bad" : "good"}>{u.lastOk === false ? "Down" : "Up"}</Pill></div>
                      <div className="c-up-bars" aria-label="last 24 hours">{hours.map((h) => <i key={h.hour} title={`${fmt(h.hour)} · ${h.ok}/${h.total} ok · ${h.avgMs} ms`} className={h.ok === h.total ? "ok" : h.ok ? "part" : "bad"} />)}</div>
                      <small className="c-muted">24 h {pct(u.up24, 2)} · 7 d {pct(u.up7d, 2)} · {u.lastMs ?? "—"} ms · {ago(u.lastAt)}</small>
                    </div>
                  );
                })}
              </div>
            </Card>
            <Grid>
              <Card title="Database" actions={<Pill tone={d.database.ok ? "good" : "bad"}>{d.database.ok ? "Healthy" : "Unreachable"}</Pill>}>
                <dl className="c-dl">
                  <dt>Query latency</dt><dd>{d.database.latencyMs} ms</dd>
                  <dt>Size</dt><dd>{d.database.sizeMb != null ? `${d.database.sizeMb.toLocaleString()} MB` : "—"}</dd>
                  <dt>Connections</dt><dd>{d.database.connections ?? "—"}</dd>
                  <dt>Version</dt><dd>{d.database.version ?? "—"}</dd>
                </dl>
                <h3 className="c-h3">Largest tables</h3>
                <BarList rows={d.database.tables.map((t) => ({ label: t.table, value: t.sizeMb, sub: `${compact(t.rows)} rows`, key: t.table }))} fmtV={(v) => `${v} MB`} color={SERIES[2]} />
              </Card>
              <Card title="Cache, storage, backups">
                <dl className="c-dl">
                  <dt>Redis</dt><dd><Pill tone={d.redis.ok ? "good" : "bad"}>{d.redis.ok ? "Up" : "Down"}</Pill> {d.redis.ok && `${d.redis.latencyMs} ms · ${d.redis.usedMemory ?? "?"}`}</dd>
                  <dt>Ticket attachments</dt><dd>{d.storage.attachmentsMb} MB</dd>
                  <dt>Backups</dt><dd>{d.backups.provider}</dd>
                </dl>
                <p className="c-muted">{d.backups.note}</p>
                <h3 className="c-h3">Slow queries</h3>
                {d.database.slowQueries ? (
                  <Table rows={d.database.slowQueries} keyOf={(s, i) => String(i)} cols={[
                    { h: "Query", c: (s) => <span className="c-mono c-clip">{s.query}</span> },
                    { h: "Mean", c: (s) => `${s.meanMs} ms`, cls: "num" }, { h: "Calls", c: (s) => compact(s.calls), cls: "num" },
                  ]} />
                ) : <p className="c-muted">{d.database.slowQueriesNote}</p>}
              </Card>
            </Grid>
            <Grid>
              <Card title="Slowest API routes" pad={false}>
                <Table rows={a.slowRoutes} keyOf={(r) => r.route} empty="No traffic in this window." cols={[
                  { h: "Route", c: (r) => <code>{r.route}</code> },
                  { h: "Requests", c: (r) => r.count.toLocaleString(), cls: "num" },
                  { h: "Errors", c: (r) => (r.errors ? <span className="c-bad">{r.errors}</span> : 0), cls: "num" },
                  { h: "Avg", c: (r) => `${r.avgMs} ms`, cls: "num" },
                  { h: "Max", c: (r) => `${r.maxMs} ms`, cls: "num" },
                ]} />
              </Card>
              <Card title="Scheduled jobs" sub="Last 7 days">
                <Table rows={d.jobs} keyOf={(j) => j.job} empty="No job runs recorded yet." cols={[
                  { h: "Job", c: (j) => j.job.replace(/_/g, " ") },
                  { h: "Last", c: (j) => <><Pill tone={j.lastOk ? "good" : "bad"}>{j.lastOk ? "ok" : "failed"}</Pill> {ago(j.lastAt)}</> },
                  { h: "Runs", c: (j) => j.runs, cls: "num" },
                  { h: "Failed", c: (j) => (j.failed ? <span className="c-bad">{j.failed}</span> : 0), cls: "num" },
                  { h: "Avg", c: (j) => `${j.avgMs} ms`, cls: "num" },
                ]} />
                {d.jobFailures.length > 0 && <>
                  <h3 className="c-h3">Recent job failures</h3>
                  <ul className="c-list">{d.jobFailures.map((f) => <li key={f.id}><b>{f.job}</b> <span className="c-mono">{f.info?.error?.slice(0, 160) ?? "failed"}</span><small className="c-muted c-block">{fmt(f.startedAt)}</small></li>)}</ul>
                </>}
              </Card>
            </Grid>
            <Incidents incidents={d.incidents} canWrite={canWrite} reload={q.reload} />
          </>
        );
      }}</Loaded>
    </>
  );
}

function Incidents({ incidents, canWrite, reload }: { incidents: Incident[]; canWrite: boolean; reload: () => void }) {
  const { run, busy } = useAct();
  const [form, setForm] = useState<{ title: string; component: string; severity: string; notes: string } | null>(null);
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form && await run("/incidents", "POST", form, { ok: "Incident opened" })) { setForm(null); reload(); }
  };
  const setStatus = async (i: Incident, status: string) => {
    if (await run(`/incidents/${i.id}`, "PATCH", { status }, { ok: `Marked ${status}` })) reload();
  };
  const open = incidents.filter((i) => i.status !== "resolved");
  return (
    <Card title="Incidents" sub={`${open.length} open`} actions={canWrite && !form && <button className="c-btn ghost" onClick={() => setForm({ title: "", component: "api", severity: "minor", notes: "" })}>Open incident</button>}>
      {form && (
        <form className="c-form" onSubmit={create}>
          <div className="c-form-grid">
            <Field label="Title"><input className="c-input" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
            <Field label="Component"><select className="c-input" value={form.component} onChange={(e) => setForm({ ...form, component: e.target.value })}>
              {["api", "database", "redis", "web", "mac", "extension", "payments", ...Object.keys(PLAT)].map((c) => <option key={c} value={c}>{TARGET[c] ?? c}</option>)}
            </select></Field>
            <Field label="Severity"><select className="c-input" value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}>
              <option value="minor">Minor</option><option value="major">Major</option><option value="critical">Critical</option></select></Field>
          </div>
          <Field label="Notes"><textarea className="c-input" rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          <div className="c-row"><button className="c-btn" disabled={busy}>Open incident</button><button type="button" className="c-btn ghost" onClick={() => setForm(null)}>Cancel</button></div>
        </form>
      )}
      <Table rows={incidents} keyOf={(i) => i.id} empty="No incidents. 🎉" cols={[
        { h: "Incident", c: (i) => <div><b>{i.title}</b>{i.auto && <small className="c-muted"> · automatic</small>}{i.notes && <small className="c-muted c-block c-clip">{i.notes}</small>}</div> },
        { h: "Component", c: (i) => TARGET[i.component] ?? i.component },
        { h: "Severity", c: (i) => <Pill s={i.severity} /> },
        { h: "Status", c: (i) => <Pill s={i.status} /> },
        { h: "Started", c: (i) => ago(i.startedAt) },
        { h: "Duration", c: (i) => dur(((i.resolvedAt ? +new Date(i.resolvedAt) : Date.now()) - +new Date(i.startedAt)) / 1000) },
        { h: "", c: (i) => canWrite && i.status !== "resolved" && (
          <select className="c-input sm" value="" onChange={(e) => e.target.value && setStatus(i, e.target.value)} aria-label="Update status">
            <option value="">Update…</option>{["investigating", "identified", "monitoring", "resolved"].filter((s) => s !== i.status).map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        ) },
      ]} />
    </Card>
  );
}

// ── Sync monitoring ──────────────────────────────────────────────────────────
type SyncInsights = {
  days: number;
  platforms: { platform: string; total: number; success: number; partial: number; failed: number; expired: number; successRate: number; avgSec: number | null; p95Sec: number | null; items: number }[];
  reasons: { platform: string; reason: string; count: number; last: string }[];
  daily: { day: string; platform: string; ok: number; failed: number }[];
  duplicates: { handles: { platform: string; username: string; accounts: number; userIds: string[] }[]; overlappingRuns: { connectionId: string; platform: string; count: number; last: string }[] };
  outages: Incident[]; uptime: { platform: string; uptime: number; avgMs: number }[];
};

export function SyncMonitor({ me, onUser }: { me: Me; onUser: (id: string) => void }) {
  const [days, setDays] = useState(7);
  const q = useLoad<SyncInsights>(`/syncs/insights?days=${days}`);
  const { run, busy } = useAct();
  const canRetry = me.permissions.includes("syncs.retry");
  const { toast } = useUi();
  const retryAll = async () => {
    const r = await run("/syncs/retry-failed", "POST", { hours: 24 }, { ok: "", confirm: { title: "Retry every failed sync from the last 24 hours?", body: "Up to 50 connections, one every 2 seconds so no platform is hammered." } });
    if (r && typeof r === "object") { toast(`Retrying ${(r as { retrying?: number }).retrying ?? 0} connections`); setTimeout(q.reload, 5000); }
  };
  return (
    <>
      <div className="c-toolbar">
        <Days value={days} onChange={setDays} options={[1, 7, 30]} />
        {canRetry && <button className="c-btn ghost" disabled={busy} onClick={retryAll}>Retry failed syncs (24 h)</button>}
      </div>
      <Loaded q={q}>{(d) => {
        const dayList = [...new Set(d.daily.map((x) => x.day))].sort();
        const total = d.platforms.reduce((s, p) => s + p.total, 0);
        const okAll = d.platforms.reduce((s, p) => s + p.success + p.partial, 0);
        return (
          <>
            <Stats>
              <Stat label="Sync runs" value={num(total)} sub={`last ${d.days} days`} />
              <Stat label="Success rate" value={pct(total ? okAll / total : null, 1)} tone={total && okAll / total < 0.9 ? "warn" : "good"} />
              <Stat label="Failed" value={num(d.platforms.reduce((s, p) => s + p.failed, 0))} tone={d.platforms.some((p) => p.failed) ? "bad" : ""} />
              <Stat label="Expired tokens" value={num(d.platforms.reduce((s, p) => s + p.expired, 0))} />
              <Stat label="Items fetched" value={compact(d.platforms.reduce((s, p) => s + p.items, 0))} />
              <Stat label="Platform outages" value={num(d.outages.filter((o) => o.status !== "resolved").length)} sub="open now" tone={d.outages.some((o) => o.status !== "resolved") ? "bad" : ""} />
            </Stats>
            <Card title="Per platform" pad={false}>
              <Table rows={d.platforms} keyOf={(p) => p.platform} empty="No syncs in this range." cols={[
                { h: "Platform", c: (p) => <b>{PLAT[p.platform] ?? p.platform}</b> },
                { h: "Runs", c: (p) => p.total.toLocaleString(), cls: "num" },
                { h: "Success", c: (p) => <Pill tone={p.successRate >= 0.95 ? "good" : p.successRate >= 0.8 ? "warn" : "bad"}>{pct(p.successRate, 1)}</Pill> },
                { h: "Failed", c: (p) => p.failed, cls: "num" },
                { h: "Expired", c: (p) => p.expired, cls: "num" },
                { h: "Avg time", c: (p) => dur(p.avgSec), cls: "num" },
                { h: "p95", c: (p) => dur(p.p95Sec), cls: "num" },
                { h: "Platform uptime", c: (p) => { const u = d.uptime.find((x) => x.platform === p.platform); return u ? `${pct(u.uptime, 1)} · ${u.avgMs} ms` : "—"; } },
              ]} />
            </Card>
            <Card title="Successful and failed runs per day">
              <Bars labels={dayList} stack={[
                { name: "Succeeded", color: SERIES[0], values: dayList.map((day) => d.daily.filter((x) => x.day === day).reduce((s, x) => s + x.ok, 0)) },
                { name: "Failed", color: "var(--bad)", values: dayList.map((day) => d.daily.filter((x) => x.day === day).reduce((s, x) => s + x.failed, 0)) },
              ]} />
            </Card>
            <Grid>
              <Card title="Why syncs fail">
                <Table rows={d.reasons} keyOf={(r) => r.platform + r.reason} empty="No failures. 🎉" cols={[
                  { h: "Reason", c: (r) => <code>{r.reason}</code> }, { h: "Platform", c: (r) => PLAT[r.platform] ?? r.platform },
                  { h: "Count", c: (r) => r.count, cls: "num" }, { h: "Last", c: (r) => ago(r.last) },
                ]} />
              </Card>
              <Card title="Duplicates" sub="One platform handle on several Overlay accounts, and overlapping runs of one connection (duplicate jobs).">
                {d.duplicates.handles.length === 0 && d.duplicates.overlappingRuns.length === 0 ? <Empty title="No duplicates found" /> : <>
                  <ul className="c-list">{d.duplicates.handles.map((h) => (
                    <li key={h.platform + h.username}><b>{PLAT[h.platform] ?? h.platform} @{h.username}</b> on {h.accounts} accounts:{" "}
                      {h.userIds.map((u, i) => <button key={u} className="c-link" onClick={() => onUser(u)}>{i ? ", " : ""}{u.slice(0, 8)}</button>)}</li>
                  ))}</ul>
                  {d.duplicates.overlappingRuns.length > 0 && <ul className="c-list">{d.duplicates.overlappingRuns.map((o) => (
                    <li key={o.connectionId}><b>{o.count}</b> overlapping runs · {PLAT[o.platform] ?? o.platform} <span className="c-mono">{o.connectionId.slice(0, 10)}</span> <small className="c-muted">{ago(o.last)}</small></li>
                  ))}</ul>}
                </>}
              </Card>
            </Grid>
            <Card title="Platform outages">
              <Table rows={d.outages} keyOf={(o) => o.id} empty="No outages recorded." cols={[
                { h: "Platform", c: (o) => PLAT[o.component] ?? o.component }, { h: "What", c: (o) => o.title },
                { h: "Status", c: (o) => <Pill s={o.status} /> }, { h: "Started", c: (o) => fmt(o.startedAt) },
                { h: "Lasted", c: (o) => dur(((o.resolvedAt ? +new Date(o.resolvedAt) : Date.now()) - +new Date(o.startedAt)) / 1000) },
              ]} />
            </Card>
          </>
        );
      }}</Loaded>
    </>
  );
}

// ── Maintenance ──────────────────────────────────────────────────────────────
type Maint = { enabled: boolean; mode: "read_only" | "full"; message: string; endsAt: string | null };

export function Maintenance({ me, onChange }: { me: Me; onChange: () => void }) {
  const q = useLoad<{ maintenance: Maint; release: unknown }>("/maintenance");
  const { run, busy } = useAct();
  const [form, setForm] = useState<Maint | null>(null);
  const can = me.permissions.includes("maintenance.write");
  const m = form ?? q.data?.maintenance;
  const save = async (next: Maint) => {
    const turningOn = next.enabled && !q.data?.maintenance.enabled;
    const ok = await run("/maintenance", "PUT", next, {
      ok: next.enabled ? "Maintenance mode is on" : "Maintenance mode is off",
      confirm: turningOn ? {
        title: next.mode === "full" ? "Take Overlay offline?" : "Make Overlay read-only?",
        body: next.mode === "full" ? "Everyone except admins sees the maintenance message; the API answers 503. Sign-in and this console keep working." : "People can browse, but nothing can be saved (the API refuses writes). Sign-in and this console keep working.",
        danger: true, confirm: "Turn on", typeToConfirm: next.mode === "full" ? "OFFLINE" : undefined,
      } : undefined,
    });
    if (ok) { setForm(null); q.reload(); onChange(); }
  };
  return (
    <Loaded q={q}>{() => m && (
      <Grid>
        <Card title="Maintenance mode" actions={<Pill tone={q.data!.maintenance.enabled ? "bad" : "good"}>{q.data!.maintenance.enabled ? (q.data!.maintenance.mode === "full" ? "Offline" : "Read-only") : "Normal"}</Pill>}>
          <form className="c-stack" onSubmit={(e) => { e.preventDefault(); save({ ...m, enabled: true }); }}>
            <Field label="Mode">
              <div className="c-checks">
                <label><input type="radio" name="mode" checked={m.mode === "read_only"} disabled={!can} onChange={() => setForm({ ...m, mode: "read_only" })} /> Read-only (browsing works, saving doesn’t)</label>
                <label><input type="radio" name="mode" checked={m.mode === "full"} disabled={!can} onChange={() => setForm({ ...m, mode: "full" })} /> Full (offline for everyone but admins)</label>
              </div>
            </Field>
            <Field label="Message shown to people"><textarea className="c-input" rows={3} disabled={!can} value={m.message} placeholder="We’re upgrading Overlay. Back in about 20 minutes." onChange={(e) => setForm({ ...m, message: e.target.value })} /></Field>
            <Field label="Expected end (optional)" hint="Shown to people and sent as Retry-After."><input className="c-input" type="datetime-local" disabled={!can}
              value={m.endsAt ? new Date(new Date(m.endsAt).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ""}
              onChange={(e) => setForm({ ...m, endsAt: e.target.value ? new Date(e.target.value).toISOString() : null })} /></Field>
            {can && <div className="c-row">
              <button className="c-btn danger" disabled={busy}>{q.data!.maintenance.enabled ? "Update" : "Turn on maintenance"}</button>
              {q.data!.maintenance.enabled && <button type="button" className="c-btn" disabled={busy} onClick={() => save({ ...m, enabled: false })}>Turn off — back to normal</button>}
            </div>}
            {!can && <p className="c-muted">Your role can’t change maintenance mode.</p>}
          </form>
        </Card>
        <Card title="What keeps working">
          <ul className="c-list">
            <li>Signing in and out</li><li>This admin console (so you can turn it off again)</li>
            <li>Health checks and /api/config, so the Mac app and extension show the message</li><li>Anonymous usage stats</li>
          </ul>
          <p className="c-muted">Apps read the state from /api/config within about 30 seconds and show the message as a banner.</p>
        </Card>
      </Grid>
    )}</Loaded>
  );
}

// ── Export centre ────────────────────────────────────────────────────────────
export function Exports() {
  const q = useLoad<{ datasets: { id: string; title: string }[]; formats: string[]; limit: number }>("/export");
  const [days, setDays] = useState(90);
  const [busy, setBusy] = useState<string | null>(null);
  const { toast } = useUi();
  const go = async (id: string, f: string) => {
    setBusy(id + f);
    const err = await download(`/export/${id}?format=${f}&days=${days}`, `overlay-${id}.${f}`);
    setBusy(null);
    toast(err || "Download started", err ? "bad" : "good");
  };
  const DESC: Record<string, string> = {
    users: "Account, plan, role, coins, country, sign-up and last seen", subscriptions: "Plan, provider, status and renewal dates",
    payments: "Every payment with refunds", revenue: "Gross, refunds and net per month and currency", analytics: "Daily active people, sign-ups and events",
    syncs: "Sync runs with status and errors", feedback: "Ideas, bug reports and ratings", tickets: "Support tickets with response times",
    audit: "Admin and security audit trail", ai: "AI requests per day, provider and model",
  };
  return (
    <Card title="Export centre" sub={`Every export is recorded in the audit log. Up to ${q.data?.limit.toLocaleString() ?? "10,000"} rows each. PDFs are a printable summary table.`}
      actions={<Days value={days} onChange={setDays} options={[7, 30, 90, 365, 3650]} />}>
      <Loaded q={q}>{(d) => (
        <div className="c-exports">
          {d.datasets.map((ds) => (
            <div key={ds.id} className="c-export">
              <div><b>{ds.title}</b><small className="c-muted c-block">{DESC[ds.id]}</small></div>
              <div className="c-row">{d.formats.map((f) => (
                <button key={f} className="c-btn ghost sm" disabled={!!busy} onClick={() => go(ds.id, f)}>{busy === ds.id + f ? "…" : f.toUpperCase()}</button>
              ))}</div>
            </div>
          ))}
        </div>
      )}</Loaded>
    </Card>
  );
}
