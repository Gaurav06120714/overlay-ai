"use client";

// "Interview readiness": one number from coding practice and mock-interview scores, with the next step for each part.
import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/utils/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";
type Run = { kind: string; startedAt: string; questions: number; avgScore: number | null };

/** 0–100: coding (150 solved = full 40), answer quality (recent average, 40), practice in the last 14 days (20 answers = full 20). */
export function readiness(solved: number, runs: Run[]) {
  const practice = runs.filter((r) => r.kind === "practice");
  const scored = practice.filter((r) => r.avgScore != null).slice(0, 10);
  const avg = scored.length ? scored.reduce((t, r) => t + (r.avgScore as number), 0) / scored.length : 0;
  const since = Date.now() - 14 * 864e5;
  const recent = practice.filter((r) => Date.parse(r.startedAt) >= since).reduce((t, r) => t + r.questions, 0);
  const parts = {
    coding: Math.round(Math.min(solved / 150, 1) * 40),
    answers: Math.round((avg / 10) * 40),
    habit: Math.round(Math.min(recent / 20, 1) * 20),
  };
  return { total: parts.coding + parts.answers + parts.habit, parts, avg: Math.round(avg * 10) / 10, recent, solved };
}

export function ReadinessCard({ solved }: { solved: number }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  useEffect(() => {
    apiFetch(`${API_URL}/interviews`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => setRuns(d.items || []))
      .catch(() => setRuns([]));
  }, []);
  if (runs === null) return null;

  const r = readiness(solved, runs);
  const rows: [string, number, number, string, string, string][] = [
    ["Coding", r.parts.coding, 40, `${r.solved} solved`, "/coding-hub", "Solve a problem"],
    ["Answer quality", r.parts.answers, 40, r.avg ? `${r.avg}/10 recent average` : "no graded answers yet", "/app#interview", "Mock interview"],
    ["Practice habit", r.parts.habit, 20, `${r.recent} answers in 14 days`, "/app#interview", "Practise now"],
  ];
  const weakest = rows.slice().sort((a, b) => a[1] / a[2] - b[1] / b[2])[0];
  return (
    <section className="panel" aria-label="Interview readiness">
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <h2 className="h" style={{ margin: 0 }}>Interview readiness</h2>
        <Link href={weakest[4]} className="btn sm brand">Next: {weakest[5]}</Link>
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 6, margin: "10px 0 12px" }}>
        <span style={{ fontSize: 34, fontWeight: 700, lineHeight: 1 }}>{r.total}</span>
        <span style={{ color: "var(--muted)", fontSize: 14 }}>/ 100</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {rows.map(([name, v, max, note]) => (
          <div key={name} style={{ fontSize: 13.5 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 5 }}>
              <span style={{ fontWeight: 600 }}>{name}</span>
              <span style={{ color: "var(--muted)", textAlign: "right" }}>{v}/{max} · {note}</span>
            </div>
            <div role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={max} aria-valuenow={v}
              style={{ height: 8, borderRadius: 99, background: "var(--border)", overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${(v / max) * 100}%`, background: "var(--brand)", borderRadius: 99 }} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
