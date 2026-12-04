"use client";

// Security & access: my account (2FA), team & roles (RBAC), security centre, audit log, feature flags.
import { useState } from "react";
import {
  Avatar, Card, Chips, Empty, Field, Grid, Loaded, Pager, Pill, Stat, Stats, Table, ago, fmt, name, send, useAct, useLoad, useUi,
  ROLE_LABEL, type Me, type Page, type Who,
} from "../ui";

// ── 2FA: shared between the gate and My account ─────────────────────────────
export function TwoFactorSetup({ onDone }: { onDone: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const start = async () => {
    setErr("");
    const r = await send<{ secret: string; uri: string }>("/2fa/setup", "POST", {});
    if (r.status === 200 && r.data) setSetup(r.data); else setErr(r.data?.error || "Couldn’t start setup.");
  };
  const enable = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    const r = await send("/2fa/enable", "POST", { code: code.replace(/\s/g, "") });
    if (r.status === 200) onDone(); else setErr(r.data?.error || "That code didn’t match.");
  };
  if (!setup) return (
    <div className="c-stack">
      <p className="c-muted">Use an authenticator app (1Password, Google Authenticator, Authy…). You’ll enter a 6-digit code when you sign in to the console.</p>
      <div><button className="c-btn" onClick={start}>Set up two-factor</button></div>
      {err && <p className="c-err">{err}</p>}
    </div>
  );
  return (
    <form className="c-stack" onSubmit={enable}>
      <ol className="c-steps">
        <li>In your authenticator app, add an account with this key (or open the link on your phone):
          <code className="c-code">{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</code>
          <a className="c-link" href={setup.uri}>Open in authenticator</a>
        </li>
        <li>Enter the 6-digit code it shows.</li>
      </ol>
      <Field label="Code"><input className="c-input otp" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} autoFocus /></Field>
      <div><button className="c-btn" disabled={code.replace(/\s/g, "").length < 6}>Turn on 2FA</button></div>
      {err && <p className="c-err">{err}</p>}
    </form>
  );
}

export function TwoFactorVerify({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    const r = await send("/2fa/verify", "POST", { code: code.replace(/\s/g, "") });
    setBusy(false);
    if (r.status === 200) onDone(); else { setErr(r.data?.error || "Wrong code."); setCode(""); }
  };
  return (
    <form className="c-stack" onSubmit={go}>
      <Field label="6-digit code from your authenticator app">
        <input className="c-input otp" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
      </Field>
      <div><button className="c-btn" disabled={busy || code.replace(/\s/g, "").length < 6}>{busy ? "Checking…" : "Verify"}</button></div>
      {err && <p className="c-err">{err}</p>}
    </form>
  );
}

export function Account({ me, reloadMe }: { me: Me; reloadMe: () => void }) {
  const { toast } = useUi();
  const [code, setCode] = useState("");
  const [off, setOff] = useState(false);
  const disable = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await send("/2fa/disable", "POST", { code });
    if (r.status === 200) { toast("Two-factor turned off"); setOff(false); setCode(""); reloadMe(); }
    else toast(r.data?.error || "Wrong code", "bad");
  };
  return (
    <Grid>
      <Card title="Your access">
        <dl className="c-dl">
          <dt>Signed in as</dt><dd>{me.email}</dd>
          <dt>Role</dt><dd><Pill tone="info">{ROLE_LABEL[me.role] ?? me.role}</Pill>{me.envOwner && <small className="c-muted"> · set in ADMIN_EMAILS</small>}</dd>
          <dt>Permissions</dt><dd className="c-perms">{me.permissions.map((p) => <code key={p}>{p}</code>)}</dd>
        </dl>
      </Card>
      <Card title="Two-factor authentication" sub={me.twoFactor.orgRequired ? "Required for everyone on the team." : "Recommended for every admin."}>
        {me.twoFactor.enabled ? (
          <div className="c-stack">
            <p><Pill s="active">On</Pill> <span className="c-muted">This sign-in is verified for 12 hours.</span></p>
            {!off ? <div><button className="c-btn ghost" onClick={() => setOff(true)} disabled={me.twoFactor.orgRequired}>Turn off</button>
              {me.twoFactor.orgRequired && <small className="c-muted"> The team requires 2FA.</small>}</div> : (
              <form className="c-row" onSubmit={disable}>
                <input className="c-input otp" placeholder="Current code" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
                <button className="c-btn danger" disabled={code.length < 6}>Turn off 2FA</button>
                <button type="button" className="c-btn ghost" onClick={() => setOff(false)}>Cancel</button>
              </form>
            )}
          </div>
        ) : <TwoFactorSetup onDone={() => { toast("Two-factor is on"); reloadMe(); }} />}
      </Card>
    </Grid>
  );
}

