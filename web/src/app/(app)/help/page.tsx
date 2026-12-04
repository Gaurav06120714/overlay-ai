"use client";

// Help: contact support (tickets with replies), the public feedback board (ideas + bugs with votes, ratings),
// and invites & codes (your referral link, redeem a coupon). Talks to the /api support, feedback,
// referrals and coupons endpoints.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/utils/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";
type Tab = "support" | "feedback" | "invite";

async function j<T>(path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  try {
    const r = await apiFetch(`${API_URL}${path}`, { credentials: "include", ...init, headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers } });
    return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) };
  } catch {
    return { ok: false, status: 0, data: { error: "Can’t reach Overlay right now. Try again in a moment." } as T & { error?: string } };
  }
}
const when = (s: string) => new Date(s).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const STATUS: Record<string, string> = { open: "Waiting on us", pending: "We replied", resolved: "Resolved", closed: "Closed", new: "New", planned: "Planned", in_progress: "In progress", done: "Done" };

export default function HelpPage() {
  const [tab, setTab] = useState<Tab>("support");
  useEffect(() => {
    const h = location.hash.slice(1) as Tab;
    if (["support", "feedback", "invite"].includes(h)) setTab(h);
  }, []);
  const pick = (t: Tab) => { setTab(t); history.replaceState(null, "", `#${t}`); };
  return (
    <div className="hp">
      <div className="hp-tabs" role="tablist">
        {([["support", "Contact support"], ["feedback", "Ideas & bugs"], ["invite", "Invite & codes"]] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => pick(k)}>{l}</button>
        ))}
      </div>
      {tab === "support" && <SupportTab />}
      {tab === "feedback" && <FeedbackTab />}
      {tab === "invite" && <InviteTab />}
      <style>{CSS}</style>
    </div>
  );
}

// ── Support ──────────────────────────────────────────────────────────────────
type MyTicket = { id: string; number: number; subject: string; status: string; category: string; createdAt: string; updatedAt: string };
type Msg = { id: string; fromStaff: boolean; body: string; createdAt: string; attachments: { id: string; name: string; size: number }[] };
type File64 = { name: string; mime: string; data: string };

async function readFiles(list: FileList | null): Promise<File64[] | string> {
  if (!list) return [];
  const out: File64[] = [];
  for (const f of Array.from(list).slice(0, 5)) {
    if (f.size > 3 * 1024 * 1024) return `${f.name} is over 3 MB.`;
    out.push({ name: f.name, mime: f.type || "application/octet-stream", data: await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(f); }) });
  }
  return out;
}

