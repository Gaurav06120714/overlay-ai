// The AI coach: a plan built only from the candidate's own results (graded practice answers, what the grader said
// was missing, how they spoke, mock interview reviews and the readiness score). Pure functions; main.ts calls the AI.
import type { Review } from "./review";

export interface CoachRound { question: string; score: number | null; seconds: number; gaps?: string[]; words?: number; wpm?: number | null; fillers?: number }
export interface CoachRun { started: number; mode: string; rounds: CoachRound[] }
export interface ReadinessResult {
  score: number | null; band: string | null; confidence: string | null; next: string; profileLabel: string;
  areas: { key: string; label: string; n: number; skill: number | null }[];
}
export interface CoachFocus { title: string; evidence: string; drill: string }
export interface Coach { summary: string; focus: CoachFocus[]; questions: string[]; habit: string; by: string; at: number; basis: number }

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { paceLabel } = require("../../renderer/speech-stats.js") as { paceLabel: (wpm: number) => string };

/** The one speaking habit worth fixing, worked out from the numbers (not by the AI), or "". */
export function coachHabit(runs: CoachRun[], reviews: Review[]): string {
  const spoken = runs.flatMap(r => r.rounds).filter(a => a.words && a.wpm);
  const last = reviews.slice().sort((a, b) => b.at - a.at)[0]?.stats;
  if (spoken.length) {
    const words = spoken.reduce((t, a) => t + (a.words ?? 0), 0), per100 = spoken.reduce((t, a) => t + (a.fillers ?? 0), 0) / words * 100;
    if (per100 > 3) return `Filler words: ${per100.toFixed(1)} per 100 words in your spoken practice answers (aim for under 3). When you need a moment, pause instead of saying "um" or "like".`;
  }
  if (last && last.fillersPer100 > 3) return `Filler words: ${last.fillersPer100} per 100 words in your last mock interview (aim for under 3). Pause instead of filling the silence.`;
  const wpm = spoken.length ? Math.round(mean(spoken.map(a => a.wpm as number))) : last?.wpm;
  if (wpm && paceLabel(wpm) !== "good pace") return `Pace: ${wpm} words a minute is ${paceLabel(wpm)} (aim for 110 to 160). ${wpm < 110 ? "Plan your first sentence before you start so you don't search for words." : "Slow down and finish each point before the next."}`;
  if (last && last.shortAnswers >= 3) return `${last.shortAnswers} short answers in your last mock interview: give each answer a point, an example and a result.`;
  return "";
}

const MODE: Record<string, string> = { general: "Technical", coding: "Coding", behavioral: "Behavioral", system_design: "System design", hr: "HR" };
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;

/** How many results the plan was built from: a new graded answer or mock review makes the saved plan out of date. */
export const coachBasis = (runs: CoachRun[], reviews: Review[]) =>
  runs.reduce((n, r) => n + r.rounds.filter(x => typeof x.score === "number").length, 0) + reviews.length;