// ── Team & roles ─────────────────────────────────────────────────────────────
type TeamRow = { user: Who & { lastSeenAt?: string | null }; role: string; envOwner: boolean; totpEnabled: boolean; createdAt: string | null };
type TeamRes = { items: TeamRow[]; roles: string[]; permissions: string[]; rolePermissions: Record<string, string[]> };

export function Team({ me }: { me: Me }) {
  const q = useLoad<TeamRes>("/admins");
  const { run, busy } = useAct();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("support");
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run("/admins", "POST", { email, role }, { ok: "Access granted", confirm: { title: `Give ${email} the ${ROLE_LABEL[role]} role?`, body: "They get console access with that role’s permissions the next time they open the console." } })) { setEmail(""); q.reload(); }
  };
  const remove = async (r: TeamRow) => {
    if (await run(`/admins/${r.user.id}`, "DELETE", undefined, { ok: "Access removed", confirm: { title: `Remove ${name(r.user)} from the console?`, body: "They are locked out of the console straight away. Their Overlay account is not affected.", danger: true, confirm: "Remove access" } })) q.reload();
  };
  return (
    <>
      <Card title="Team" sub="Who can open the console, and what their role allows." actions={<span className="c-muted">{q.data?.items.length ?? "…"} members</span>}>
        <Loaded q={q}>{(d) => (
          <Table rows={d.items} keyOf={(r) => r.user.id} cols={[
            { h: "Person", c: (r) => <Avatar u={r.user} /> },
            { h: "Role", c: (r) => <><Pill tone={r.role === "owner" ? "warn" : "info"}>{ROLE_LABEL[r.role] ?? r.role}</Pill>{r.envOwner && <small className="c-muted"> env</small>}</> },
            { h: "2FA", c: (r) => r.totpEnabled ? <Pill s="active">On</Pill> : <Pill tone="warn">Off</Pill> },
            { h: "Last seen", c: (r) => ago(r.user.lastSeenAt) },
            { h: "Added", c: (r) => (r.createdAt ? fmt(r.createdAt) : "—") },
            { h: "", c: (r) => !r.envOwner && r.user.id !== me.userId && <button className="c-btn ghost sm" disabled={busy} onClick={() => remove(r)}>Remove</button> },
          ]} />
        )}</Loaded>
      </Card>
      <Grid>
        <Card title="Add someone" sub="They must have signed in to Overlay once.">
          <form className="c-stack" onSubmit={add}>
            <Field label="Email"><input className="c-input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" /></Field>
            <Field label="Role" hint="You can only grant roles below your own (owners can grant any).">
              <select className="c-input" value={role} onChange={(e) => setRole(e.target.value)}>
                {(q.data?.roles ?? ["support", "analyst", "moderator", "super_admin", "owner"]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r] ?? r}</option>)}
              </select>
            </Field>
            <div><button className="c-btn" disabled={busy || !email}>Grant access</button></div>
          </form>
        </Card>
        <Card title="What each role can do">
          <Loaded q={q}>{(d) => (
            <div className="c-table-wrap">
              <table className="c-table c-matrix">
                <thead><tr><th>Permission</th>{d.roles.map((r) => <th key={r}>{ROLE_LABEL[r]}</th>)}</tr></thead>
                <tbody>{d.permissions.map((p) => (
                  <tr key={p}><td><code>{p}</code></td>{d.roles.map((r) => <td key={r} aria-label={d.rolePermissions[r]?.includes(p) ? "yes" : "no"}>{d.rolePermissions[r]?.includes(p) ? "✓" : ""}</td>)}</tr>
                ))}</tbody>
              </table>
            </div>
          )}</Loaded>
        </Card>
      </Grid>
    </>
  );
}

// ── Security centre ──────────────────────────────────────────────────────────
type SecEvent = { id: string; ip: string | null; metadata: { kind?: string; severity?: string; [k: string]: unknown }; createdAt: string; user: Who | null };
type SecRes = Page<SecEvent> & {
  adminSessions: { id: string; createdAt: string; expiresAt: string; userAgent: string | null; ip: string | null; user: Who }[];
  last7d: { kind: string; count: number }[]; settings: { require2fa?: boolean };
};
const KIND_LABEL: Record<string, string> = {
  suspicious_login: "Suspicious sign-in", "2fa_failed": "Wrong 2FA code", "2fa_enabled": "2FA turned on", "2fa_disabled": "2FA turned off",
  admin_role_changed: "Role changed", admin_removed: "Access removed", session_revoked: "Session revoked", security_settings: "Security settings changed",
};

