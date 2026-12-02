"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { roadmapApi, type Overview, type Sheet, type SheetMeta, type GatePublic, type GateResult } from "@/lib/roadmapApi";

const MonacoEditor = dynamic(() => import("@monaco-editor/react").then((m) => m.Editor), {
  ssr: false,
  loading: () => <div style={{ padding: 16, color: "var(--faint)", fontSize: 13 }}>Loading editor…</div>,
});

const LANGS = [
  { id: "python", label: "Python 3", monaco: "python" },
  { id: "javascript", label: "JavaScript", monaco: "javascript" },
  { id: "cpp", label: "C++", monaco: "cpp" },
  { id: "c", label: "C", monaco: "c" },
  { id: "java", label: "Java", monaco: "java" },
  { id: "go", label: "Go", monaco: "go" },
  { id: "rust", label: "Rust", monaco: "rust" },
  { id: "csharp", label: "C#", monaco: "csharp" },
];
const LEVELS = [
  { id: "beginner", label: "Beginner", desc: "New to DSA — start from the basics." },
  { id: "intermediate", label: "Intermediate", desc: "Comfortable with basics, want core patterns." },
  { id: "pro", label: "Pro", desc: "Strong fundamentals — DP, graphs & hard problems." },
];
const DIFF: Record<string, { bg: string; fg: string; label: string }> = {
  easy: { bg: "#dcfce7", fg: "#166534", label: "Easy" },
  med: { bg: "#fef3c7", fg: "#92400e", label: "Medium" },
  hard: { bg: "#fee2e2", fg: "#991b1b", label: "Hard" },
};
const starterFor = (langId: string) =>
  langId === "python" ? "import sys\n\ndata = sys.stdin.read().split()\n# your code here\n"
  : langId === "javascript" ? "const data = require('fs').readFileSync(0,'utf8').trim().split(/\\s+/).map(Number);\n// your code here\n"
  : "// read from stdin, print the answer\n";

type View = "loading" | "onboard" | "sheet" | "gate";

