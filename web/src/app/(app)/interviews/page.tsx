"use client";

// Practice runs and interviews synced from Overlay for Mac (scores and AI recaps, never transcripts).
import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import { apiFetch } from "@/utils/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

type Round = { question: string; score: number | null; seconds: number };
type Review = {
  score: number; verdict: string; why: string; wpm: number | null; fillers: number;
  roadmap: { day: number; focus: string; tasks: string[]; done: boolean[] }[];
};
type Item = {
  id: string; kind: "practice" | "interview"; title: string; mode: string | null; startedAt: string;
  durationSec: number | null; questions: number; avgScore: number | null; rounds: Round[] | null; recap: string | null;
  review?: Review | null;
};
const VERDICT: Record<string, string> = { strong_hire: "Strong hire", hire: "Hire", no_hire: "No hire", strong_no_hire: "Strong no hire" };

/** The latest mock interview's review: its score and call, and the week's plan (ticked in Overlay for Mac). */
function ThisWeek({ item }: { item: Item }) {
  const r = item.review as Review;
  const total = r.roadmap.reduce((t, d) => t + d.tasks.length, 0), done = r.roadmap.reduce((t, d) => t + d.done.filter(Boolean).length, 0);
  const good = r.verdict === "hire" || r.verdict === "strong_hire";
  return (
    <section className="panel">
      <h2 className="h">Your latest mock interview</h2>
      <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <div style={{ fontSize: 30, fontWeight: 800 }}>{r.score}<span style={{ fontSize: 15, color: "var(--muted)" }}> / 100</span></div>
        <span className="tag" style={{ color: good ? "#137A49" : "#B8322A" }}>{VERDICT[r.verdict] ?? r.verdict}</span>
        <div style={{ flex: "1 1 260px", fontSize: 13.5, color: "var(--muted)" }}>{r.why}</div>
      </div>
      {r.roadmap.length > 0 && <>
        <div style={{ fontWeight: 600, margin: "4px 0 8px" }}>Your week · {done} of {total} done <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12.5 }}>(tick tasks in Overlay for Mac)</span></div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 10 }}>
          {r.roadmap.map((d) => (
            <div key={d.day} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px", fontSize: 13 }}>
              <div style={{ color: "var(--muted)", fontSize: 12 }}>Day {d.day}</div>
              <div style={{ fontWeight: 600, margin: "2px 0 6px" }}>{d.focus}</div>
              {d.tasks.map((t, j) => (
                <div key={j} style={{ display: "flex", gap: 6, margin: "3px 0", color: d.done[j] ? "var(--muted)" : "inherit", textDecoration: d.done[j] ? "line-through" : "none" }}>
                  <span aria-label={d.done[j] ? "done" : "to do"}>{d.done[j] ? "☑" : "☐"}</span><span>{t}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </>}
    </section>
  );
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const mins = (s: number) => (s < 60 ? `${s}s` : `${Math.round(s / 60)} min`);

/** Average practice score per run, oldest → newest, as thin bars (hover for the run). */
function Trend({ runs }: { runs: Item[] }) {
  const pts = runs.filter((r) => r.avgScore != null).slice(0, 20).reverse();
  if (pts.length < 2) return null;
  const W = 600, H = 120, gap = 4, bw = Math.min(28, (W - 24 - gap * (pts.length - 1)) / pts.length);
  return (
    <section className="panel">
      <h2 className="h">Practice score over time</h2>
      <svg viewBox={`0 -14 ${W} ${H + 18}`} width="100%" role="img" aria-label="Average practice score per run, out of 10">
        {[0, 5, 10].map((v) => (
          <g key={v}>
            <line x1={0} x2={W} y1={H - (v / 10) * H} y2={H - (v / 10) * H} stroke="var(--border)" strokeWidth={1} />
            <text x={W} y={H - (v / 10) * H - 3} textAnchor="end" fontSize={10} fill="var(--faint)">{v}</text>
          </g>
        ))}
        {pts.map((r, i) => {
          const h = Math.max(2, ((r.avgScore as number) / 10) * H);
          return (
            <rect key={r.id} x={i * (bw + gap)} y={H - h} width={bw} height={h} rx={4} fill="var(--brand)">
              <title>{`${r.title}, ${when(r.startedAt)}: ${r.avgScore}/10`}</title>
            </rect>
          );
        })}
      </svg>
    </section>
  );
}

/** Questions whose latest score is 6 or less, weakest first: one click practises each again on the web. */
function Weakest({ runs }: { runs: Item[] }) {
  const latest = new Map<string, { q: string; score: number; mode: string }>();
  for (const r of runs) // newest first, so the first time a question appears is its latest score
    for (const x of r.rounds || [])
      if (x.score != null && !latest.has(x.question.toLowerCase())) latest.set(x.question.toLowerCase(), { q: x.question, score: x.score, mode: r.mode || "general" });
  const weak = [...latest.values()].filter((w) => w.score <= 6).sort((a, b) => a.score - b.score).slice(0, 5);
  if (!weak.length) return null;
  return (
    <section className="panel">
      <h2 className="h">Practise again</h2>
      <div style={{ fontSize: 13, color: "var(--muted)", margin: "-4px 0 10px" }}>Your lowest-scored questions. Answer them again on the web with free AI feedback.</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {weak.map((w) => (
          <a key={w.q} href={`/app?q=${encodeURIComponent(w.q)}&type=${encodeURIComponent(w.mode)}`}
            style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", border: "1px solid var(--border)", borderRadius: 10, color: "inherit", textDecoration: "none", fontSize: 14 }}>
            <span style={{ flex: 1, minWidth: 0 }}>{w.q}</span>
            <span className="tag">{w.score}/10</span>
            <span style={{ color: "var(--brand)", fontWeight: 600, whiteSpace: "nowrap" }}>Practise →</span>
          </a>
        ))}
      </div>
    </section>
  );
}

/** The "Questions asked" list of an interview's AI recap. */
const askedIn = (recap: string) =>
  (recap.split(/^## /m).find((s) => s.toLowerCase().startsWith("questions asked")) || "").split("\n").slice(1)
    .map((l) => l.match(/^(?:\d+[.)]|[-*])\s+(.+)/)?.[1].replace(/\*\*/g, "").trim()).filter((q): q is string => !!q).slice(0, 8);

/** Each question from a call, one click from answering it again on the web. */
function CallQuestions({ recap }: { recap: string }) {
  const qs = askedIn(recap);
  if (!qs.length) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, margin: "4px 0 14px" }}>
      <div style={{ fontWeight: 600 }}>Practise a question from this call</div>
      {qs.map((q) => (
        <a key={q} href={`/app?q=${encodeURIComponent(q)}&type=general`}
          style={{ display: "flex", gap: 12, padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 10, color: "inherit", textDecoration: "none" }}>
          <span style={{ flex: 1, minWidth: 0 }}>{q}</span>
          <span style={{ color: "var(--brand)", fontWeight: 600, whiteSpace: "nowrap" }}>Practise →</span>
        </a>
      ))}
    </div>
  );
}

type ReadinessResult = { score: number | null; band: string | null; confidence: string | null; profileLabel: string; reasons: string[]; next: string };
type ReadinessEngine = { readiness: (x: { answers: { mode: string; score: number; started: number }[]; mocks: { score: number; at: number }[]; role: string }) => ReadinessResult };

/** Readiness from the synced scores, by the same engine as the Mac app (/readiness.js, from the site's docs). */
function Readiness({ items, role }: { items: Item[]; role: string }) {
  const [r, setR] = useState<ReadinessResult | null>(null);
  useEffect(() => {
    const run = () => {
      const R = (window as unknown as { Readiness?: ReadinessEngine }).Readiness;
      if (!R) return;
      const answers = items.filter((i) => i.kind === "practice").flatMap((p) => (p.rounds || []).filter((x) => x.score != null)
        .map((x) => ({ mode: p.mode || "general", score: x.score as number, started: Date.parse(p.startedAt) })));
      const mocks = items.filter((i) => i.review).map((i) => ({ score: (i.review as Review).score, at: Date.parse(i.startedAt) }));
      setR(R.readiness({ answers, mocks, role }));
    };
    if ((window as unknown as { Readiness?: ReadinessEngine }).Readiness) { run(); return; }
    const s = document.createElement("script");
    s.src = "/readiness.js"; s.async = true; s.onload = run;
    document.head.appendChild(s);
  }, [items, role]);
  if (!r) return null;
  return (
    <section className="panel">
      <h2 className="h">Interview readiness</h2>
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ fontSize: 30, fontWeight: 800, minWidth: 72 }}>{r.score ?? "—"}{r.score != null && <span style={{ fontSize: 15, color: "var(--muted)" }}> / 100</span>}</div>
        <div style={{ flex: "1 1 300px", fontSize: 13.5 }}>
          {r.score != null && <div style={{ fontWeight: 600 }}>{r.band} <span style={{ fontWeight: 400, color: "var(--muted)" }}>· {r.profileLabel} interview · {r.confidence} confidence</span></div>}
          {r.reasons.length > 0 && <ul style={{ margin: "6px 0", paddingLeft: 18 }}>{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>}
          <div style={{ color: r.score == null ? "var(--muted)" : "inherit" }}>{r.next}</div>
          <div style={{ color: "var(--muted)", fontSize: 12, marginTop: 6 }}>
            {role ? <>Weighted for your target role in Overlay for Mac: {role}.</> : <>Weighted for a software engineering interview. Set your target role in Overlay for Mac to weight it for your role.</>}
          </div>
        </div>
      </div>
    </section>
  );
}

export default function InterviewsPage() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [role, setRole] = useState("");

  useEffect(() => {
    apiFetch(`${API_URL}/interviews`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => { setRole(typeof d.role === "string" ? d.role : ""); setItems(d.items || []); })
      .catch(() => { setError("Couldn't load your sessions. Refresh to try again."); setItems([]); });
  }, []);

  const remove = async (id: string) => {
    if (!window.confirm("Remove this from the website? The copy on your Mac stays.")) return;
    const r = await apiFetch(`${API_URL}/interviews/${id}`, { method: "DELETE", credentials: "include" });
    if (r.ok) setItems((prev) => (prev || []).filter((i) => i.id !== id));
  };

  const practice = (items || []).filter((i) => i.kind === "practice");
  const scored = practice.filter((p) => p.avgScore != null).slice(0, 10);
  const recent = scored.length ? Math.round((scored.reduce((t, p) => t + (p.avgScore as number), 0) / scored.length) * 10) / 10 : null;
  const answered = practice.reduce((t, p) => t + p.questions, 0);
  const reviewed = (items || []).find((i) => i.review); // newest first

  return (
    <div style={{ maxWidth: 860, width: "100%", margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
      {items === null ? (
        <section className="panel"><div style={{ padding: "28px 14px", textAlign: "center", color: "var(--muted)", fontSize: 14 }}>Loading…</div></section>
      ) : items.length === 0 ? (
        <section className="panel">
          <div style={{ padding: "40px 18px", textAlign: "center", color: "var(--muted)", fontSize: 14, lineHeight: 1.6 }}>
            {error || (
              <>
                <div style={{ fontWeight: 700, color: "var(--ink)", fontSize: 16, marginBottom: 6 }}>No interviews or practice yet</div>
                Do a practice interview in Overlay for Mac while signed in, and your scores show up here.<br />
                Only scores, the questions and AI recaps are sent, never transcripts or audio.
                <div style={{ marginTop: 14 }}><a className="btn" href="/download">Get Overlay for Mac</a></div>
              </>
            )}
          </div>
        </section>
      ) : (
        <>
          <div className="stats">
            <div className="stat"><div className="l">Average score, last {scored.length || 10} practice runs</div><div className="n">{recent ?? "—"}{recent != null && <span style={{ fontSize: 15, color: "var(--muted)" }}> / 10</span>}</div></div>
            <div className="stat"><div className="l">Practice questions answered</div><div className="n">{answered}</div><div className="d">in {practice.length} run{practice.length === 1 ? "" : "s"}</div></div>
            <div className="stat"><div className="l">Mock interviews</div><div className="n">{items.length - practice.length}</div></div>
          </div>
          <Readiness items={items} role={role} />
          {reviewed && <ThisWeek item={reviewed} />}
          <Weakest runs={practice} />
          <Trend runs={practice} />
          <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
            <h2 className="h" style={{ padding: "14px 16px 0" }}>History</h2>
            {items.map((i) => (
              <div key={i.id} style={{ borderBottom: "1px solid var(--border)" }}>
                <button type="button" onClick={() => setOpen(open === i.id ? null : i.id)} aria-expanded={open === i.id}
                  style={{ display: "flex", width: "100%", alignItems: "center", gap: 12, padding: "14px 16px", background: "none", border: 0, cursor: "pointer", textAlign: "left", font: "inherit", color: "inherit" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{i.title}</div>
                    <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>
                      {when(i.startedAt)} · {i.questions} question{i.questions === 1 ? "" : "s"}{i.durationSec ? ` · ${mins(i.durationSec)}` : ""}
                    </div>
                  </div>
                  {i.avgScore != null && <span className="tag">{i.avgScore}/10</span>}
                  {i.review ? <span className="tag">{i.review.score}/100 · {VERDICT[i.review.verdict] ?? i.review.verdict}</span>
                    : i.kind === "interview" && i.recap && <span className="tag">Recap</span>}
                  <span aria-hidden="true" style={{ color: "var(--faint)" }}>{open === i.id ? "▴" : "▾"}</span>
                </button>
                {open === i.id && (
                  <div style={{ padding: "0 16px 16px", fontSize: 13.5 }}>
                    {i.rounds?.length ? (
                      <ol style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 6 }}>
                        {i.rounds.map((r, n) => (
                          <li key={n}>{r.question} <span style={{ color: "var(--muted)" }}>· {r.score != null ? `${r.score}/10` : "not scored"} · {mins(r.seconds)}</span></li>
                        ))}
                      </ol>
                    ) : null}
                    {i.recap ? <><CallQuestions recap={i.recap} /><div style={{ lineHeight: 1.55 }}><ReactMarkdown>{i.recap}</ReactMarkdown></div></> : null}
                    {!i.rounds?.length && !i.recap && <div style={{ color: "var(--muted)" }}>No recap yet. Overlay for Mac writes one when a call ends (or press AI recap on the session).</div>}
                    <button className="btn" type="button" style={{ marginTop: 12 }} onClick={() => remove(i.id)}>Remove from website</button>
                  </div>
                )}
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