export function Security({ me }: { me: Me }) {
  const [sev, setSev] = useState<"" | "warning" | "critical" | "info">("");
  const [skip, setSkip] = useState(0);
  const q = useLoad<SecRes>(`/security?severity=${sev}&skip=${skip}`, 60000);
  const { run, busy } = useAct();
  const isOwner = me.role === "owner";
  const toggle2fa = async (on: boolean) => {
    if (await run("/security/settings", "PUT", { require2fa: on }, { ok: on ? "2FA now required" : "2FA no longer required", confirm: on
      ? { title: "Require 2FA for the whole team?", body: "Anyone without 2FA must set it up before they can use the console again." }
      : { title: "Stop requiring 2FA?", body: "Admins without 2FA will be able to use the console with just their sign-in.", danger: true } })) q.reload();
  };
  const revoke = async (id: string, who: string) => {
    if (await run(`/sessions/${id}`, "DELETE", undefined, { ok: "Signed out", confirm: { title: `Sign ${who} out of this device?`, danger: true, confirm: "Sign out" } })) q.reload();
  };
  return (
    <Loaded q={q}>{(d) => (
      <>
        <Stats>
          <Stat label="Events, 7 days" value={d.last7d.reduce((s, x) => s + x.count, 0)} />
          <Stat label="Suspicious sign-ins" value={d.last7d.find((x) => x.kind === "suspicious_login")?.count ?? 0} tone={d.last7d.find((x) => x.kind === "suspicious_login")?.count ? "warn" : ""} sub="7 days" />
          <Stat label="Wrong 2FA codes" value={d.last7d.find((x) => x.kind === "2fa_failed")?.count ?? 0} sub="7 days" />
          <Stat label="Admin sessions" value={d.adminSessions.length} sub="signed in now" />
          <Stat label="Team 2FA" value={d.settings.require2fa ? "Required" : "Optional"} tone={d.settings.require2fa ? "good" : "warn"} />
        </Stats>
        <Card title="Policy" sub="Suspicious sign-ins (new network + new device, a new country, or many accounts from one IP) are logged here and emailed to the person.">
          <label className="c-switch">
            <input type="checkbox" checked={!!d.settings.require2fa} disabled={!isOwner || busy} onChange={(e) => toggle2fa(e.target.checked)} />
            <span>Require two-factor authentication for every admin</span>
          </label>
          {!isOwner && <p className="c-muted">Only owners can change this.</p>}
        </Card>
        <Card title="Security events" actions={<Chips value={sev} onChange={(v) => { setSev(v); setSkip(0); }} options={[["", "All"], ["critical", "Critical"], ["warning", "Warning"], ["info", "Info"]]} />}>
          <Table rows={d.items} keyOf={(r) => r.id} empty="No security events." cols={[
            { h: "Event", c: (r) => <><Pill s={r.metadata.severity || "info"}>{KIND_LABEL[r.metadata.kind ?? ""] ?? r.metadata.kind}</Pill></> },
            { h: "Account", c: (r) => (r.user ? <Avatar u={r.user} /> : "—") },
            { h: "Details", c: (r) => <span className="c-mono c-clip">{detail(r.metadata)}</span> },
            { h: "IP", c: (r) => r.ip || "—" },
            { h: "When", c: (r) => <span title={fmt(r.createdAt)}>{ago(r.createdAt)}</span> },
          ]} />
          <Pager p={d} onPage={setSkip} />
        </Card>
        <Card title="Admin sessions" sub="Every device where someone on the team is signed in.">
          <Table rows={d.adminSessions} keyOf={(r) => r.id} empty="No active admin sessions." cols={[
            { h: "Person", c: (r) => <Avatar u={r.user} /> },
            { h: "Device", c: (r) => <span className="c-clip">{device(r.userAgent)}</span> },
            { h: "IP", c: (r) => r.ip || "—" },
            { h: "Signed in", c: (r) => ago(r.createdAt) },
            { h: "", c: (r) => me.permissions.includes("admins.manage") && <button className="c-btn ghost sm" disabled={busy} onClick={() => revoke(r.id, name(r.user))}>Sign out</button> },
          ]} />
        </Card>
      </>
    )}</Loaded>
  );
}