export default function RoadmapPage() {
  const [view, setView] = useState<View>("loading");
  const [ov, setOv] = useState<Overview | null>(null);
  const [lang, setLang] = useState("python");
  const [level, setLevel] = useState("beginner");
  const [activeSheet, setActiveSheet] = useState("gfg_core");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    roadmapApi.overview().then((o) => {
      setOv(o);
      setLang(o.profile.prefLang);
      setLevel(o.profile.level);
      setActiveSheet(o.profile.activeSheet || "gfg_core");
      setDone(new Set(o.progress));
      const onboarded = typeof localStorage !== "undefined" && localStorage.getItem("cv_roadmap_onboarded") === "1";
      if (onboarded) void openSheet(o.profile.activeSheet || "gfg_core", o.profile.level, o.profile.unlockedLevels);
      else setView("onboard");
    }).catch((e) => { setErr(e.message); setView("onboard"); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const unlocked = ov?.profile.unlockedLevels ?? [];
  const sheetMeta = ov?.sheets ?? [];
  const currentMeta = sheetMeta.find((s) => s.id === activeSheet);
  const isLeveled = currentMeta?.leveled ?? true;

  async function openSheet(sheetId: string, lv: string, unlockedList = unlocked) {
    setErr(null);
    // For non-leveled sheets, level doesn't matter — use a placeholder
    const meta = sheetMeta.find((s) => s.id === sheetId) ?? (ov?.sheets ?? []).find((s) => s.id === sheetId);
    const leveled = meta?.leveled ?? (sheetId === "gfg_core");
    const effectiveLevel = leveled ? lv : sheetId; // for flat sheets, pass the sheetId as 'level'

    if (leveled) {
      const info = ov?.levels.find((l) => l.id === lv);
      const isGated = info ? info.gated : lv === "pro";
      const locked = isGated && !unlockedList.includes(lv);
      if (locked) { setLevel(lv); setActiveSheet(sheetId); setView("gate"); return; }
    }
    try {
      const { sheet } = await roadmapApi.sheet(effectiveLevel);
      setSheet(sheet); setLevel(lv); setActiveSheet(sheetId); setView("sheet");
    } catch (e) {
      if ((e as { status?: number }).status === 403) { setLevel(lv); setView("gate"); }
      else setErr((e as Error).message);
    }
  }

  // Legacy alias for leveled navigation
  async function openLevel(lv: string, unlockedList = unlocked) {
    return openSheet(activeSheet, lv, unlockedList);
  }

  async function saveAndContinue() {
    try {
      const p = await roadmapApi.setProfile(lang, level, activeSheet);
      setOv((o) => (o ? { ...o, profile: { ...o.profile, ...p } } : o));
      localStorage.setItem("cv_roadmap_onboarded", "1");
      await openSheet(activeSheet, level, p.unlockedLevels);
    } catch (e) { setErr((e as Error).message); }
  }

  async function switchSheet(sheetId: string) {
    setActiveSheet(sheetId);
    try {
      const p = await roadmapApi.setProfile(lang, level, sheetId);
      setOv((o) => (o ? { ...o, profile: { ...o.profile, ...p } } : o));
      await openSheet(sheetId, level, p.unlockedLevels);
    } catch (e) { setErr((e as Error).message); }
  }

  async function toggle(key: string) {
    const next = new Set(done);
    const willDo = !next.has(key);
    if (willDo) next.add(key); else next.delete(key);
    setDone(next);
    try { await roadmapApi.toggle(key, willDo); }
    catch { /* revert on failure */ setDone((d) => { const s = new Set(d); if (willDo) s.delete(key); else s.add(key); return s; }); }
  }

  const sheetKeys = useMemo(() => sheet ? sheet.steps.flatMap((s) => s.topics.flatMap((t) => t.problems.map((p) => p.key))) : [], [sheet]);
  const doneCount = sheetKeys.filter((k) => done.has(k)).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {err && <div role="alert" className="panel" style={{ padding: 12, color: "#dc2626", fontSize: 13 }}>{err}</div>}

      {view === "loading" && <div className="panel" style={{ padding: 24, color: "var(--faint)" }}>Loading your roadmap…</div>}

      {view === "onboard" && (
        <Onboard lang={lang} setLang={setLang} level={level} setLevel={setLevel} unlocked={unlocked} onContinue={saveAndContinue}
          sheets={sheetMeta} activeSheet={activeSheet} setActiveSheet={setActiveSheet} />
      )}

      {view === "gate" && (
        <GateTest level={level} lang={lang} onPass={() => { setOv((o) => o ? { ...o, profile: { ...o.profile, unlockedLevels: [...o.profile.unlockedLevels, level] }, levels: o.levels.map((l) => l.id === level ? { ...l, locked: false } : l) } : o); openLevel(level, [...unlocked, level]); }} onBack={() => setView("onboard")} />
      )}

      {view === "sheet" && sheet && (
        <SheetView sheet={sheet} done={done} doneCount={doneCount} total={sheetKeys.length} onToggle={toggle}
          levels={ov?.levels ?? []} current={level} onPick={(lv) => openLevel(lv)} onChange={() => setView("onboard")}
          sheets={sheetMeta} activeSheet={activeSheet} onSwitchSheet={switchSheet} isLeveled={isLeveled} />
      )}
    </div>
  );
}

/* ── Onboarding ── */
function Onboard({ lang, setLang, level, setLevel, unlocked, onContinue, sheets, activeSheet, setActiveSheet }:
  { lang: string; setLang: (v: string) => void; level: string; setLevel: (v: string) => void; unlocked: string[]; onContinue: () => void;
    sheets: SheetMeta[]; activeSheet: string; setActiveSheet: (v: string) => void }) {
  const selectedMeta = sheets.find((s) => s.id === activeSheet);
  const isLeveled = selectedMeta?.leveled ?? true;
  return (
    <div className="panel" style={{ padding: "clamp(18px,4vw,32px)", maxWidth: 760 }}>
      <h1 style={{ fontSize: 22, marginBottom: 6 }}>Build your DSA roadmap</h1>
      <p style={{ color: "var(--muted)", fontSize: 14, marginBottom: 22 }}>Pick your preferred sheet, language, and level.</p>

      <label style={{ display: "block", fontSize: 13, fontWeight: 700, marginBottom: 10 }}>Choose a DSA sheet</label>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 12, marginBottom: 26 }}>
        {sheets.map((s) => {
          const active = activeSheet === s.id;
          return (
            <button key={s.id} type="button" onClick={() => setActiveSheet(s.id)}
              style={{ textAlign: "left", padding: 16, borderRadius: 12, cursor: "pointer", background: active ? "var(--brand-soft)" : "var(--card)", border: `1.5px solid ${active ? "var(--brand)" : "var(--border-2)"}`, color: "var(--ink)", fontFamily: "inherit" }}>
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 3 }}>{s.title}</div>
              <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 6, lineHeight: 1.35 }}>{s.description.slice(0, 120)}{s.description.length > 120 ? "…" : ""}</div>
              <div style={{ fontSize: 11.5, color: "var(--faint)", display: "flex", gap: 10 }}>
                <span>{s.totalProblems} problems</span>
                <span>by {s.author}</span>
              </div>
            </button>
          );
        })}
      </div>

      <label style={{ display: "block", fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Preferred language</label>
      <select value={lang} onChange={(e) => setLang(e.target.value)}
        style={{ padding: "10px 12px", borderRadius: 9, border: "1px solid var(--border-2)", background: "var(--card)", color: "var(--ink)", fontSize: 14, fontFamily: "inherit", marginBottom: 24, minWidth: 220 }}>
        {LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
      </select>

      {isLeveled && (
        <>
          <label style={{ display: "block", fontSize: 13, fontWeight: 700, marginBottom: 10 }}>Your level</label>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12, marginBottom: 26 }}>
            {LEVELS.map((l) => {
              const active = level === l.id;
              const locked = l.id === "pro" && !unlocked.includes("pro");
              return (
                <button key={l.id} type="button" onClick={() => setLevel(l.id)}
                  style={{ textAlign: "left", padding: 16, borderRadius: 12, cursor: "pointer", background: active ? "var(--brand-soft)" : "var(--card)", border: `1.5px solid ${active ? "var(--brand)" : "var(--border-2)"}`, color: "var(--ink)", fontFamily: "inherit" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 15, marginBottom: 5 }}>
                    {l.label}
                    {locked && <span style={{ fontSize: 10.5, fontWeight: 700, color: "var(--brand)", background: "var(--brand-soft)", border: "1px solid var(--brand)", borderRadius: 999, padding: "1px 7px" }}>TEST</span>}
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.4 }}>{l.desc}</div>
                </button>
              );
            })}
          </div>
        </>
      )}

      <button type="button" onClick={onContinue} className="btn brand" style={{ padding: "11px 22px", fontSize: 14, fontWeight: 700 }}>
        {isLeveled && level === "pro" && !unlocked.includes("pro") ? "Continue to placement test →" : "Show my roadmap →"}
      </button>
    </div>
  );
}

