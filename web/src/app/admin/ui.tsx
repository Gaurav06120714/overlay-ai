"use client";

// Shared pieces for the admin console: API client, formatting, state hooks, and small components
// (cards, stat tiles, tables, charts with hover tooltips, confirm dialog, toasts). Plain React + SVG.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export const API = "/api/admin";

export type Who = { id: string; handle?: string; displayName?: string | null; email?: string | null; avatarUrl?: string | null };
export type Page<T> = { items: T[]; total: number; skip: number; take: number };
export type Me = {
  ok: boolean; userId: string; email: string | null; role: string; permissions: string[]; envOwner: boolean;
  twoFactor: { enabled: boolean; verified: boolean; required: boolean; orgRequired: boolean };
};

function csrf() {
  return decodeURIComponent(document.cookie.match(/(?:^|; )csrf-token=([^;]*)/)?.[1] ?? "");
}

/** Fetch with one silent session renewal on 401 (the access cookie is short-lived; the refresh cookie is shared). */
export async function call<T>(path: string, init?: RequestInit): Promise<{ status: number; data?: T & { error?: string; need2fa?: boolean; need2faSetup?: boolean } }> {
  const token = csrf();
  const go = () => fetch(API + path, {
    credentials: "include", cache: "no-store", ...init,
    headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...(token ? { "x-csrf-token": token } : {}), ...init?.headers },
  });
  let r: Response;
  try {
    r = await go();
    if (r.status === 401) {
      const body = await r.clone().json().catch(() => ({}));
      if (!body.need2fa && !body.need2faSetup) {
        const ok = await fetch("/api/auth/refresh", { method: "POST", credentials: "include" }).then((x) => x.ok, () => false);
        if (ok) r = await go();
      }
    }
  } catch {
    return { status: 0, data: { error: "Can’t reach the server. Check your connection." } as never };
  }
  const data = await r.json().catch(() => undefined);
  if (r.status === 401 && (data?.need2fa || data?.need2faSetup)) window.dispatchEvent(new CustomEvent("adm:2fa"));
  return { status: r.status, data };
}

export const send = <T,>(path: string, method: string, body?: unknown) =>
  call<T>(path, { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });

/** Load a GET endpoint; reloads when `path` changes. */
export function useLoad<T>(path: string | null, every = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  const reload = useCallback(async () => {
    if (!path) return;
    const n = ++seq.current;
    setLoading(true);
    const r = await call<T>(path);
    if (n !== seq.current) return;
    setLoading(false);
    if (r.status === 200 && r.data) { setData(r.data); setError(null); }
    else setError(r.data?.error || (r.status === 403 ? "Your role can’t see this." : `Couldn’t load (${r.status || "offline"}).`));
  }, [path]);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    if (!every || !path) return;
    const t = setInterval(reload, every);
    return () => clearInterval(t);
  }, [every, path, reload]);
  return { data, error, loading, reload, setData };
}

