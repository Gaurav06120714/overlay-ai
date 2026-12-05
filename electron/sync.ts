// Sends interviews and practice runs to the signed-in overlayai.dev account, so the website can show progress.
// Only scores, question text, the AI recap and the target role go up: never the transcript, the answers or audio.
// Plain Node (no Electron imports) so tests can run it directly.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface SyncItem {
  clientId: string; kind: "practice" | "interview"; title: string; mode?: string | null; startedAt: number;
  durationSec?: number | null; questions: number; avgScore?: number | null;
  rounds?: { question: string; score: number | null; seconds: number }[] | null; recap?: string | null;
  review?: SyncReview | null;
}
/** A mock interview's review, for the website and the Sunday reminder: the score, the call and the week's plan. */
export interface SyncReview {
  score: number; verdict: string; why: string; wpm: number | null; fillers: number;
  roadmap: { day: number; focus: string; tasks: string[]; done: boolean[] }[];
}

/** The review file next to a session (review.ts) → what the website gets. Null without a written review. */
export function syncReview(file: { review?: { score: number; verdict: string; why: string; stats: { wpm: number | null; fillers: number }; roadmap: { day: number; focus: string; tasks: string[] }[] }; done?: boolean[][] } | null): SyncReview | null {
  const r = file?.review;
  if (!r) return null;
  return {
    score: r.score, verdict: r.verdict, why: r.why.slice(0, 600), wpm: r.stats.wpm, fillers: r.stats.fillers,
    roadmap: r.roadmap.slice(0, 7).map((d, i) => ({ day: d.day, focus: d.focus.slice(0, 160), tasks: d.tasks.slice(0, 4).map(t => t.slice(0, 300)), done: d.tasks.slice(0, 4).map((_, j) => !!file?.done?.[i]?.[j]) })),
  };
}
export type PracticeRun = { id: string; started: number; mode: string; rounds: { question: string; score: number | null; seconds: number }[] };
/** What was already sent, per account: clientId → hash of what was sent, and the target role last sent. */
export type SyncState = { account: string; sent: Record<string, string>; role?: string };

const PRACTICE_TITLE: Record<string, string> = { general: "Practice interview", coding: "Coding practice", behavioral: "Behavioral practice", system_design: "System design practice", hr: "HR round practice" };

export function practiceItem(r: PracticeRun): SyncItem | null {
  if (!r.rounds?.length) return null;
  const scored = r.rounds.map(x => x.score).filter((s): s is number => typeof s === "number");
  return {
    clientId: `p:${r.id}`, kind: "practice", title: PRACTICE_TITLE[r.mode] ?? "Practice interview", mode: r.mode,
    startedAt: Math.round(r.started), questions: r.rounds.length,
    durationSec: Math.round(r.rounds.reduce((t, x) => t + (x.seconds || 0), 0)),
    avgScore: scored.length ? Math.round((scored.reduce((a, b) => a + b, 0) / scored.length) * 10) / 10 : null,
    rounds: r.rounds.map(x => ({ question: x.question.slice(0, 400), score: x.score, seconds: Math.round(x.seconds) })),
  };
}

/**
 * An interview session file ("2026-12-02 12-18 Acme.md") → its date, company, number of questions answered and the
 * AI recap. Practice session files are skipped (practice comes from the practice history, with scores), and so is a
 * session with nothing answered and no recap.
 */
export function interviewItem(name: string, md: string, mtime: number): SyncItem | null {
  const m = name.match(/^(\d{4})-(\d\d)-(\d\d) (\d\d)-(\d\d)(?: (.*?))?(?: \(\d+\))?\.md$/);
  const label = (m?.[6] ?? "").trim();
  if (/^Practice\b/.test(label)) return null;
  const [body, recapPart = ""] = md.split("\n## Recap\n");
  const questions = (body.match(/^### \d+\./gm) ?? []).length;
  const recap = recapPart.replace(/^_[^\n]*_\n/, "").trim().slice(0, 12000);
  if (!questions && !recap) return null;
  const startedAt = m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : Math.round(mtime);
  const sec = Math.round((mtime - startedAt) / 1000); // the last save is when the call ended
  return {
    clientId: `s:${name}`.slice(0, 200), kind: "interview",
    title: label && label !== "Interview" ? `Interview · ${label}`.slice(0, 120) : "Interview",
    startedAt, questions, recap: recap || null, durationSec: m && sec >= 60 && sec <= 6 * 3600 ? sec : null,
  };
}

/** Everything that could be synced: practice runs plus interview files in the sessions folder. */
export function collect(sessionsDir: string, history: PracticeRun[]): SyncItem[] {
  const items = history.map(practiceItem).filter((x): x is SyncItem => !!x);
  let files: string[] = [];
  try { files = fs.readdirSync(sessionsDir).filter(f => f.endsWith(".md")); } catch { /* no sessions yet */ }
  for (const f of files) {
    try {
      const p = path.join(sessionsDir, f);
      const it = interviewItem(f, fs.readFileSync(p, "utf8"), fs.statSync(p).mtimeMs);
      if (!it) continue;
      let rf = null;
      try { rf = JSON.parse(fs.readFileSync(p.replace(/\.md$/, ".review.json"), "utf8")); } catch { /* no review */ }
      const review = syncReview(rf);
      items.push(review ? { ...it, review } : it);
    } catch { /* unreadable file: skip */ }
  }
  return items;
}

const hash = (i: SyncItem) => crypto.createHash("sha1").update(JSON.stringify(i)).digest("hex");

/** The items that are new or changed since they were last sent for this account. */
export function pending(items: SyncItem[], state: SyncState, account: string): SyncItem[] {
  const sent = state.account === account ? state.sent : {};
  return items.filter(i => sent[i.clientId] !== hash(i));
}

/** Sends pending items in batches of 50, with the target role (so the website's readiness is weighted the same way).
 *  A changed role with nothing else to send goes alone. Returns the new state; stops at the first failed batch. */
export async function push(site: string, token: string, account: string, items: SyncItem[], state: SyncState,
  fetchImpl: typeof fetch = fetch, targetRole = ""): Promise<{ state: SyncState; sent: number; error?: string }> {
  const role = targetRole.trim().slice(0, 120);
  const mine = state.account === account;
  const next: SyncState = { account, sent: mine ? { ...state.sent } : {}, role: mine ? state.role : undefined };
  const todo = pending(items, state, account);
  const batches: SyncItem[][] = [];
  for (let i = 0; i < todo.length; i += 50) batches.push(todo.slice(i, i + 50));
  if (!batches.length && next.role !== role) batches.push([]);
  let sent = 0;
  for (const batch of batches) {
    try {
      const r = await fetchImpl(`${site}/api/interviews/sync`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ items: batch, role }), signal: AbortSignal.timeout(20000),
      });
      if (!r.ok) return { state: next, sent, error: `HTTP ${r.status}` };
    } catch (e) { return { state: next, sent, error: (e as Error).message }; }
    for (const it of batch) next.sent[it.clientId] = hash(it);
    next.role = role;
    sent += batch.length;
  }
  return { state: next, sent };
}