/* ── Sheet ── */
function SheetView({ sheet, done, doneCount, total, onToggle, levels, current, onPick, onChange, sheets, activeSheet, onSwitchSheet, isLeveled }:
  { sheet: Sheet; done: Set<string>; doneCount: number; total: number; onToggle: (k: string) => void; levels: Overview["levels"]; current: string; onPick: (lv: string) => void; onChange: () => void;
    sheets: SheetMeta[]; activeSheet: string; onSwitchSheet: (id: string) => void; isLeveled: boolean }) {
  const pct = total ? Math.round((doneCount / total) * 100) : 0;
  return (
    <>
      <div className="panel" style={{ padding: 18 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, marginBottom: 14 }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <h1 style={{ fontSize: 20 }}>{sheet.title}</h1>
            <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 3 }}>{sheet.blurb}</p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <select value={activeSheet} onChange={(e) => onSwitchSheet(e.target.value)}
              style={{ padding: "7px 10px", borderRadius: 9, border: "1px solid var(--border-2)", background: "var(--card)", color: "var(--ink)", fontSize: 13, fontFamily: "inherit", cursor: "pointer" }}>
              {sheets.map((s) => <option key={s.id} value={s.id}>{s.title} ({s.totalProblems})</option>)}
            </select>
            <button type="button" onClick={onChange} className="btn" style={{ fontSize: 13 }}>Settings</button>
          </div>
        </div>
        {isLeveled && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
            {levels.map((l) => (
              <button key={l.id} type="button" onClick={() => onPick(l.id)}
                style={{ fontSize: 12.5, fontWeight: 600, padding: "5px 12px", borderRadius: 999, cursor: "pointer", fontFamily: "inherit", border: `1px solid ${l.id === current ? "var(--brand)" : "var(--border-2)"}`, background: l.id === current ? "var(--brand-soft)" : "var(--card)", color: l.id === current ? "var(--brand)" : "var(--muted)" }}>
                {l.title.split(" — ")[0]}{l.locked ? " 🔒" : ""}
              </button>
            ))}
          </div>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ flex: 1, height: 10, borderRadius: 999, background: "var(--border)", overflow: "hidden" }}>
            <div style={{ width: `${pct}%`, height: "100%", background: "var(--brand)", transition: "width .3s" }} />
          </div>
          <span style={{ fontSize: 13, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{doneCount} / {total}</span>
        </div>
      </div>

      {sheet.steps.map((step, i) => {
        const keys = step.topics.flatMap((t) => t.problems.map((p) => p.key));
        const sc = keys.filter((k) => done.has(k)).length;
        return <Step key={i} step={step} done={done} onToggle={onToggle} solved={sc} count={keys.length} defaultOpen={i === 0} />;
      })}
    </>
  );
}