// ── formatting ───────────────────────────────────────────────────────────────
export const fmt = (s?: string | Date | null) => (s ? new Date(s).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");
export const fmtDay = (s: string) => new Date(s + (s.length === 10 ? "T00:00:00" : "")).toLocaleDateString(undefined, { month: "short", day: "numeric" });
export function ago(s?: string | Date | null) {
  if (!s) return "never";
  const m = Math.round((Date.now() - +new Date(s)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
export const pct = (v: number | null | undefined, d = 0) => (v == null ? "—" : `${(v * 100).toFixed(d)}%`);
export const num = (v: number | null | undefined) => (v == null ? "—" : Math.round(v).toLocaleString());
export const compact = (v: number) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e4 ? `${(v / 1e3).toFixed(1)}k` : v.toLocaleString());
export const money = (minor: number, cur = "USD") => {
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(minor / 100); }
  catch { return `${cur} ${(minor / 100).toLocaleString()}`; }
};
export const dur = (sec?: number | null) => (sec == null ? "—" : sec < 60 ? `${Math.round(sec)}s` : sec < 3600 ? `${Math.round(sec / 60)} min` : `${(sec / 3600).toFixed(1)} h`);
export const name = (u?: Who | null) => (u ? u.displayName || u.handle || u.email || u.id.slice(0, 8) : "—");
export const PLAT: Record<string, string> = { leetcode: "LeetCode", codeforces: "Codeforces", codechef: "CodeChef", hackerrank: "HackerRank" };
export const ROLE_LABEL: Record<string, string> = { owner: "Owner", super_admin: "Super Admin", support: "Support", analyst: "Analyst", moderator: "Moderator" };

/** Series colours (validated for both surfaces); assigned in this order, never cycled past 8. */
export const SERIES = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)", "var(--s7)", "var(--s8)"];

// ── basic components ─────────────────────────────────────────────────────────
export function Avatar({ u, big, sub }: { u: Who; big?: boolean; sub?: ReactNode }) {
  return (
    <div className={`c-who${big ? " big" : ""}`}>
      {u.avatarUrl ? <img src={u.avatarUrl} alt="" referrerPolicy="no-referrer" /> : <span>{name(u)[0]?.toUpperCase()}</span>}
      <div><b>{name(u)}</b><small>{sub ?? (u.email || (u.handle ? "@" + u.handle : ""))}</small></div>
    </div>
  );
}

export function Card({ title, sub, actions, children, className = "", pad = true }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`c-card ${pad ? "" : "nopad"} ${className}`}>
      {(title || actions) && (
        <header className="c-card-h">
          <div>{title && <h2>{title}</h2>}{sub && <p>{sub}</p>}</div>
          {actions && <div className="c-row">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub, tone, delta }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "good" | "bad" | "warn" | ""; delta?: number | null }) {
  return (
    <div className={`c-stat ${tone || ""}`}>
      <span>{label}</span>
      <b>{value}</b>
      <small>
        {delta != null && Number.isFinite(delta) && <i className={delta >= 0 ? "up" : "down"}>{delta >= 0 ? "▲" : "▼"} {Math.abs(delta * 100).toFixed(0)}%</i>}
        {sub}
      </small>
    </div>
  );
}

export const Stats = ({ children }: { children: ReactNode }) => <div className="c-stats">{children}</div>;
export const Grid = ({ children, cols = 2 }: { children: ReactNode; cols?: 2 | 3 | "2-1" }) => <div className={`c-grid g${cols}`}>{children}</div>;

const PILL: Record<string, string> = {
  success: "good", ok: "good", up: "good", active: "good", resolved: "good", done: "good", sent: "good", rewarded: "good", converted: "good",
  partial: "warn", pending: "warn", warning: "warn", planned: "info", in_progress: "info", scheduled: "info", monitoring: "info", identified: "warn", investigating: "bad",
  failed: "bad", expired: "bad", down: "bad", critical: "bad", urgent: "bad", high: "warn", banned: "bad", flagged: "bad", declined: "", closed: "", canceled: "",
  running: "info", queued: "info", open: "info", new: "info", sending: "info", major: "warn", minor: "", info: "info",
};
const PILL_ICON: Record<string, string> = { good: "●", warn: "▲", bad: "■", info: "◆", "": "○" };
export function Pill({ s, tone, children }: { s?: string; tone?: string; children?: ReactNode }) {
  const t = tone ?? PILL[s ?? ""] ?? "";
  return <span className={`c-pill ${t}`}><i aria-hidden="true">{PILL_ICON[t] ?? "○"}</i>{children ?? (s || "").replace(/_/g, " ")}</span>;
}

export function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="c-chips" role="group" aria-label={label}>
      {options.map(([v, l]) => <button key={v || "all"} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

export function Pager({ p, onPage }: { p: { total: number; skip: number; take: number }; onPage: (skip: number) => void }) {
  if (p.total <= p.take) return <p className="c-muted c-pager">{p.total.toLocaleString()} total</p>;
  return (
    <div className="c-pager">
      <span className="c-muted">{p.skip + 1}–{Math.min(p.skip + p.take, p.total)} of {p.total.toLocaleString()}</span>
      <button className="c-btn ghost sm" disabled={p.skip === 0} onClick={() => onPage(Math.max(0, p.skip - p.take))}>← Prev</button>
      <button className="c-btn ghost sm" disabled={p.skip + p.take >= p.total} onClick={() => onPage(p.skip + p.take)}>Next →</button>
    </div>
  );
}

export function Skeleton({ h = 120, rows }: { h?: number; rows?: number }) {
  if (rows) return <div className="c-skel-rows">{Array.from({ length: rows }, (_, i) => <i key={i} className="c-skel" style={{ height: 18 }} />)}</div>;
  return <i className="c-skel" style={{ height: h, display: "block" }} aria-label="Loading" />;
}
export function Empty({ title, children, icon = "◌" }: { title: string; children?: ReactNode; icon?: string }) {
  return <div className="c-empty"><span aria-hidden="true">{icon}</span><b>{title}</b>{children && <p>{children}</p>}</div>;
}
export function ErrorBox({ error, retry }: { error: string; retry?: () => void }) {
  return <div className="c-errbox" role="alert"><b>Couldn’t load this</b><p>{error}</p>{retry && <button className="c-btn ghost sm" onClick={retry}>Try again</button>}</div>;
}
/** Standard loading / error / empty switch for a useLoad result. */
export function Loaded<T>({ q, empty, children, h }: { q: { data: T | null; error: string | null; reload: () => void }; empty?: (d: T) => boolean; children: (d: T) => ReactNode; h?: number }) {
  if (q.error && !q.data) return <ErrorBox error={q.error} retry={q.reload} />;
  if (!q.data) return <Skeleton h={h ?? 160} />;
  if (empty?.(q.data)) return null;
  return <>{children(q.data)}</>;
}

export function Table<T>({ rows, cols, onRow, keyOf, empty = "Nothing here yet." }: {
  rows: T[]; cols: { h: ReactNode; c: (r: T) => ReactNode; cls?: string }[]; onRow?: (r: T) => void; keyOf: (r: T, i: number) => string; empty?: string;
}) {
  if (!rows.length) return <Empty title={empty} />;
  return (
    <div className="c-table-wrap">
      <table className="c-table">
        <thead><tr>{cols.map((c, i) => <th key={i} className={c.cls}>{c.h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={keyOf(r, i)} className={onRow ? "click" : ""} onClick={onRow ? () => onRow(r) : undefined} tabIndex={onRow ? 0 : undefined} onKeyDown={onRow ? (e) => e.key === "Enter" && onRow(r) : undefined}>
              {cols.map((c, j) => <td key={j} className={c.cls}>{c.c(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return <label className="c-field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function Days({ value, onChange, options = [7, 30, 90] }: { value: number; onChange: (d: number) => void; options?: number[] }) {
  return <Chips label="Time range" value={String(value)} onChange={(v) => onChange(Number(v))} options={options.map((d) => [String(d), d >= 365 ? `${d / 365}y` : `${d}d`] as [string, string])} />;
}

export function Drawer({ open, onClose, children, label, wide }: { open: boolean; onClose: () => void; children: ReactNode; label: string; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="c-drawer" role="dialog" aria-modal="true" aria-label={label} onClick={onClose}>
      <aside className={wide ? "wide" : ""} onClick={(e) => e.stopPropagation()}>
        <button className="c-x" onClick={onClose} aria-label="Close">✕</button>
        {children}
      </aside>
    </div>
  );
}

// ── confirm + toast ──────────────────────────────────────────────────────────
type ConfirmOpts = { title: string; body?: ReactNode; confirm?: string; danger?: boolean; typeToConfirm?: string };
type Ctx = { confirm: (o: ConfirmOpts) => Promise<boolean>; toast: (msg: string, tone?: "good" | "bad") => void };
const UiCtx = createContext<Ctx>({ confirm: async () => false, toast: () => {} });
export const useUi = () => useContext(UiCtx);

export function UiProvider({ children }: { children: ReactNode }) {
  const [dlg, setDlg] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const [typed, setTyped] = useState("");
  const [toasts, setToasts] = useState<{ id: number; msg: string; tone: string }[]>([]);
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => { setTyped(""); setDlg({ ...o, resolve }); }), []);
  const toast = useCallback((msg: string, tone: "good" | "bad" = "good") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  const close = (v: boolean) => { dlg?.resolve(v); setDlg(null); };
  const blocked = !!dlg?.typeToConfirm && typed.trim() !== dlg.typeToConfirm;
  const value = useMemo(() => ({ confirm, toast }), [confirm, toast]);
  return (
    <UiCtx.Provider value={value}>
      {children}
      {dlg && (
        <div className="c-modal" role="alertdialog" aria-modal="true" aria-labelledby="c-dlg-t" onClick={() => close(false)}>
          <form className="c-modal-box" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (!blocked) close(true); }}>
            <h3 id="c-dlg-t">{dlg.title}</h3>
            {dlg.body && <div className="c-muted">{dlg.body}</div>}
            {dlg.typeToConfirm && (
              <Field label={`Type ${dlg.typeToConfirm} to confirm`}>
                <input className="c-input" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} />
              </Field>
            )}
            <div className="c-row end">
              <button type="button" className="c-btn ghost" onClick={() => close(false)}>Cancel</button>
              <button className={`c-btn ${dlg.danger ? "danger" : ""}`} disabled={blocked} autoFocus={!dlg.typeToConfirm}>{dlg.confirm || "Confirm"}</button>
            </div>
          </form>
        </div>
      )}
      <div className="c-toasts" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`c-toast ${t.tone}`}>{t.msg}</div>)}</div>
    </UiCtx.Provider>
  );
}

/** Run an admin write with toast feedback; returns true on success. */
export function useAct() {
  const { toast, confirm } = useUi();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (path: string, method: string, body?: unknown, opts?: { ok?: string; confirm?: ConfirmOpts }) => {
    if (opts?.confirm && !(await confirm(opts.confirm))) return false;
    setBusy(true);
    const r = await send<{ ok?: boolean }>(path, method, body);
    setBusy(false);
    if (r.status >= 200 && r.status < 300) { if (opts?.ok !== "") toast(opts?.ok || "Saved"); return r.data ?? true; }
    toast(r.data?.error || `That didn’t work (${r.status || "offline"}).`, "bad");
    return false;
  }, [toast, confirm]);
  return { run, busy };
}

// ── charts ───────────────────────────────────────────────────────────────────
type Series = { name: string; values: (number | null)[]; color?: string };

/** Line / area chart, one y-axis, crosshair + tooltip on hover. x = labels (days). */
export function LineChart({ labels, series, height = 200, area, fmtY = compact, fmtX = fmtDay, yMax }: {
  labels: string[]; series: Series[]; height?: number; area?: boolean; fmtY?: (v: number) => string; fmtX?: (s: string) => string; yMax?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, e.contentRect.width)));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  if (!labels.length) return <Empty title="No data in this range" />;
  const padL = 40, padR = 10, padT = 10, padB = 22, ih = height - padT - padB, iw = w - padL - padR;
  const all = series.flatMap((s) => s.values.filter((v): v is number => v != null));
  const max = yMax ?? niceMax(Math.max(1, ...all));
  const x = (i: number) => padL + (labels.length === 1 ? iw / 2 : (i / (labels.length - 1)) * iw);
  const y = (v: number) => padT + ih - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const step = Math.ceil(labels.length / Math.max(2, Math.floor(iw / 70)));
  const onMove = (e: React.PointerEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - padL) / iw) * (labels.length - 1));
    setHover(Math.max(0, Math.min(labels.length - 1, i)));
  };
  return (
    <div className="c-chart" ref={ref}>
      {series.length > 1 && <Legend items={series.map((s, i) => ({ name: s.name, color: s.color || SERIES[i] }))} />}
      <svg width={w} height={height} onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img"
        aria-label={`${series.map((s) => s.name).join(", ")} over ${labels.length} points`}>
        {ticks.map((t) => (
          <g key={t}><line x1={padL} x2={w - padR} y1={y(t)} y2={y(t)} className="c-grid-l" /><text x={padL - 6} y={y(t) + 4} textAnchor="end" className="c-axis">{fmtY(t)}</text></g>
        ))}
        {labels.map((l, i) => (i % step === 0 || i === labels.length - 1) && (
          <text key={l + i} x={x(i)} y={height - 6} textAnchor="middle" className="c-axis">{fmtX(l)}</text>
        ))}
        {series.map((s, si) => {
          const pts = s.values.map((v, i) => (v == null ? null : [x(i), y(v)] as const));
          const d = pts.reduce((acc, p, i) => (p ? acc + `${acc && pts[i - 1] ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}` : acc), "");
          const col = s.color || SERIES[si];
          const first = pts.findIndex(Boolean), last = pts.length - 1 - [...pts].reverse().findIndex(Boolean);
          return (
            <g key={s.name}>
              {area && first >= 0 && <path d={`${d}L${x(last)},${y(0)}L${x(first)},${y(0)}Z`} fill={col} opacity={series.length > 1 ? 0.08 : 0.14} />}
              <path d={d} fill="none" stroke={col} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {labels.length <= 2 && pts.map((p, i) => p && <circle key={i} cx={p[0]} cy={p[1]} r={4} fill={col} />)}
            </g>
          );
        })}
        {hover != null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + ih} className="c-cross" />
            {series.map((s, si) => s.values[hover] != null && (
              <circle key={s.name} cx={x(hover)} cy={y(s.values[hover]!)} r={4.5} fill={s.color || SERIES[si]} stroke="var(--card)" strokeWidth={2} />
            ))}
          </g>
        )}
      </svg>
      {hover != null && (
        <div className="c-tip" style={{ left: Math.min(w - 170, Math.max(0, x(hover) + 12)), top: 8 }}>
          <b>{fmtX(labels[hover])}</b>
          {series.map((s, si) => (
            <div key={s.name}><i style={{ background: s.color || SERIES[si] }} />{s.name}<span>{s.values[hover] == null ? "—" : fmtY(s.values[hover]!)}</span></div>
          ))}
        </div>
      )}
    </div>
  );
}