/** The candidate's results as plain text for the prompt. Null when there's too little to coach from. */
export function coachDigest(runs: CoachRun[], reviews: Review[], ready: ReadinessResult): string | null {
  if (ready.score == null) return null;
  const answers = runs.slice().sort((a, b) => a.started - b.started)
    .flatMap(r => r.rounds.filter(x => typeof x.score === "number").map(x => ({ ...x, mode: r.mode, score: x.score as number })));
  const lines = [`Readiness for a ${ready.profileLabel} interview: ${ready.score}/100 (${ready.band}, ${ready.confidence} confidence).`,
    `By area: ${ready.areas.filter(a => a.n).map(a => `${a.label} ${a.skill}/100 (${a.n})`).join("; ")}.`];
  const untested = ready.areas.filter(a => !a.n).map(a => a.label);
  if (untested.length) lines.push(`Not practised yet: ${untested.join(", ")}.`);
  if (answers.length >= 6) lines.push(`Score trend: first 3 answers average ${mean(answers.slice(0, 3).map(a => a.score)).toFixed(1)}/10, last 3 average ${mean(answers.slice(-3).map(a => a.score)).toFixed(1)}/10.`);

  const notable = answers.slice().reverse().filter(a => a.score <= 6 || a.gaps?.length).slice(0, 15);
  if (notable.length) lines.push("", "Recent practice answers, newest first (score, and what the grader said was missing or wrong):",
    ...notable.map(a => `- [${MODE[a.mode] ?? "Technical"}] "${a.question}" ${a.score}/10${a.gaps?.length ? `: ${a.gaps.join("; ")}` : ""}`));

  const spoken = answers.filter(a => a.words && a.wpm);
  if (spoken.length) {
    const words = spoken.reduce((t, a) => t + (a.words ?? 0), 0), fillers = spoken.reduce((t, a) => t + (a.fillers ?? 0), 0);
    const wpm = Math.round(mean(spoken.map(a => a.wpm as number)));
    lines.push("", `Speaking, from ${spoken.length} spoken practice answer${spoken.length > 1 ? "s" : ""}: ${wpm} words a minute on average (${paceLabel(wpm)}), ${(fillers / words * 100).toFixed(1)} filler words per 100 words.`);
  }
  const mocks = reviews.slice().sort((a, b) => b.at - a.at).slice(0, 3);
  if (mocks.length) lines.push("", "Mock interviews, newest first:", ...mocks.map(r => {
    const wrong = r.questions.filter(q => q.wrong && (q.score ?? 10) <= 6).map(q => q.wrong).slice(0, 3);
    const s = r.stats;
    return `- ${r.score}/100 (${r.verdict.replace(/_/g, " ")})${s?.wpm ? `, ${s.wpm} words a minute (${paceLabel(s.wpm)})` : ""}${s ? `, ${s.fillersPer100} fillers per 100 words, ${s.shortAnswers} short answers` : ""}${wrong.length ? `. Weak points: ${wrong.join(" | ")}` : ""}`;
  }));
  return lines.join("\n");
}

export const COACH_SYSTEM = `You are an interview coach writing a short, personal coaching plan from the candidate's own results.
Reply with JSON only, in exactly this shape:
{"summary": "two sentences", "focus": [{"title": "...", "evidence": "...", "drill": "..."}], "questions": ["...", "..."]}
Rules:
- Use only the data you are given. Never invent scores, answers, interviews, employers or results.
- "focus": 2 or 3 items, the most impactful first, each about one thing. Each is a pattern in the data: a concept they keep missing, an area that scores low or is untested, or a weak point from a mock interview. Speaking habits are handled separately, so leave them out.
- "evidence": the real numbers or questions from the data that show it (for example "4/10 on 'How does a hash map work?', missing collision handling").
- "drill": one concrete thing to do in 10 to 20 minutes: what to study or rehearse and how they'll know they've got it. Never just "practise more".
- "questions": 3 to 5 practice questions aimed at those gaps, worded as an interviewer would ask them. They are for practice; don't say a company asks them.
- "summary": where they stand and the single most useful next step. Plain and honest, no flattery.`;

export function coachPrompt(digest: string, context: string) {
  return { system: COACH_SYSTEM, user: `${context ? `About the candidate:\n${context}\n\n` : ""}Their results:\n${digest}` };
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** Reads the AI's JSON plan; throws if it isn't usable. */
export function parseCoach(text: string, by: string, basis: number, habit = ""): Coach {
  let j: Record<string, unknown>;
  try { const a = text.indexOf("{"), b = text.lastIndexOf("}"); j = JSON.parse(text.slice(a, b + 1)); } catch { throw new Error("The coach's reply couldn't be read. Try again."); }
  const focus = (Array.isArray(j.focus) ? j.focus : []).slice(0, 3).map((f: Record<string, unknown>) => ({ title: str(f?.title, 120), evidence: str(f?.evidence, 400), drill: str(f?.drill, 500) }))
    .filter(f => f.title && f.drill);
  const questions = (Array.isArray(j.questions) ? j.questions : []).map(q => str(q, 300)).filter(Boolean).slice(0, 5);
  if (!focus.length || !questions.length) throw new Error("The coach's reply was incomplete. Try again.");
  return { summary: str(j.summary, 600), focus, questions, habit, by, at: Date.now(), basis };
}