function detail(m: Record<string, unknown>) {
  const { kind: _k, severity: _s, ...rest } = m;
  void _k; void _s;
  const parts = Object.entries(rest).filter(([, v]) => v != null && v !== "").map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : v}`);
  return parts.join(" · ") || "—";
}
export function device(ua?: string | null) {
  if (!ua) return "Unknown";
  const os = /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Linux/.test(ua) ? "Linux" : "";
  const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : /Electron|Overlay/.test(ua) ? "Overlay app" : "";
  return [br, os].filter(Boolean).join(" on ") || ua.slice(0, 40);
}

// ── Audit log ────────────────────────────────────────────────────────────────
type AuditRow = { id: string; action: string; targetType: string | null; targetId: string | null; ip: string | null; metadata: { what?: string; role?: string; before?: unknown; after?: unknown; [k: string]: unknown }; createdAt: string; user: Who | null };

export function Audit({ onUser }: { onUser: (id: string) => void }) {
  const [action, setAction] = useState<"admin" | "security" | "login" | "">("admin");
  const [text, setText] = useState("");
  const [skip, setSkip] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const q = useLoad<Page<AuditRow>>(`/audit?action=${action}&q=${encodeURIComponent(text)}&skip=${skip}`);
  return (
    <Card title="Audit log" sub="Every admin change, with the value before and after. Click a row to see the change."
      actions={<>
        <input className="c-input sm" placeholder="Search action or target id" value={text} onChange={(e) => { setText(e.target.value); setSkip(0); }} />
        <Chips value={action} onChange={(v) => { setAction(v); setSkip(0); }} options={[["admin", "Admin actions"], ["security", "Security"], ["login", "Sign-ins"], ["", "Everything"]]} />
      </>}>
      <Loaded q={q}>{(d) => (
        <>
          <div className="c-table-wrap">
            <table className="c-table">
              <thead><tr><th>Who</th><th>Action</th><th>Target</th><th>Role</th><th>IP</th><th>When</th></tr></thead>
              <tbody>{d.items.length === 0 ? <tr><td colSpan={6}><Empty title="No entries match." /></td></tr> : d.items.map((a) => (
                <FragmentRow key={a.id} a={a} open={open === a.id} toggle={() => setOpen(open === a.id ? null : a.id)} onUser={onUser} />
              ))}</tbody>
            </table>
          </div>
          <Pager p={d} onPage={setSkip} />
        </>
      )}</Loaded>
    </Card>
  );
}

function FragmentRow({ a, open, toggle, onUser }: { a: AuditRow; open: boolean; toggle: () => void; onUser: (id: string) => void }) {
  const m = a.metadata || {};
  const hasDiff = "before" in m || "after" in m;
  return (
    <>
      <tr className="click" onClick={toggle} aria-expanded={open}>
        <td>{a.user ? <Avatar u={a.user} /> : <span className="c-muted">system</span>}</td>
        <td><Pill tone={a.action === "security" ? "warn" : "info"}>{m.what || (m.kind as string) || a.action}</Pill></td>
        <td>{a.targetType ? <>{a.targetType}{a.targetId && <> · {a.targetType === "user" ? <button className="c-link" onClick={(e) => { e.stopPropagation(); onUser(a.targetId!); }}>{a.targetId.slice(0, 10)}…</button> : <span className="c-mono">{a.targetId.slice(0, 24)}</span>}</>}</> : "—"}</td>
        <td>{m.role ? ROLE_LABEL[m.role] ?? m.role : "—"}</td>
        <td>{a.ip || "—"}</td>
        <td title={fmt(a.createdAt)}>{ago(a.createdAt)}</td>
      </tr>
      {open && (
        <tr className="c-subrow"><td colSpan={6}>
          {hasDiff ? <Diff before={m.before} after={m.after} /> : <pre className="c-pre">{JSON.stringify(m, null, 2)}</pre>}
        </td></tr>
      )}
    </>
  );
}

/** Before/after: changed keys highlighted. */
export function Diff({ before, after }: { before: unknown; after: unknown }) {
  const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
  const b = obj(before), a = obj(after);
  if (!b && !a) return <div className="c-diff"><div><small>Before</small><code>{show(before)}</code></div><div><small>After</small><code>{show(after)}</code></div></div>;
  const keys = [...new Set([...Object.keys(b ?? {}), ...Object.keys(a ?? {})])].filter((k) => !["updatedAt", "createdAt"].includes(k));
  const changed = keys.filter((k) => JSON.stringify(b?.[k]) !== JSON.stringify(a?.[k]));
  const rows = changed.length ? changed : keys;
  return (
    <table className="c-difft">
      <thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead>
      <tbody>{rows.map((k) => <tr key={k}><td>{k}</td><td className="was">{show(b?.[k])}</td><td className="now">{show(a?.[k])}</td></tr>)}</tbody>
    </table>
  );
}
const show = (v: unknown) => (v === undefined || v === null ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

// ── Feature flags & remote config ────────────────────────────────────────────
export type Flag = {
  key: string; enabled: boolean; description: string | null; killSwitch: boolean; rolloutPercent: number; plans: string[]; userIds: string[];
  betaOnly: boolean; clients: string[]; startsAt: string | null; endsAt: string | null; updatedAt: string; updatedBy: string | null;
};
const blank: Flag = { key: "", enabled: true, description: "", killSwitch: false, rolloutPercent: 100, plans: [], userIds: [], betaOnly: false, clients: [], startsAt: null, endsAt: null, updatedAt: "", updatedBy: null };

export function Flags({ me }: { me: Me }) {
  const q = useLoad<{ items: Flag[]; users: number; betaTesters: number }>("/flags");
  const [edit, setEdit] = useState<Flag | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [preview, setPreview] = useState<{ key: string; reached: number; sample: number; percent: number } | null>(null);
  const { run, busy } = useAct();
  const can = me.permissions.includes("flags.write");
  const kill = async (f: Flag) => {
    const on = !f.killSwitch;
    if (await run(`/flags/${f.key}/kill`, "POST", { on }, { ok: on ? `${f.key} switched off everywhere` : `${f.key} restored`, confirm: on
      ? { title: `Kill ${f.key}?`, body: "Switches it off for everyone on every client within ~30 seconds, whatever its other rules.", danger: true, confirm: "Kill switch" }
      : { title: `Restore ${f.key}?`, body: "Its normal rollout rules apply again." } })) q.reload();
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!edit) return;
    if (await run(`/flags/${edit.key}`, "PUT", edit, { ok: isNew ? "Flag created" : "Flag saved" })) { setEdit(null); q.reload(); }
  };
  const del = async (f: Flag) => {
    if (await run(`/flags/${f.key}`, "DELETE", undefined, { ok: "Flag deleted", confirm: { title: `Delete ${f.key}?`, body: "Apps fall back to their built-in default for this flag.", danger: true, confirm: "Delete", typeToConfirm: f.key } })) { setEdit(null); q.reload(); }
  };
  const doPreview = async (key: string) => {
    const r = await send<{ reached: number; sample: number; percent: number }>(`/flags/${key}/preview`, "GET");
    if (r.data) setPreview({ key, ...r.data });
  };
  return (
    <>
      <Card title="Feature flags" sub="Remote config for the web app, the Mac app and the extension. Apps cache the last values and use their built-in defaults when offline."
        actions={can && <button className="c-btn" onClick={() => { setEdit({ ...blank }); setIsNew(true); }}>New flag</button>}>
        <Loaded q={q}>{(d) => d.items.length === 0 ? <Empty title="No flags yet" icon="⚑">Create one to roll a feature out gradually or switch it off remotely.</Empty> : (
          <Table rows={d.items} keyOf={(f) => f.key} onRow={(f) => { setEdit({ ...f }); setIsNew(false); setPreview(null); }} cols={[
            { h: "Flag", c: (f) => <div><code className="c-key">{f.key}</code>{f.description && <small className="c-muted c-block">{f.description}</small>}</div> },
            { h: "State", c: (f) => f.killSwitch ? <Pill tone="bad">Killed</Pill> : f.enabled ? <Pill s="active">On</Pill> : <Pill tone="">Off</Pill> },
            { h: "Rollout", c: (f) => <div className="c-meter"><i style={{ width: `${f.rolloutPercent}%` }} /><span>{f.rolloutPercent}%</span></div> },
            { h: "Targeting", c: (f) => <span className="c-muted">{targeting(f)}</span> },
            { h: "Updated", c: (f) => ago(f.updatedAt) },
            { h: "", c: (f) => can && <button className={`c-btn sm ${f.killSwitch ? "ghost" : "danger"}`} disabled={busy} onClick={(e) => { e.stopPropagation(); kill(f); }}>{f.killSwitch ? "Restore" : "Kill"}</button> },
          ]} />
        )}</Loaded>
        {q.data && <p className="c-muted c-foot">{q.data.users.toLocaleString()} people · {q.data.betaTesters.toLocaleString()} beta testers (mark testers from a person’s drawer)</p>}
      </Card>

      {edit && (
        <Card title={isNew ? "New flag" : <>Edit <code>{edit.key}</code></>} actions={<button className="c-btn ghost sm" onClick={() => setEdit(null)}>Close</button>}>
          <form className="c-form" onSubmit={save}>
            <div className="c-form-grid">
              <Field label="Key" hint="lowercase, e.g. new_coach_ui"><input className="c-input" required pattern="[a-z][a-z0-9_.\-]{1,48}" value={edit.key} disabled={!isNew} onChange={(e) => setEdit({ ...edit, key: e.target.value })} /></Field>
              <Field label="Description"><input className="c-input" value={edit.description ?? ""} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
              <Field label={`Rollout: ${edit.rolloutPercent}% of matching people`} hint="Stable per person: raising the % only adds people.">
                <input type="range" min={0} max={100} value={edit.rolloutPercent} onChange={(e) => setEdit({ ...edit, rolloutPercent: Number(e.target.value) })} />
              </Field>
              <Field label="Clients" hint="None ticked = all clients">
                <div className="c-checks">{["web", "mac", "extension"].map((c) => <label key={c}><input type="checkbox" checked={edit.clients.includes(c)} onChange={(e) => setEdit({ ...edit, clients: e.target.checked ? [...edit.clients, c] : edit.clients.filter((x) => x !== c) })} /> {c}</label>)}</div>
              </Field>
              <Field label="Plans" hint="None ticked = every plan">
                <div className="c-checks">{["free", "pro", "max"].map((c) => <label key={c}><input type="checkbox" checked={edit.plans.includes(c)} onChange={(e) => setEdit({ ...edit, plans: e.target.checked ? [...edit.plans, c] : edit.plans.filter((x) => x !== c) })} /> {c}</label>)}</div>
              </Field>
              <Field label="Audience">
                <div className="c-checks">
                  <label><input type="checkbox" checked={edit.enabled} onChange={(e) => setEdit({ ...edit, enabled: e.target.checked })} /> Enabled</label>
                  <label><input type="checkbox" checked={edit.betaOnly} onChange={(e) => setEdit({ ...edit, betaOnly: e.target.checked })} /> Beta testers only</label>
                </div>
              </Field>
              <Field label="Starts"><input className="c-input" type="datetime-local" value={local(edit.startsAt)} onChange={(e) => setEdit({ ...edit, startsAt: e.target.value ? new Date(e.target.value).toISOString() : null })} /></Field>
              <Field label="Ends"><input className="c-input" type="datetime-local" value={local(edit.endsAt)} onChange={(e) => setEdit({ ...edit, endsAt: e.target.value ? new Date(e.target.value).toISOString() : null })} /></Field>
              <Field label="Always on for these user ids" hint="One per line or comma-separated (internal testers).">
                <textarea className="c-input" rows={3} value={edit.userIds.join("\n")} onChange={(e) => setEdit({ ...edit, userIds: e.target.value.split(/[\s,]+/).filter(Boolean) })} />
              </Field>
            </div>
            <div className="c-row">
              {can && <button className="c-btn" disabled={busy || !edit.key}>{isNew ? "Create flag" : "Save changes"}</button>}
              {!isNew && <button type="button" className="c-btn ghost" onClick={() => doPreview(edit.key)}>Preview reach</button>}
              {!isNew && can && <button type="button" className="c-btn danger" onClick={() => del(edit)}>Delete</button>}
              {preview?.key === edit.key && <span className="c-muted">Saved rules reach <b>{preview.reached.toLocaleString()}</b> of the latest {preview.sample.toLocaleString()} people ({preview.percent}%).</span>}
            </div>
          </form>
        </Card>
      )}
    </>
  );
}
const local = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
function targeting(f: Flag) {
  const t = [];
  if (f.clients.length) t.push(f.clients.join("/"));
  if (f.plans.length) t.push(f.plans.join("/"));
  if (f.betaOnly) t.push("beta only");
  if (f.userIds.length) t.push(`+${f.userIds.length} people`);
  if (f.startsAt || f.endsAt) t.push(`${f.startsAt ? fmt(f.startsAt) : "now"} → ${f.endsAt ? fmt(f.endsAt) : "∞"}`);
  return t.join(" · ") || "everyone";
}