function Step({ step, done, onToggle, solved, count, defaultOpen }:
  { step: Sheet["steps"][number]; done: Set<string>; onToggle: (k: string) => void; solved: number; count: number; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
      <button type="button" onClick={() => setOpen((v) => !v)}
        style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", background: "transparent", border: "none", cursor: "pointer", fontFamily: "inherit", color: "var(--ink)" }}>
        <span style={{ transform: open ? "rotate(90deg)" : "none", transition: "transform .15s", color: "var(--faint)" }}>▶</span>
        <span style={{ fontSize: 15, fontWeight: 700, flex: 1, textAlign: "left" }}>{step.title}</span>
        <span style={{ fontSize: 12.5, color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>{solved}/{count}</span>
      </button>
      {open && (
        <div style={{ borderTop: "1px solid var(--border)" }}>
          {step.topics.map((topic, ti) => (
            <div key={ti}>
              {step.topics.length > 1 && <div style={{ padding: "8px 18px", fontSize: 12, fontWeight: 700, color: "var(--muted)", background: "var(--paper)" }}>{topic.title}</div>}
              {topic.problems.map((p) => {
                const d = done.has(p.key);
                const diff = p.difficulty ? DIFF[p.difficulty] : null;
                return (
                  <div key={p.key} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 18px", borderTop: "1px solid var(--border)" }}>
                    <input type="checkbox" checked={d} onChange={() => onToggle(p.key)} aria-label={`Mark ${p.title} done`} style={{ width: 17, height: 17, accentColor: "var(--brand)", cursor: "pointer", flex: "0 0 auto" }} />
                    <span style={{ flex: 1, fontSize: 14, color: d ? "var(--faint)" : "var(--ink)", textDecoration: d ? "line-through" : "none" }}>{p.title}</span>
                    {p.links?.map((lk) => (
                      <a key={lk.url} href={lk.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: "var(--brand)", textDecoration: "none", fontWeight: 600 }}>{lk.label} ↗</a>
                    ))}
                    {diff
                      ? <span style={{ fontSize: 11, fontWeight: 700, color: diff.fg, background: diff.bg, borderRadius: 999, padding: "2px 9px", flex: "0 0 auto" }}>{diff.label}</span>
                      : <span style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", background: "var(--border)", borderRadius: 999, padding: "2px 9px", flex: "0 0 auto" }}>{p.tag ?? "Concept"}</span>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Gate test ── */
function GateTest({ level, lang, onPass, onBack }: { level: string; lang: string; onPass: () => void; onBack: () => void }) {
  const [gate, setGate] = useState<GatePublic | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const monacoLang = LANGS.find((l) => l.id === lang)?.monaco ?? "python";
  const [code, setCode] = useState(starterFor(lang));
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<GateResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { roadmapApi.gate(level).then((r) => setGate(r.gate)).catch((e) => setError(e.message)); }, [level]);

  async function submit() {
    if (!gate || submitting) return;
    setSubmitting(true); setError(null); setResult(null);
    try {
      const mcqAnswers = gate.mcqs.map((_, i) => (answers[i] ?? -1));
      const r = await roadmapApi.submitGate(level, mcqAnswers, code, lang);
      setResult(r);
      if (r.passed) setTimeout(onPass, 1200);
    } catch (e) { setError((e as Error).message); }
    finally { setSubmitting(false); }
  }

  if (error && !gate) return <div className="panel" style={{ padding: 20, color: "#dc2626" }}>{error}</div>;
  if (!gate) return <div className="panel" style={{ padding: 20, color: "var(--faint)" }}>Loading placement test…</div>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="panel" style={{ padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ flex: 1 }}>
            <h1 style={{ fontSize: 20 }}>Pro placement test</h1>
            <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 3 }}>Answer 2 questions and solve 1 problem. Score 2 of 3 to unlock the Pro sheet.</p>
          </div>
          <button type="button" onClick={onBack} className="btn" style={{ fontSize: 13 }}>Back</button>
        </div>
      </div>

      {gate.mcqs.map((m, i) => (
        <div key={m.key} className="panel" style={{ padding: 18 }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 12 }}>{i + 1}. {m.q}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {m.options.map((opt, oi) => (
              <label key={oi} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderRadius: 9, cursor: "pointer", border: `1px solid ${answers[i] === oi ? "var(--brand)" : "var(--border-2)"}`, background: answers[i] === oi ? "var(--brand-soft)" : "var(--card)" }}>
                <input type="radio" name={m.key} checked={answers[i] === oi} onChange={() => setAnswers((a) => ({ ...a, [i]: oi }))} style={{ accentColor: "var(--brand)" }} />
                <span style={{ fontSize: 13.5 }}>{opt}</span>
              </label>
            ))}
          </div>
        </div>
      ))}

      <div className="panel" style={{ padding: 18 }}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>3. {gate.coding.title}</div>
        <p style={{ fontSize: 13, color: "var(--muted)", whiteSpace: "pre-wrap", marginBottom: 12 }}>{gate.coding.prompt}</p>
        <div style={{ height: 300, border: "1px solid var(--border-2)", borderRadius: 10, overflow: "hidden" }}>
          <MonacoEditor language={monacoLang} value={code} onChange={(v) => setCode(v ?? "")} height="100%"
            options={{ fontSize: 13.5, minimap: { enabled: false }, lineNumbers: "on", scrollBeyondLastLine: false, automaticLayout: true, padding: { top: 10 }, tabSize: 4 }} />
        </div>
        <div style={{ fontSize: 12, color: "var(--faint)", marginTop: 6 }}>Solving in <b>{LANGS.find((l) => l.id === lang)?.label}</b>. Read from stdin, print the answer.</div>
      </div>

      {result && (
        <div className="panel" style={{ padding: 18, borderLeft: `4px solid ${result.passed ? "#16a34a" : "#dc2626"}` }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: result.passed ? "#16a34a" : "#dc2626" }}>
            {result.passed ? "Passed — unlocking Pro sheet…" : "Not quite — try again"}
          </div>
          <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 4 }}>
            Score {result.score}/{result.max} (need {result.threshold}). MCQ: {result.mcqCorrect} correct · Code: {result.codeDetail}.
          </div>
        </div>
      )}
      {error && <div className="panel" style={{ padding: 14, color: "#dc2626", fontSize: 13 }}>{error}</div>}

      <div>
        <button type="button" onClick={submit} disabled={submitting} className="btn brand" style={{ padding: "11px 24px", fontSize: 14, fontWeight: 700 }}>
          {submitting ? "Grading…" : "Submit test"}
        </button>
      </div>
    </div>
  );
}
