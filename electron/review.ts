// The review after a mock interview: per-question feedback, speaking stats, a score with a hire / no-hire call and a
// one-week roadmap. The room saves what was said (ReviewMeta) next to the session; the AI writes the rest as JSON.
// Plain Node, no Electron, so tests run it directly.

export interface ReviewAnswer { q: string; by: string; a: string; sec: number }
export interface ReviewMeta { minutes: number; difficulty: string; voice: string; leftRoom: number; elapsedSec: number; answers: ReviewAnswer[] }
export type Verdict = "strong_hire" | "hire" | "no_hire" | "strong_no_hire";
export interface QuestionReview { score: number | null; well: string; wrong: string; better: string }
export interface RoadmapDay { day: number; focus: string; tasks: string[] }
export interface Stats { words: number; fillers: number; fillersPer100: number; topFillers: [string, number][]; wpm: number | null; avgAnswerSec: number | null; shortAnswers: number }
export interface Review { score: number; verdict: Verdict; why: string; star: string; questions: QuestionReview[]; roadmap: RoadmapDay[]; stats: Stats; by: string; at: number }
/** The `<session>.review.json` file. `done[day][task]` are the roadmap checkboxes. */
export interface ReviewFile { meta: ReviewMeta; review?: Review; done?: boolean[][] }

export const VERDICTS: Record<Verdict, string> = { strong_hire: "Strong hire", hire: "Hire", no_hire: "No hire", strong_no_hire: "Strong no hire" };

// Whisper drops many "um"s, so this counts what it wrote down: a floor, not the exact number.
const FILLERS = /\b(um+|uh+|uhm|erm|hmm+|you know|i mean|kind of|sort of|basically|literally|actually)\b|(?:^|,\s*)like(?=,)/gi;
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Filler words, pace and answer length, from the transcribed answers. */
export function speakingStats(answers: ReviewAnswer[]): Stats {
  const said = answers.filter(a => a.a.trim());
  const total = said.reduce((t, a) => t + words(a.a), 0);
  const counts = new Map<string, number>();
  for (const a of said) for (const m of a.a.matchAll(FILLERS)) {
    const w = (m[1] ?? "like").toLowerCase().replace(/^(u|e)(h|r)?m+$/, "um").replace(/^uh+$/, "uh").replace(/^hm+$/, "hmm");
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  const fillers = [...counts.values()].reduce((a, b) => a + b, 0);
  const timed = said.filter(a => a.sec >= 3);
  const sec = timed.reduce((t, a) => t + a.sec, 0);
  return {
    words: total, fillers, fillersPer100: total ? Math.round((fillers / total) * 1000) / 10 : 0,
    topFillers: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3),
    wpm: sec >= 10 ? Math.round(timed.reduce((t, a) => t + words(a.a), 0) / (sec / 60)) : null,
    avgAnswerSec: timed.length ? Math.round(sec / timed.length) : null,
    shortAnswers: answers.filter(a => words(a.a) < 15).length,
  };
}

export const REVIEW_SYSTEM = `You are the interview panel writing an honest debrief of a mock interview, to help the candidate improve.
Reply with JSON only, no Markdown, in exactly this shape:
{"score": 0-100, "verdict": "strong_hire" | "hire" | "no_hire" | "strong_no_hire", "why": "two sentences on the decision",
 "star": "one or two sentences on how well their stories followed Situation, Task, Action, Result",
 "questions": [{"n": 1, "score": 1-10, "well": "...", "wrong": "...", "better": "..."}],
 "roadmap": [{"day": 1, "focus": "...", "tasks": ["...", "..."]}]}
Rules:
- "questions" has exactly one entry per numbered answer, in the same order; "n" is that answer's number. Judge each entry only on its own question and answer.
- "well": one sentence on what they did well in that answer, or "" if nothing.
- "wrong": one sentence on the most important thing that was wrong or missing.
- "better": the stronger answer itself, word for word as they could say it in about 40 seconds, in the first person (no "For example"). If they said nothing, write it as a template with [placeholders] for the facts only they know. Use only facts from their resume or their own answer; never invent employers, projects, numbers, dates or results. Where a detail would help but isn't known, write a placeholder in square brackets such as [project name] or [result].
- Judge against the job description and the level of the role. An empty or off-topic answer scores 1-2. Be specific, not generic.
- "roadmap": exactly 7 days for the coming week, built on this interview's weakest answers and the job description: each day a short focus and 2-3 concrete tasks (redo a named question out loud, study a named topic, prepare a named story). Name questions by their topic, such as "the teammate disagreement question", never by number. Day 7 is a full mock interview.
- The candidate's words come from speech recognition and may contain mistakes; read them charitably.`;

