"use client";

// Customers: support centre, feedback, announcements, referrals & coupons.
import { useState } from "react";
import {
  API, Avatar, BarList, Bars, Card, Chips, Drawer, Empty, Field, Grid, Loaded, Pager, Pill, Stat, Stats, Table,
  SERIES, ago, fmt, fmtDay, name, num, pct, useAct, useLoad, useUi, type Me, type Page, type Who,
} from "../ui";

// ── Support centre ───────────────────────────────────────────────────────────
type Ticket = {
  id: string; number: number; subject: string; category: string; priority: string; status: string; email: string | null; source: string; appVersion: string | null;
  createdAt: string; updatedAt: string; firstResponseAt: string | null; resolvedAt: string | null; user: Who | null; assignee: Who | null; assigneeId: string | null;
  _count?: { messages: number };
};
type TicketMsg = { id: string; body: string; fromStaff: boolean; internal: boolean; createdAt: string; author: Who | null; attachments: { id: string; name: string; mime: string; size: number }[] };
type SupportList = Page<Ticket> & { stats: { byStatus: Record<string, number>; avgFirstResponseHours: number | null; avgResolutionHours: number | null } };
const hrs = (h: number | null) => (h == null ? "—" : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} d`);

export function Support({ me, onUser }: { me: Me; onUser: (id: string) => void }) {
  const [status, setStatus] = useState<"active" | "open" | "pending" | "resolved" | "closed" | "">("active");
  const [priority, setPriority] = useState("");
  const [mine, setMine] = useState(false);
  const [text, setText] = useState("");
  const [skip, setSkip] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const q = useLoad<SupportList>(`/support?status=${status}&priority=${priority}&mine=${mine ? 1 : 0}&q=${encodeURIComponent(text)}&skip=${skip}`, 60000);
  const s = q.data?.stats;
  return (
    <>
      {s && <Stats>
        <Stat label="Open" value={num(s.byStatus.open ?? 0)} tone={(s.byStatus.open ?? 0) > 0 ? "warn" : "good"} sub="waiting on us" />
        <Stat label="Pending" value={num(s.byStatus.pending ?? 0)} sub="waiting on customer" />
        <Stat label="Resolved" value={num((s.byStatus.resolved ?? 0) + (s.byStatus.closed ?? 0))} />
        <Stat label="First response" value={hrs(s.avgFirstResponseHours)} sub="average, 30 days" />
        <Stat label="Resolution" value={hrs(s.avgResolutionHours)} sub="average, 30 days" />
      </Stats>}
      <Card title="Tickets" actions={<>
        <input className="c-input sm" placeholder="Search subject, email or #" value={text} onChange={(e) => { setText(e.target.value); setSkip(0); }} />
        <label className="c-check"><input type="checkbox" checked={mine} onChange={(e) => { setMine(e.target.checked); setSkip(0); }} /> Assigned to me</label>
      </>}>
        <div className="c-filters">
          <Chips label="Status" value={status} onChange={(v) => { setStatus(v); setSkip(0); }} options={[["active", "Open & pending"], ["open", "Open"], ["pending", "Pending"], ["resolved", "Resolved"], ["closed", "Closed"], ["", "All"]]} />
          <Chips label="Priority" value={priority} onChange={(v) => { setPriority(v); setSkip(0); }} options={[["", "Any priority"], ["urgent", "Urgent"], ["high", "High"], ["normal", "Normal"], ["low", "Low"]]} />
        </div>
        <Loaded q={q}>{(d) => (
          <>
            <Table rows={d.items} keyOf={(t) => t.id} onRow={(t) => setOpen(t.id)} empty="No tickets here. 🎉" cols={[
              { h: "#", c: (t) => <span className="c-mono">#{t.number}</span> },
              { h: "Subject", c: (t) => <div><b className="c-clip">{t.subject}</b><small className="c-muted c-block">{t.user ? name(t.user) : t.email} · {t.category} · {t.source}{t.appVersion ? ` ${t.appVersion}` : ""}</small></div> },
              { h: "Status", c: (t) => <Pill s={t.status} /> },
              { h: "Priority", c: (t) => <Pill s={t.priority} /> },
              { h: "Assignee", c: (t) => (t.assignee ? name(t.assignee) : <span className="c-muted">—</span>) },
              { h: "Msgs", c: (t) => t._count?.messages ?? 0, cls: "num" },
              { h: "Updated", c: (t) => ago(t.updatedAt) },
            ]} />
            <Pager p={d} onPage={setSkip} />
          </>
        )}</Loaded>
      </Card>
      <Drawer open={!!open} onClose={() => { setOpen(null); q.reload(); }} label="Ticket" wide>
        {open && <TicketView id={open} me={me} onUser={onUser} />}
      </Drawer>
    </>
  );
}

function TicketView({ id, me, onUser }: { id: string; me: Me; onUser: (id: string) => void }) {
  const q = useLoad<{ ticket: Ticket & { messages: TicketMsg[] }; staff: Who[] }>(`/support/${id}`);
  const { run, busy } = useAct();
  const { toast } = useUi();
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [after, setAfter] = useState("pending");
  const [files, setFiles] = useState<{ name: string; mime: string; data: string }[]>([]);
  const can = me.permissions.includes("support.write");
  const patch = async (data: Record<string, unknown>) => { if (await run(`/support/${id}`, "PATCH", data, { ok: "Updated" })) q.reload(); };
  const reply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run(`/support/${id}/reply`, "POST", { body, internal, status: after, attachments: files }, { ok: internal ? "Note added" : "Reply sent" })) { setBody(""); setFiles([]); q.reload(); }
  };
  const pick = async (list: FileList | null) => {
    if (!list) return;
    const out: typeof files = [];
    for (const f of Array.from(list).slice(0, 5)) {
      if (f.size > 3 * 1024 * 1024) { toast(`${f.name} is over 3 MB`, "bad"); continue; }
      out.push({ name: f.name, mime: f.type || "application/octet-stream", data: await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(f); }) });
    }
    setFiles(out);
  };
  const dl = async (a: { id: string; name: string }) => {
    const r = await fetch(`${API}/support/attachments/${a.id}`, { credentials: "include" });
    if (!r.ok) return toast("Couldn’t download", "bad");
    const url = URL.createObjectURL(await r.blob());
    const el = document.createElement("a"); el.href = url; el.download = a.name; el.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  return (
    <Loaded q={q}>{({ ticket: t, staff }) => (
      <div className="c-ticket">
        <p className="c-muted c-mono">#{t.number} · opened {fmt(t.createdAt)} · {t.source}{t.appVersion ? ` ${t.appVersion}` : ""}</p>
        <h2>{t.subject}</h2>
        <div className="c-row start">
          {t.user ? <button className="c-plain" onClick={() => onUser(t.user!.id)}><Avatar u={t.user} /></button> : <span>{t.email}</span>}
        </div>
        <div className="c-form-grid four">
          <Field label="Status"><select className="c-input" disabled={!can} value={t.status} onChange={(e) => patch({ status: e.target.value })}>{["open", "pending", "resolved", "closed"].map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Priority"><select className="c-input" disabled={!can} value={t.priority} onChange={(e) => patch({ priority: e.target.value })}>{["low", "normal", "high", "urgent"].map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Category"><select className="c-input" disabled={!can} value={t.category} onChange={(e) => patch({ category: e.target.value })}>{["support", "bug", "billing", "account", "other"].map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Assignee"><select className="c-input" disabled={!can} value={t.assigneeId ?? ""} onChange={(e) => patch({ assigneeId: e.target.value || null })}>
            <option value="">Unassigned</option>{[...staff, ...(staff.some((s) => s.id === me.userId) ? [] : [{ id: me.userId, email: me.email, displayName: "Me" }])].map((s) => <option key={s.id} value={s.id}>{name(s)}</option>)}
          </select></Field>
        </div>
        <ol className="c-thread">
          {t.messages.map((m) => (
            <li key={m.id} className={m.internal ? "note" : m.fromStaff ? "staff" : "customer"}>
              <header><b>{m.author ? name(m.author) : m.fromStaff ? "Staff" : t.email || "Customer"}</b>
                {m.internal && <Pill tone="warn">internal note</Pill>}<time>{fmt(m.createdAt)}</time></header>
              <p>{m.body}</p>
              {m.attachments.length > 0 && <div className="c-row start">{m.attachments.map((a) => <button key={a.id} className="c-btn ghost sm" onClick={() => dl(a)}>📎 {a.name} <small>({Math.ceil(a.size / 1024)} KB)</small></button>)}</div>}
            </li>
          ))}
        </ol>
        {can && (
          <form className="c-stack c-reply" onSubmit={reply}>
            <Chips label="Reply type" value={internal ? "note" : "reply"} onChange={(v) => setInternal(v === "note")} options={[["reply", "Reply to customer"], ["note", "Internal note"]]} />
            <textarea className="c-input" rows={5} placeholder={internal ? "Only the team sees this." : "Write your reply…"} value={body} onChange={(e) => setBody(e.target.value)} />
            <div className="c-row">
              <label className="c-btn ghost sm c-file">Attach files<input type="file" multiple accept="image/*,.pdf,.txt,.csv,.json,.zip" onChange={(e) => pick(e.target.files)} /></label>
              {files.length > 0 && <small className="c-muted">{files.map((f) => f.name).join(", ")}</small>}
              <span className="c-grow" />
              {!internal && <select className="c-input sm" value={after} onChange={(e) => setAfter(e.target.value)} aria-label="Status after reply">
                <option value="pending">then: waiting on customer</option><option value="resolved">then: resolved</option><option value="open">then: keep open</option>
              </select>}
              <button className="c-btn" disabled={busy || (!body.trim() && !files.length)}>{internal ? "Add note" : "Send reply"}</button>
            </div>
            {!internal && <small className="c-muted">The customer gets a notification in Overlay.</small>}
          </form>
        )}
      </div>
    )}</Loaded>
  );
}

// ── Feedback ─────────────────────────────────────────────────────────────────
type Fb = { id: string; kind: string; rating: number | null; title: string | null; body: string; status: string; votes: number; source: string; appVersion: string | null; adminNote: string | null; createdAt: string; user: Who | null };
type FbList = Page<Fb> & { trend: { week: string; kind: string; count: number }[]; ratings: { average: number | null; count: number; distribution: number[] } | null };

export function FeedbackView({ me, onUser }: { me: Me; onUser: (id: string) => void }) {
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<"recent" | "votes">("recent");
  const [text, setText] = useState("");
  const [skip, setSkip] = useState(0);
  const [sel, setSel] = useState<Fb | null>(null);
  const [note, setNote] = useState("");
  const q = useLoad<FbList>(`/feedback?kind=${kind}&status=${status}&sort=${sort}&q=${encodeURIComponent(text)}&skip=${skip}`);
  const { run, busy } = useAct();
  const can = me.permissions.includes("feedback.write");
  const update = async (f: Fb, data: Record<string, unknown>) => {
    const r = await run(`/feedback/${f.id}`, "PATCH", data, { ok: data.status ? "Status updated — the author was notified" : "Note saved" });
    if (r) { q.reload(); if (sel?.id === f.id) setSel({ ...sel, ...(data as Partial<Fb>) }); }
  };
  const del = async (f: Fb) => { if (await run(`/feedback/${f.id}`, "DELETE", undefined, { ok: "Deleted", confirm: { title: "Delete this feedback?", body: "It and its votes are removed for good.", danger: true, confirm: "Delete" } })) { setSel(null); q.reload(); } };
  return (
    <Loaded q={q}>{(d) => {
      const weeks = [...new Set(d.trend.map((t) => String(t.week).slice(0, 10)))].sort();
      const kinds = ["feature", "bug", "rating", "other"];
      return (
        <>
          <Grid cols="2-1">
            <Card title="Feedback per week">
              <Bars labels={weeks} stack={kinds.map((k, i) => ({ name: k, color: SERIES[i], values: weeks.map((w) => d.trend.find((t) => String(t.week).slice(0, 10) === w && t.kind === k)?.count ?? 0) }))} />
            </Card>
            <Card title="App ratings">
              {d.ratings && d.ratings.count ? <>
                <p className="c-big">{d.ratings.average?.toFixed(2)} <small className="c-muted">/ 5 from {d.ratings.count.toLocaleString()}</small></p>
                <BarList rows={[5, 4, 3, 2, 1].map((s) => ({ label: `${s} ★`, value: d.ratings!.distribution[s - 1], key: String(s) }))} color={SERIES[3]} />
              </> : <Empty title="No ratings yet" />}
            </Card>
          </Grid>
          <Card title="Inbox" actions={<input className="c-input sm" placeholder="Search" value={text} onChange={(e) => { setText(e.target.value); setSkip(0); }} />}>
            <div className="c-filters">
              <Chips label="Kind" value={kind} onChange={(v) => { setKind(v); setSkip(0); }} options={[["", "All"], ["feature", "Ideas"], ["bug", "Bugs"], ["rating", "Ratings"], ["other", "Other"]]} />
              <Chips label="Status" value={status} onChange={(v) => { setStatus(v); setSkip(0); }} options={[["", "Any status"], ["new", "New"], ["planned", "Planned"], ["in_progress", "In progress"], ["done", "Done"], ["declined", "Declined"]]} />
              <Chips label="Sort" value={sort} onChange={setSort} options={[["recent", "Newest"], ["votes", "Most votes"]]} />
            </div>
            <Table rows={d.items} keyOf={(f) => f.id} onRow={(f) => { setSel(f); setNote(f.adminNote ?? ""); }} empty="No feedback matches." cols={[
              { h: "Feedback", c: (f) => <div><b className="c-clip">{f.kind === "rating" ? "★".repeat(f.rating ?? 0) : f.title || f.body.slice(0, 80)}</b><small className="c-muted c-block c-clip">{f.kind === "rating" ? f.body : f.title ? f.body.slice(0, 120) : ""}</small></div> },
              { h: "Kind", c: (f) => <Pill tone="info">{f.kind}</Pill> },
              { h: "Status", c: (f) => <Pill s={f.status} /> },
              { h: "Votes", c: (f) => f.votes, cls: "num" },
              { h: "From", c: (f) => (f.user ? name(f.user) : "anonymous") },
              { h: "Source", c: (f) => `${f.source}${f.appVersion ? ` ${f.appVersion}` : ""}` },
              { h: "When", c: (f) => ago(f.createdAt) },
            ]} />
            <Pager p={d} onPage={setSkip} />
          </Card>
          <Drawer open={!!sel} onClose={() => setSel(null)} label="Feedback">
            {sel && (
              <div className="c-stack">
                <div className="c-row start"><Pill tone="info">{sel.kind}</Pill><Pill s={sel.status} /><span className="c-muted">{sel.votes} votes · {fmt(sel.createdAt)}</span></div>
                <h2>{sel.kind === "rating" ? `${"★".repeat(sel.rating ?? 0)} rating` : sel.title || "Feedback"}</h2>
                <p className="c-pre-wrap">{sel.body}</p>
                {sel.user && <button className="c-plain" onClick={() => onUser(sel.user!.id)}><Avatar u={sel.user} /></button>}
                {can && <>
                  <Field label="Status" hint="The author gets a notification when this changes.">
                    <select className="c-input" value={sel.status} onChange={(e) => update(sel, { status: e.target.value })}>{["new", "planned", "in_progress", "done", "declined"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select>
                  </Field>
                  <Field label="Team note (private)"><textarea className="c-input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                  <div className="c-row"><button className="c-btn" disabled={busy} onClick={() => update(sel, { adminNote: note })}>Save note</button><button className="c-btn danger" disabled={busy} onClick={() => del(sel)}>Delete</button></div>
                </>}
              </div>
            )}
          </Drawer>
        </>
      );
    }}</Loaded>
  );
}

// ── Announcements ────────────────────────────────────────────────────────────
type Ann = { id: string; title: string; body: string | null; audience: string; userIds: string[]; status: string; scheduledAt: string | null; sentAt: string | null; recipients: number; delivered: number; read: number; createdAt: string };
const AUD: Record<string, string> = { all: "Everyone", free: "Free plan", pro: "Pro plan", max: "Max plan", users: "Specific people" };

export function Announcements({ me }: { me: Me }) {
  const [skip, setSkip] = useState(0);
  const q = useLoad<Page<Ann>>(`/announcements?skip=${skip}`, 60000);
  const { run, busy } = useAct();
  const [f, setF] = useState({ title: "", body: "", audience: "all", users: "", when: "now" as "now" | "later", scheduledAt: "" });
  const reach = useLoad<{ count: number }>(f.audience === "users" ? null : `/announcements/audience?audience=${f.audience}`);
  const can = me.permissions.includes("announce.send");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const who = f.audience === "users" ? `${f.users.split(/[\s,]+/).filter(Boolean).length} people` : `${reach.data?.count.toLocaleString() ?? "?"} people (${AUD[f.audience]})`;
    const later = f.when === "later" && f.scheduledAt;
    const r = await run("/announcements", "POST", { title: f.title, body: f.body, audience: f.audience, users: f.users, scheduledAt: later ? new Date(f.scheduledAt).toISOString() : null }, {
      ok: later ? "Scheduled" : "Sent",
      confirm: { title: later ? `Schedule for ${fmt(new Date(f.scheduledAt))}?` : `Send to ${who} now?`, body: <>It appears in their Overlay notifications{later ? " at that time" : " right away"}. <b>{f.title}</b></>, confirm: later ? "Schedule" : "Send now" },
    });
    if (r) { setF({ ...f, title: "", body: "", users: "" }); q.reload(); }
  };
  const cancel = async (a: Ann) => { if (await run(`/announcements/${a.id}/cancel`, "POST", {}, { ok: "Cancelled", confirm: { title: `Cancel “${a.title}”?`, danger: true, confirm: "Cancel it" } })) q.reload(); };
  return (
    <Grid cols="2-1">
      <Card title="Announcements" sub="In-app notifications. Read rate = opened ÷ delivered.">
        <Loaded q={q}>{(d) => (
          <>
            <Table rows={d.items} keyOf={(a) => a.id} empty="Nothing sent yet." cols={[
              { h: "Announcement", c: (a) => <div><b className="c-clip">{a.title}</b>{a.body && <small className="c-muted c-block c-clip">{a.body}</small>}</div> },
              { h: "To", c: (a) => (a.audience === "users" ? `${a.userIds.length} people` : AUD[a.audience]) },
              { h: "Status", c: (a) => <Pill s={a.status} /> },
              { h: "Delivered", c: (a) => a.delivered.toLocaleString(), cls: "num" },
              { h: "Read", c: (a) => (a.delivered ? pct(a.read / a.delivered) : "—"), cls: "num" },
              { h: "When", c: (a) => (a.status === "scheduled" ? `⏱ ${fmt(a.scheduledAt)}` : fmt(a.sentAt ?? a.createdAt)) },
              { h: "", c: (a) => can && a.status === "scheduled" && <button className="c-btn ghost sm" disabled={busy} onClick={() => cancel(a)}>Cancel</button> },
            ]} />
            <Pager p={d} onPage={setSkip} />
          </>
        )}</Loaded>
      </Card>
      <Card title="New announcement">
        {!can ? <p className="c-muted">Your role can see announcements but not send them.</p> : (
          <form className="c-stack" onSubmit={submit}>
            <Field label="Title"><input className="c-input" required maxLength={140} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="New: practice mode on the web" /></Field>
            <Field label="Message"><textarea className="c-input" rows={4} maxLength={2000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
            <Field label="Who gets it" hint={f.audience !== "users" ? (reach.data ? `${reach.data.count.toLocaleString()} people` : "…") : undefined}>
              <select className="c-input" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}>{Object.entries(AUD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </Field>
            {f.audience === "users" && <Field label="People" hint="Emails, @handles or user ids, separated by commas or new lines."><textarea className="c-input" rows={3} required value={f.users} onChange={(e) => setF({ ...f, users: e.target.value })} /></Field>}
            <Chips label="When" value={f.when} onChange={(v) => setF({ ...f, when: v })} options={[["now", "Send now"], ["later", "Schedule"]]} />
            {f.when === "later" && <Field label="Send at"><input className="c-input" type="datetime-local" required value={f.scheduledAt} onChange={(e) => setF({ ...f, scheduledAt: e.target.value })} /></Field>}
            <div><button className="c-btn" disabled={busy || !f.title}>{f.when === "later" ? "Schedule" : "Send"}</button></div>
          </form>
        )}
      </Card>
    </Grid>
  );
}

// ── Referrals & coupons ──────────────────────────────────────────────────────
type Coupon = { code: string; description: string | null; kind: string; value: number; plan: string | null; maxRedemptions: number | null; perUserLimit: number; redeemed: number; active: boolean; startsAt: string | null; expiresAt: string | null; createdAt: string };
type Growth = {
  referrals: { id: string; code: string; status: string; flagReason: string | null; ip: string | null; createdAt: string; referrer: Who | null; referred: Who | null; referredPlan: string | null }[];
  total: number; skip: number; take: number;
  stats: { total: number; byStatus: Record<string, number>; converted: number; conversionRate: number };
  topReferrers: { user: Who; count: number }[];
  coupons: Coupon[]; redemptions: { id: string; code: string; createdAt: string; user: Who | null }[];
};
const blankCoupon = { code: "", description: "", kind: "plan_days", value: 30, plan: "pro", maxRedemptions: "", perUserLimit: 1, active: true, startsAt: "", expiresAt: "" };

export function Growth({ me, onUser }: { me: Me; onUser: (id: string) => void }) {
  const [status, setStatus] = useState("");
  const [skip, setSkip] = useState(0);
  const q = useLoad<Growth>(`/growth?status=${status}&skip=${skip}`);
  const { run, busy } = useAct();
  const [c, setC] = useState<typeof blankCoupon | null>(null);
  const [isNew, setIsNew] = useState(true);
  const can = me.permissions.includes("growth.write");
  const setRef = async (id: string, s: string) => { if (await run(`/referrals/${id}`, "PATCH", { status: s }, { ok: `Marked ${s.replace("_", " ")}` })) q.reload(); };
  const saveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!c) return;
    const body = { ...c, maxRedemptions: c.maxRedemptions ? Number(c.maxRedemptions) : null, startsAt: c.startsAt || null, expiresAt: c.expiresAt || null };
    if (await run(`/coupons/${encodeURIComponent(c.code.toUpperCase())}`, "PUT", body, { ok: isNew ? "Coupon created" : "Coupon saved" })) { setC(null); q.reload(); }
  };
  const delCoupon = async (x: Coupon) => {
    if (await run(`/coupons/${x.code}`, "DELETE", undefined, { ok: x.redeemed ? "Coupon deactivated" : "Coupon deleted", confirm: { title: x.redeemed ? `Deactivate ${x.code}?` : `Delete ${x.code}?`, body: x.redeemed ? "It has been used, so it’s kept for history and just stops working." : undefined, danger: true, confirm: x.redeemed ? "Deactivate" : "Delete" } })) q.reload();
  };
  const toLocal = (s: string | null) => (s ? new Date(new Date(s).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
  return (
    <Loaded q={q}>{(d) => (
      <>
        <Stats>
          <Stat label="Referrals" value={num(d.stats.total)} />
          <Stat label="Converted" value={num(d.stats.converted)} sub={`${pct(d.stats.conversionRate, 1)} on Pro/Max`} />
          <Stat label="Rewarded" value={num(d.stats.byStatus.rewarded ?? 0)} />
          <Stat label="Flagged" value={num(d.stats.byStatus.flagged ?? 0)} tone={(d.stats.byStatus.flagged ?? 0) ? "warn" : ""} sub="possible abuse" />
          <Stat label="Active coupons" value={num(d.coupons.filter((x) => x.active).length)} />
          <Stat label="Redemptions" value={num(d.coupons.reduce((s, x) => s + x.redeemed, 0))} />
        </Stats>
        <Grid cols="2-1">
          <Card title="Referrals" sub="Accounts younger than 7 days can claim a code once; the inviter earns coins. Several claims from one network are flagged.">
            <Chips label="Status" value={status} onChange={(v) => { setStatus(v); setSkip(0); }} options={[["", "All"], ["signed_up", "Signed up"], ["converted", "Converted"], ["rewarded", "Rewarded"], ["flagged", "Flagged"]]} />
            <Table rows={d.referrals} keyOf={(r) => r.id} empty="No referrals yet." cols={[
              { h: "Invited by", c: (r) => (r.referrer ? <button className="c-plain" onClick={() => onUser(r.referrer!.id)}><Avatar u={r.referrer} /></button> : "—") },
              { h: "New person", c: (r) => (r.referred ? <button className="c-plain" onClick={() => onUser(r.referred!.id)}><Avatar u={r.referred} sub={r.referredPlan ?? ""} /></button> : "—") },
              { h: "Code", c: (r) => <code>{r.code}</code> },
              { h: "Status", c: (r) => <><Pill s={r.status} />{r.flagReason && <small className="c-muted c-block">{r.flagReason}</small>}</> },
              { h: "When", c: (r) => ago(r.createdAt) },
              { h: "", c: (r) => can && (
                <select className="c-input sm" value="" aria-label="Change status" onChange={(e) => e.target.value && setRef(r.id, e.target.value)}>
                  <option value="">Mark…</option>{["signed_up", "converted", "rewarded", "flagged"].filter((s) => s !== r.status).map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
                </select>
              ) },
            ]} />
            <Pager p={d} onPage={setSkip} />
          </Card>
          <Card title="Top referrers">
            <BarList rows={d.topReferrers.map((t) => ({ label: name(t.user), value: t.count, key: t.user.id }))} />
          </Card>
        </Grid>
        <Card title="Coupons" sub="Plan coupons grant Pro or Max for a number of days straight away. Percent and fixed-amount coupons are stored for checkout."
          actions={can && <button className="c-btn" onClick={() => { setC({ ...blankCoupon }); setIsNew(true); }}>New coupon</button>}>
          {c && (
            <form className="c-form" onSubmit={saveCoupon}>
              <div className="c-form-grid four">
                <Field label="Code"><input className="c-input" required pattern="[A-Za-z0-9_\-]{3,32}" disabled={!isNew} value={c.code} onChange={(e) => setC({ ...c, code: e.target.value.toUpperCase() })} placeholder="LAUNCH30" /></Field>
                <Field label="Type"><select className="c-input" value={c.kind} onChange={(e) => setC({ ...c, kind: e.target.value })}><option value="plan_days">Free plan days</option><option value="percent">Percent off</option><option value="fixed">Fixed amount off</option></select></Field>
                <Field label={c.kind === "plan_days" ? "Days" : c.kind === "percent" ? "Percent" : "Amount (minor units)"}><input className="c-input" type="number" min={1} required value={c.value} onChange={(e) => setC({ ...c, value: Number(e.target.value) })} /></Field>
                {c.kind === "plan_days" && <Field label="Plan"><select className="c-input" value={c.plan} onChange={(e) => setC({ ...c, plan: e.target.value })}><option value="pro">Pro</option><option value="max">Max</option></select></Field>}
                <Field label="Total uses" hint="empty = unlimited"><input className="c-input" type="number" min={1} value={c.maxRedemptions} onChange={(e) => setC({ ...c, maxRedemptions: e.target.value })} /></Field>
                <Field label="Uses per person"><input className="c-input" type="number" min={1} value={c.perUserLimit} onChange={(e) => setC({ ...c, perUserLimit: Number(e.target.value) })} /></Field>
                <Field label="Starts"><input className="c-input" type="datetime-local" value={c.startsAt} onChange={(e) => setC({ ...c, startsAt: e.target.value })} /></Field>
                <Field label="Expires"><input className="c-input" type="datetime-local" value={c.expiresAt} onChange={(e) => setC({ ...c, expiresAt: e.target.value })} /></Field>
              </div>
              <Field label="Description (internal)"><input className="c-input" value={c.description} onChange={(e) => setC({ ...c, description: e.target.value })} /></Field>
              <div className="c-row start">
                <label className="c-check"><input type="checkbox" checked={c.active} onChange={(e) => setC({ ...c, active: e.target.checked })} /> Active</label>
                <button className="c-btn" disabled={busy}>{isNew ? "Create coupon" : "Save"}</button>
                <button type="button" className="c-btn ghost" onClick={() => setC(null)}>Cancel</button>
              </div>
            </form>
          )}
          <Table rows={d.coupons} keyOf={(x) => x.code} empty="No coupons yet." onRow={can ? (x) => { setIsNew(false); setC({ code: x.code, description: x.description ?? "", kind: x.kind, value: x.value, plan: x.plan ?? "pro", maxRedemptions: x.maxRedemptions ? String(x.maxRedemptions) : "", perUserLimit: x.perUserLimit, active: x.active, startsAt: toLocal(x.startsAt), expiresAt: toLocal(x.expiresAt) }); } : undefined} cols={[
            { h: "Code", c: (x) => <div><code className="c-key">{x.code}</code>{x.description && <small className="c-muted c-block">{x.description}</small>}</div> },
            { h: "Gives", c: (x) => (x.kind === "plan_days" ? `${x.value} days of ${x.plan === "max" ? "Max" : "Pro"}` : x.kind === "percent" ? `${x.value}% off` : `${(x.value / 100).toFixed(2)} off`) },
            { h: "Used", c: (x) => `${x.redeemed}${x.maxRedemptions ? ` / ${x.maxRedemptions}` : ""}`, cls: "num" },
            { h: "Status", c: (x) => (!x.active ? <Pill tone="">inactive</Pill> : x.expiresAt && new Date(x.expiresAt) < new Date() ? <Pill tone="bad">expired</Pill> : <Pill s="active">active</Pill>) },
            { h: "Valid", c: (x) => `${x.startsAt ? fmtDay(x.startsAt.slice(0, 10)) : "now"} → ${x.expiresAt ? fmtDay(x.expiresAt.slice(0, 10)) : "no end"}` },
            { h: "", c: (x) => can && (x.active || !x.redeemed) && <button className="c-btn ghost sm" disabled={busy} onClick={(e) => { e.stopPropagation(); delCoupon(x); }}>{x.redeemed ? "Deactivate" : "Delete"}</button> },
          ]} />
          {d.redemptions.length > 0 && <>
            <h3 className="c-h3">Recent redemptions</h3>
            <ul className="c-list">{d.redemptions.map((r) => <li key={r.id}><code>{r.code}</code> · {r.user ? <button className="c-link" onClick={() => onUser(r.user!.id)}>{name(r.user)}</button> : "—"} <small className="c-muted">{ago(r.createdAt)}</small></li>)}</ul>
          </>}
        </Card>
      </>
    )}</Loaded>
  );
}