function SupportTab() {
  const [items, setItems] = useState<MyTicket[] | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [f, setF] = useState({ subject: "", body: "", category: "support" });
  const [files, setFiles] = useState<File64[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const load = useCallback(async () => {
    const r = await j<{ items: MyTicket[] }>("/support/tickets");
    if (r.ok) setItems(r.data.items); else setErr(r.data.error || "Couldn’t load your tickets.");
  }, []);
  useEffect(() => { load(); }, [load]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr("");
    const r = await j<{ number: number }>("/support/tickets", { method: "POST", body: JSON.stringify({ ...f, attachments: files, source: "web" }) });
    setBusy(false);
    if (!r.ok) return setErr(r.data.error || "That didn’t send. Try again.");
    setDone(r.data.number); setF({ subject: "", body: "", category: "support" }); setFiles([]); load();
  };
  if (open) return <TicketThread id={open} back={() => { setOpen(null); load(); }} />;
  return (
    <div className="hp-grid">
      <section className="hp-card">
        <h2>Ask us anything</h2>
        <p className="hp-muted">We usually reply within a day. You’ll get a notification here when we do.</p>
        {done && <p className="hp-ok">Thanks — ticket #{done} is in. We’ll get back to you soon.</p>}
        <form className="hp-form" onSubmit={submit}>
          <label>What’s it about?
            <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
              <option value="support">A question</option><option value="bug">Something’s broken</option><option value="billing">Billing</option><option value="account">My account</option><option value="other">Something else</option>
            </select>
          </label>
          <label>Subject<input required maxLength={160} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></label>
          <label>Details<textarea required rows={6} maxLength={10000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="What happened, and what did you expect? Screenshots help." /></label>
          <label className="hp-file">Attach screenshots or files (up to 5, 3 MB each)
            <input type="file" multiple accept="image/*,.pdf,.txt,.csv,.json,.zip" onChange={async (e) => { const r = await readFiles(e.target.files); if (typeof r === "string") setErr(r); else setFiles(r); }} />
          </label>
          {err && <p className="hp-err">{err}</p>}
          <div><button className="btn brand" disabled={busy}>{busy ? "Sending…" : "Send"}</button></div>
        </form>
      </section>
      <section className="hp-card">
        <h2>Your tickets</h2>
        {!items ? <p className="hp-muted">Loading…</p> : items.length === 0 ? <p className="hp-muted">No tickets yet.</p> : (
          <ul className="hp-list">{items.map((t) => (
            <li key={t.id}><button onClick={() => setOpen(t.id)}>
              <b>#{t.number} {t.subject}</b>
              <span className={`hp-pill ${t.status}`}>{STATUS[t.status] ?? t.status}</span>
              <small>Updated {when(t.updatedAt)}</small>
            </button></li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}

function TicketThread({ id, back }: { id: string; back: () => void }) {
  const [t, setT] = useState<(MyTicket & { messages: Msg[] }) | null>(null);
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File64[]>([]);
  const [err, setErr] = useState("");
  const load = useCallback(async () => { const r = await j<{ ticket: MyTicket & { messages: Msg[] } }>(`/support/tickets/${id}`); if (r.ok) setT(r.data.ticket); else setErr(r.data.error || "Couldn’t load this ticket."); }, [id]);
  useEffect(() => { load(); }, [load]);
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    const r = await j(`/support/tickets/${id}/messages`, { method: "POST", body: JSON.stringify({ body, attachments: files }) });
    if (!r.ok) return setErr(r.data.error || "That didn’t send.");
    setBody(""); setFiles([]); load();
  };
  const dl = async (a: { id: string; name: string }) => {
    const r = await apiFetch(`${API_URL}/support/attachments/${a.id}`, { credentials: "include" });
    if (!r.ok) return;
    const url = URL.createObjectURL(await r.blob()); const el = document.createElement("a"); el.href = url; el.download = a.name; el.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  return (
    <section className="hp-card">
      <button className="btn sm" onClick={back}>← All tickets</button>
      {!t ? <p className="hp-muted">{err || "Loading…"}</p> : <>
        <h2 style={{ marginTop: 14 }}>#{t.number} {t.subject} <span className={`hp-pill ${t.status}`}>{STATUS[t.status] ?? t.status}</span></h2>
        <ol className="hp-thread">{t.messages.map((m) => (
          <li key={m.id} className={m.fromStaff ? "staff" : ""}>
            <header><b>{m.fromStaff ? "Overlay support" : "You"}</b><time>{when(m.createdAt)}</time></header>
            <p>{m.body}</p>
            {m.attachments.map((a) => <button key={a.id} className="btn sm" onClick={() => dl(a)}>📎 {a.name}</button>)}
          </li>
        ))}</ol>
        {t.status !== "closed" && (
          <form className="hp-form" onSubmit={send}>
            <label>Reply<textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} /></label>
            <label className="hp-file">Attach files<input type="file" multiple onChange={async (e) => { const r = await readFiles(e.target.files); if (typeof r === "string") setErr(r); else setFiles(r); }} /></label>
            {err && <p className="hp-err">{err}</p>}
            <div><button className="btn brand" disabled={!body.trim() && !files.length}>Send reply</button></div>
          </form>
        )}
      </>}
    </section>
  );
}

// ── Feedback board ───────────────────────────────────────────────────────────
type Idea = { id: string; title: string | null; body: string; status: string; votes: number; createdAt: string; adminNote: string | null; voted: boolean };

function FeedbackTab() {
  const [kind, setKind] = useState<"feature" | "bug">("feature");
  const [items, setItems] = useState<Idea[] | null>(null);
  const [f, setF] = useState({ title: "", body: "" });
  const [msg, setMsg] = useState("");
  const [rating, setRating] = useState(0);
  const [rated, setRated] = useState(false);
  const load = useCallback(async () => { const r = await j<{ items: Idea[] }>(`/feedback/board?kind=${kind}`); setItems(r.ok ? r.data.items : []); }, [kind]);
  useEffect(() => { setItems(null); load(); }, [load]);
  const vote = async (i: Idea) => {
    const r = await j<{ voted: boolean; votes: number }>(`/feedback/${i.id}/vote`, { method: "POST", body: "{}" });
    if (r.ok) setItems((xs) => xs?.map((x) => (x.id === i.id ? { ...x, voted: r.data.voted, votes: r.data.votes } : x)) ?? null);
  };
  const post = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg("");
    const r = await j("/feedback", { method: "POST", body: JSON.stringify({ kind, ...f, source: "web" }) });
    if (!r.ok) return setMsg(r.data.error || "That didn’t post.");
    setF({ title: "", body: "" }); setMsg(kind === "feature" ? "Posted — your vote is already on it." : "Thanks, we’ll look into it."); load();
  };
  const rate = async (n: number) => {
    setRating(n);
    const r = await j("/feedback", { method: "POST", body: JSON.stringify({ kind: "rating", rating: n, body: "", source: "web" }) });
    if (r.ok) setRated(true);
  };
  return (
    <div className="hp-grid">
      <section className="hp-card">
        <div className="hp-row">
          <h2>{kind === "feature" ? "Ideas" : "Known bugs"}</h2>
          <div className="hp-seg">
            <button aria-pressed={kind === "feature"} onClick={() => setKind("feature")}>Ideas</button>
            <button aria-pressed={kind === "bug"} onClick={() => setKind("bug")}>Bugs</button>
          </div>
        </div>
        {!items ? <p className="hp-muted">Loading…</p> : items.length === 0 ? <p className="hp-muted">Nothing here yet — be the first.</p> : (
          <ul className="hp-ideas">{items.map((i) => (
            <li key={i.id}>
              <button className={`hp-vote ${i.voted ? "on" : ""}`} onClick={() => vote(i)} aria-pressed={i.voted} aria-label={`${i.voted ? "Remove vote" : "Vote"}: ${i.votes}`}>▲<b>{i.votes}</b></button>
              <div>
                <b>{i.title}</b> {i.status !== "new" && <span className={`hp-pill ${i.status}`}>{STATUS[i.status] ?? i.status}</span>}
                <p>{i.body}</p>
                {i.adminNote && <p className="hp-note">Overlay: {i.adminNote}</p>}
              </div>
            </li>
          ))}</ul>
        )}
      </section>
      <div className="hp-col">
        <section className="hp-card">
          <h2>{kind === "feature" ? "Suggest an idea" : "Report a bug"}</h2>
          <form className="hp-form" onSubmit={post}>
            <label>Title<input required maxLength={140} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
            <label>{kind === "feature" ? "What would it help you do?" : "What happened? Steps help."}<textarea required rows={5} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
            {msg && <p className={msg.startsWith("Posted") || msg.startsWith("Thanks") ? "hp-ok" : "hp-err"}>{msg}</p>}
            <div><button className="btn brand">Post</button></div>
          </form>
        </section>
        <section className="hp-card">
          <h2>How is Overlay so far?</h2>
          {rated ? <p className="hp-ok">Thanks for rating us {rating} / 5!</p> : (
            <div className="hp-stars" role="group" aria-label="Rate Overlay">{[1, 2, 3, 4, 5].map((n) => <button key={n} onClick={() => rate(n)} aria-label={`${n} star${n > 1 ? "s" : ""}`}>★</button>)}</div>
          )}
        </section>
      </div>
    </div>
  );
}

// ── Invite & codes ───────────────────────────────────────────────────────────
function InviteTab() {
  const [me, setMe] = useState<{ code: string; link: string; rewardCoins: number; joined: number; rewarded: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState("");
  const [inv, setInv] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [invMsg, setInvMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { j<{ code: string; link: string; rewardCoins: number; joined: number; rewarded: number }>("/referrals/me").then((r) => r.ok && setMe(r.data)); }, []);
  const link = me ? `${location.origin}/login?ref=${me.code}` : "";
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* */ } };
  const redeem = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await j<{ plan: string; until: string }>("/coupons/redeem", { method: "POST", body: JSON.stringify({ code }) });
    setMsg(r.ok ? { ok: true, text: `Done — you’re on ${r.data.plan === "max" ? "Max" : "Pro"} until ${new Date(r.data.until).toLocaleDateString()}.` } : { ok: false, text: r.data.error || "That code didn’t work." });
    if (r.ok) setCode("");
  };
  const claim = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await j<{ held: boolean }>("/referrals/claim", { method: "POST", body: JSON.stringify({ code: inv }) });
    setInvMsg(r.ok ? { ok: true, text: r.data.held ? "Thanks! Your invite is being checked." : "Invite code applied — thanks for joining!" } : { ok: false, text: r.data.error || "That code didn’t work." });
  };
  return (
    <div className="hp-grid">
      <section className="hp-card">
        <h2>Invite friends</h2>
        <p className="hp-muted">When someone joins with your link, you get {me?.rewardCoins ?? 500} coins.</p>
        {!me ? <p className="hp-muted">Loading…</p> : <>
          <div className="hp-copy"><input readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Your invite link" /><button className="btn brand" onClick={copy}>{copied ? "Copied" : "Copy link"}</button></div>
          <p className="hp-muted">Your code: <b>{me.code}</b> · {me.joined} joined · {me.rewarded} rewarded</p>
        </>}
      </section>
      <div className="hp-col">
        <section className="hp-card">
          <h2>Have a code?</h2>
          <form className="hp-row" onSubmit={redeem}>
            <input className="hp-in" placeholder="e.g. LAUNCH30" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} aria-label="Promo code" />
            <button className="btn brand" disabled={!code}>Redeem</button>
          </form>
          {msg && <p className={msg.ok ? "hp-ok" : "hp-err"}>{msg.text}</p>}
        </section>
        <section className="hp-card">
          <h2>Joined with a friend’s invite?</h2>
          <p className="hp-muted">New accounts can add an invite code in their first 7 days.</p>
          <form className="hp-row" onSubmit={claim}>
            <input className="hp-in" placeholder="Invite code" value={inv} onChange={(e) => setInv(e.target.value.toUpperCase())} aria-label="Invite code" />
            <button className="btn" disabled={!inv}>Apply</button>
          </form>
          {invMsg && <p className={invMsg.ok ? "hp-ok" : "hp-err"}>{invMsg.text}</p>}
        </section>
      </div>
    </div>
  );
}

const CSS = `
.hp { display: grid; gap: 18px; max-width: 1200px; }
.hp-tabs { display: flex; gap: 4px; padding: 4px; background: var(--subtle, #F0F2F5); border-radius: 12px; width: fit-content; max-width: 100%; overflow-x: auto; }
.hp-tabs button { border: 0; background: transparent; padding: 8px 14px; border-radius: 9px; font: 600 14px inherit; color: var(--muted); cursor: pointer; white-space: nowrap; }
.hp-tabs button[aria-selected="true"] { background: var(--card); color: var(--ink); box-shadow: 0 1px 2px rgba(0,0,0,.08); }
.hp-grid { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: 16px; align-items: start; }
.hp-col { display: grid; gap: 16px; }
.hp-card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 20px; min-width: 0; }
.hp-card h2 { margin: 0 0 6px; font-size: 17px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.hp-muted { color: var(--muted); margin: 0 0 12px; font-size: 14px; }
.hp-ok { color: #137A49; font-weight: 600; margin: 8px 0; } .hp-err { color: #B42318; font-weight: 600; margin: 8px 0; }
.hp-form { display: grid; gap: 12px; margin-top: 10px; }
.hp-form label { display: grid; gap: 5px; font-size: 13px; font-weight: 600; color: var(--ink); }
.hp-form input:not([type=file]), .hp-form select, .hp-form textarea, .hp-in, .hp-copy input { width: 100%; padding: 9px 11px; border: 1px solid var(--border); border-radius: 9px; background: var(--bg, #fff); color: var(--ink); font: 14px inherit; }
.hp-file { font-weight: 500 !important; color: var(--muted) !important; }
.hp-row { display: flex; gap: 8px; align-items: center; justify-content: space-between; flex-wrap: wrap; } .hp-row .hp-in { flex: 1; min-width: 150px; }
.hp-list { list-style: none; margin: 0; padding: 0; } .hp-list li { border-bottom: 1px solid var(--border); } .hp-list li:last-child { border: 0; }
.hp-list button { all: unset; box-sizing: border-box; cursor: pointer; display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; padding: 11px 4px; width: 100%; }
.hp-list button:hover b { color: var(--brand); } .hp-list small { color: var(--muted); grid-column: 1 / -1; }
.hp-pill { display: inline-block; font-size: 12px; font-weight: 700; padding: 2px 9px; border-radius: 99px; background: var(--subtle, #ECEEF2); color: var(--muted); align-self: center; }
.hp-pill.pending, .hp-pill.done, .hp-pill.resolved { background: #E3F3EA; color: #137A49; } .hp-pill.open, .hp-pill.planned, .hp-pill.in_progress { background: var(--brand-soft, #E8EBFB); color: var(--brand); }
.hp-thread { list-style: none; padding: 0; margin: 14px 0; display: grid; gap: 10px; }
.hp-thread li { border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; } .hp-thread li.staff { border-color: var(--brand); background: var(--brand-soft, #F3F5FE); }
.hp-thread header { display: flex; justify-content: space-between; font-size: 13px; } .hp-thread time { color: var(--muted); } .hp-thread p { margin: 6px 0; white-space: pre-wrap; }
.hp-seg { display: inline-flex; gap: 2px; padding: 3px; background: var(--subtle, #F0F2F5); border-radius: 9px; }
.hp-seg button { border: 0; background: transparent; padding: 5px 12px; border-radius: 7px; font: 600 13px inherit; color: var(--muted); cursor: pointer; } .hp-seg button[aria-pressed="true"] { background: var(--card); color: var(--ink); }
.hp-ideas { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 10px; }
.hp-ideas li { display: grid; grid-template-columns: 52px 1fr; gap: 12px; padding: 12px; border: 1px solid var(--border); border-radius: 12px; }
.hp-ideas p { margin: 4px 0 0; color: var(--muted); font-size: 14px; white-space: pre-wrap; } .hp-ideas .hp-note { color: var(--brand); }
.hp-vote { display: grid; justify-items: center; gap: 2px; border: 1px solid var(--border); background: var(--card); border-radius: 10px; padding: 6px 0; cursor: pointer; color: var(--muted); font-size: 12px; height: fit-content; }
.hp-vote b { color: var(--ink); font-size: 15px; } .hp-vote.on { border-color: var(--brand); color: var(--brand); background: var(--brand-soft, #E8EBFB); }
.hp-stars { display: flex; gap: 6px; } .hp-stars button { border: 0; background: none; font-size: 32px; color: var(--border); cursor: pointer; padding: 0; }
.hp-stars:hover button { color: #F5B544; } .hp-stars button:hover ~ button { color: var(--border); }
.hp-copy { display: flex; gap: 8px; margin: 10px 0; } .hp-copy input { flex: 1; min-width: 0; }
@media (max-width: 900px) { .hp-grid { grid-template-columns: minmax(0, 1fr); } }
`;