/** The prompt: who they are and the job, how they spoke, then every question with its answer. */
export function reviewPrompt(meta: ReviewMeta, context: string, stats: Stats): { system: string; user: string } {
  const qa = meta.answers.slice(0, 20).map((x, i) => `${i + 1}. Question (asked by ${x.by}): ${x.q}\nAnswer: ${x.a.trim().slice(0, 1500) || "(no answer)"}`).join("\n\n");
  const speaking = [stats.wpm && `${stats.wpm} words a minute`, `${stats.fillers} filler words heard`, stats.shortAnswers && `${stats.shortAnswers} very short answers`].filter(Boolean).join(", ");
  return {
    system: REVIEW_SYSTEM,
    user: `${context || "No resume or job description was given."}

The mock interview: ${meta.minutes} minutes, ${meta.difficulty} interviewer${meta.leftRoom ? `, the candidate left the interview window ${meta.leftRoom} times` : ""}. Speaking: ${speaking}.

${qa}

Write the JSON debrief.`,
  };
}

const str = (v: unknown, max = 1200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown, lo: number, hi: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : null; };

function verdictOf(v: unknown, score: number): Verdict {
  const s = String(v ?? "").toLowerCase().replace(/[\s-]+/g, "_");
  if ((Object.keys(VERDICTS) as Verdict[]).includes(s as Verdict)) return s as Verdict;
  if (/(^|_)(no|not)(_|$)/.test(s)) return /strong/.test(s) ? "strong_no_hire" : "no_hire";
  if (/hire/.test(s)) return /strong/.test(s) ? "strong_hire" : "hire";
  return score >= 80 ? "strong_hire" : score >= 60 ? "hire" : score >= 35 ? "no_hire" : "strong_no_hire";
}

/** The model's reply → a checked Review (one entry per answer, 7 roadmap days). Throws when it isn't usable JSON. */
export function parseReview(text: string, meta: ReviewMeta, by: string, now = Date.now()): Review {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  let j: Record<string, unknown>;
  try { j = JSON.parse(text.slice(a, b + 1)); } catch { throw new Error("The AI's review couldn't be read. Try again."); }
  const qs = Array.isArray(j.questions) ? (j.questions as Record<string, unknown>[]) : [];
  const questions: QuestionReview[] = meta.answers.slice(0, 20).map((_, i) => {
    const q = qs.find(x => Number(x?.n) === i + 1) ?? (qs.some(x => x?.n != null) ? {} : qs[i] ?? {});
    return { score: num(q.score, 1, 10), well: str(q.well), wrong: str(q.wrong), better: str(q.better, 2000) };
  });
  const scored = questions.map(q => q.score).filter((s): s is number => s != null);
  const score = num(j.score, 0, 100) ?? (scored.length ? Math.round((scored.reduce((x, y) => x + y, 0) / scored.length) * 10) : 0);
  const days = Array.isArray(j.roadmap) ? (j.roadmap as Record<string, unknown>[]) : [];
  // Small models say "redo question 4"; a week later nobody remembers which one that was, so name it.
  const named = (t: string) => t.replace(/\bquestion\s+(\d+)\b/gi, (m, n) => {
    const full = meta.answers[Number(n) - 1]?.q;
    if (!full) return m;
    const last = full.replace(/^.*?(?:[.!]\s+)(?=\S[^.!]*\?\s*$)/, ""); // drop a greeting before the question…
    const w = (last.split(/\s+/).length >= 5 ? last : full).split(/\s+/); // …unless that leaves only "What happened?"
    return `the question "${w.slice(0, 8).join(" ")}${w.length > 8 ? "…" : ""}"`;
  });
  const roadmap: RoadmapDay[] = days.slice(0, 7).map((d, i) => ({
    day: i + 1, focus: str(d?.focus, 160).replace(/\.$/, "") || `Day ${i + 1}`,
    tasks: (Array.isArray(d?.tasks) ? (d.tasks as unknown[]) : []).map(t => named(str(t, 300))).filter(Boolean).slice(0, 4),
  })).filter(d => d.tasks.length);
  if (!scored.length && !roadmap.length) throw new Error("The AI's review came back empty. Try again.");
  return { score, verdict: verdictOf(j.verdict, score), why: str(j.why, 600), star: str(j.star, 600), questions, roadmap,
    stats: speakingStats(meta.answers), by, at: now };
}

/** The review as the "## Recap" section, so the summary card, the website and the weekly mail keep working. */
export function recapMarkdown(r: Review, meta: ReviewMeta): string {
  const qs = meta.answers.slice(0, r.questions.length);
  const weakest = r.questions.map((q, i) => ({ ...q, i })).filter(q => q.wrong).sort((x, y) => (x.score ?? 11) - (y.score ?? 11)).slice(0, 3);
  return [
    `**${r.score}/100 · ${VERDICTS[r.verdict]}.** ${r.why}`, "",
    "## Questions asked", ...qs.map((x, i) => `${i + 1}. ${x.q}`), "",
    "## Stronger answers", ...qs.flatMap((x, i) => r.questions[i]?.better ? [`**${i + 1}. ${x.q}**`, "", r.questions[i].better, ""] : []),
    "## Work on", ...weakest.map(q => `- ${q.wrong}`), ...(r.star ? [`- ${r.star}`] : []),
  ].join("\n");
}

/** The questions to practise again: the ones scored 6 or lower, weakest first. */
export const weakQuestions = (r: Review, meta: ReviewMeta) =>
  r.questions.map((q, i) => ({ q: meta.answers[i]?.q, s: q.score ?? 0 })).filter(x => x.q && x.s <= 6).sort((x, y) => x.s - y.s).map(x => x.q as string);