function niceMax(v: number) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

export function Legend({ items }: { items: { name: string; color: string }[] }) {
  return <div className="c-legend">{items.map((i) => <span key={i.name}><i style={{ background: i.color }} />{i.name}</span>)}</div>;
}

/** Vertical bars (one series, or stacked when `stack` is given). */
export function Bars({ labels, values, stack, height = 180, fmtY = compact, fmtX = fmtDay, color = SERIES[0] }: {
  labels: string[]; values?: number[]; stack?: Series[]; height?: number; fmtY?: (v: number) => string; fmtX?: (s: string) => string; color?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (!labels.length) return <Empty title="No data in this range" />;
  const layers: Series[] = stack ?? [{ name: "value", values: values ?? [], color }];
  const totals = labels.map((_, i) => layers.reduce((s, l) => s + (l.values[i] ?? 0), 0));
  const max = niceMax(Math.max(1, ...totals));
  const step = Math.ceil(labels.length / 10);
  return (
    <div className="c-chart">
      {stack && stack.length > 1 && <Legend items={stack.map((s, i) => ({ name: s.name, color: s.color || SERIES[i] }))} />}
      <div className="c-bars" style={{ height }} onPointerLeave={() => setHover(null)}>
        <span className="c-bars-max c-axis">{fmtY(max)}</span>
        {labels.map((l, i) => (
          <div key={l + i} className="c-bar" onPointerEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0}
            aria-label={`${fmtX(l)}: ${layers.map((s) => `${stack ? s.name + " " : ""}${fmtY(s.values[i] ?? 0)}`).join(", ")}`}>
            <div className="c-bar-col" style={{ height: `${(totals[i] / max) * 100}%` }}>
              {layers.map((s, si) => (s.values[i] ?? 0) > 0 && <i key={s.name} style={{ flexGrow: s.values[i] ?? 0, background: s.color || (stack ? SERIES[si] : color) }} />)}
            </div>
            <small className="c-axis">{i % step === 0 ? fmtX(l) : ""}</small>
            {hover === i && (
              <div className="c-tip mini">
                <b>{fmtX(l)}</b>
                {layers.map((s, si) => <div key={s.name}>{stack && <i style={{ background: s.color || SERIES[si] }} />}{stack ? s.name : "Total"}<span>{fmtY(s.values[i] ?? 0)}</span></div>)}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Horizontal bar list: label · bar · value. Good for rankings. */
export function BarList({ rows, fmtV = (v: number) => v.toLocaleString(), color = SERIES[0], max }: { rows: { label: ReactNode; value: number; sub?: ReactNode; key?: string }[]; fmtV?: (v: number) => string; color?: string; max?: number }) {
  if (!rows.length) return <Empty title="No data yet" />;
  const m = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="c-barlist">
      {rows.map((r, i) => (
        <li key={r.key ?? i} title={`${typeof r.label === "string" ? r.label : ""} ${fmtV(r.value)}`}>
          <span className="c-bl-l">{r.label}{r.sub && <small> {r.sub}</small>}</span>
          <span className="c-bl-b"><i style={{ width: `${Math.max(1.5, (r.value / m) * 100)}%`, background: color }} /></span>
          <b>{fmtV(r.value)}</b>
        </li>
      ))}
    </ul>
  );
}

/** A part-to-whole bar (better than a pie): segments with a 2px gap, legend with values. */
export function Split({ parts }: { parts: { name: string; value: number; color?: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!total) return <Empty title="No data yet" />;
  return (
    <div className="c-split">
      <div className="c-split-bar">{parts.filter((p) => p.value > 0).map((p) => {
        const i = parts.indexOf(p);
        return <i key={p.name} style={{ flexGrow: p.value, background: p.color || SERIES[i] }} title={`${p.name}: ${p.value.toLocaleString()} (${pct(p.value / total)})`} />;
      })}</div>
      <div className="c-legend">{parts.map((p, i) => <span key={p.name}><i style={{ background: p.color || SERIES[i] }} />{p.name} <b>{p.value.toLocaleString()}</b> <small>{pct(p.value / total)}</small></span>)}</div>
    </div>
  );
}

/** Day-of-week × hour heatmap, one hue light→dark. */
export function Heatmap({ cells }: { cells: { dow: number; hour: number; count: number }[] }) {
  const [hover, setHover] = useState<{ dow: number; hour: number; count: number } | null>(null);
  const grid = new Map(cells.map((c) => [`${c.dow}-${c.hour}`, c.count]));
  const max = Math.max(1, ...cells.map((c) => c.count));
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  if (!cells.length) return <Empty title="No activity in this range" />;
  return (
    <div className="c-heat" onPointerLeave={() => setHover(null)}>
      <div className="c-heat-grid">
        <span />
        {Array.from({ length: 24 }, (_, h) => <small key={h} className="c-axis">{h % 3 === 0 ? h : ""}</small>)}
        {DOW.map((d, dow) => (
          <div key={d} style={{ display: "contents" }}>
            <small className="c-axis">{d}</small>
            {Array.from({ length: 24 }, (_, hour) => {
              const v = grid.get(`${dow}-${hour}`) ?? 0;
              return <i key={hour} onPointerEnter={() => setHover({ dow, hour, count: v })}
                style={{ background: v ? `color-mix(in oklab, var(--s1) ${Math.round(15 + (v / max) * 85)}%, var(--card))` : "var(--raised)" }} />;
            })}
          </div>
        ))}
      </div>
      <p className="c-muted c-heat-cap">{hover ? `${DOW[hover.dow]} ${String(hover.hour).padStart(2, "0")}:00 UTC — ${hover.count.toLocaleString()} events` : "Hover a cell. Times are UTC."}</p>
    </div>
  );
}

/** A tiny inline trend line. */
export function Spark({ values, color = SERIES[0], w = 90, h = 26 }: { values: number[]; color?: string; w?: number; h?: number }) {
  if (values.length < 2) return null;
  const max = Math.max(1, ...values);
  const d = values.map((v, i) => `${i ? "L" : "M"}${((i / (values.length - 1)) * w).toFixed(1)},${(h - 2 - (v / max) * (h - 4)).toFixed(1)}`).join("");
  return <svg width={w} height={h} aria-hidden="true"><path d={d} fill="none" stroke={color} strokeWidth={1.5} /></svg>;
}

/** Download a file from an admin endpoint (keeps cookies + CSRF; falls back to an error toast). */
export async function download(path: string, fallbackName: string): Promise<string | null> {
  const r = await fetch(API + path, { credentials: "include", cache: "no-store" }).catch(() => null);
  if (!r || !r.ok) {
    const j = r ? await r.json().catch(() => ({})) : {};
    return (j as { error?: string }).error || `Export failed (${r?.status ?? "offline"})`;
  }
  const blob = await r.blob();
  const cd = r.headers.get("Content-Disposition") || "";
  const fname = /filename="([^"]+)"/.exec(cd)?.[1] || fallbackName;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = fname; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return null;
}
