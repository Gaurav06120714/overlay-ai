import Anthropic from "@anthropic-ai/sdk";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import type { CloudPreset, KeyName, Mode, Settings } from "./settings";
import { SITE } from "./account";

/** Languages offered for transcription (whisper codes). Anything but English uses the multilingual speech model. */
export const LANGUAGES: Record<string, string> = {
  en: "English", auto: "Detect automatically", hi: "Hindi", te: "Telugu", ta: "Tamil", kn: "Kannada", ml: "Malayalam",
  mr: "Marathi", bn: "Bengali", gu: "Gujarati", pa: "Punjabi", ur: "Urdu", es: "Spanish", fr: "French", de: "German",
  pt: "Portuguese", ar: "Arabic", zh: "Chinese", ja: "Japanese", ko: "Korean",
};

export type Line = { who: "me" | "them"; text: string };
export interface AskRequest {
  transcript: Line[];
  screenshot?: string | null;
  /** Replaces the interview prompt (used for the after-interview recap). */
  prompt?: { system: string; user: string };
  /** Ask for a JSON reply (Ollama's JSON mode; other providers follow the prompt). */
  json?: boolean;
  /** Set by the main process, never the page: the problem open in the browser and/or the user's own past solution. */
  context?: string;
  /** A question the candidate typed in the popup's ask bar (to the assistant, not from the interviewer). */
  typed?: string;
}

/** What the providers need. Passed in (instead of read from Electron) so tests can run this file in plain Node. */
export type AiSettings = Pick<Settings, "provider" | "ollamaModel" | "ollamaVisionModel" | "claudeModel" | "cloudPreset" | "cloudModel" | "mode" | "resume" | "jobDescription" | "name" | "role" | "company">
  & Partial<Pick<Settings, "language" | "answerInTheirLanguage">>
  & { /** From "Your solved problems" (loaded by the main process): totals and strongest / least practised topics. */ practiceRecord?: string };

export const RECAP_SYSTEM = `You are an interview coach. You get the transcript of a finished interview ("Them" is the interviewer, "Me" is the candidate) and the answers that were suggested during it.
Write, in Markdown:
## Questions asked
A numbered list of the interviewer's questions.
## Stronger answers
For each question, 2-3 bullet points the candidate could say next time.
## Work on
Three specific things to improve.
Be concise and concrete. Don't invent facts about the candidate.`;
export interface AiConfig { settings: AiSettings; key: (name: KeyName) => string }

const OLLAMA = "http://127.0.0.1:11434";
// Warm-up and answers must use identical options: a different num_ctx makes Ollama reload the whole model.
const OLLAMA_OPTIONS = { num_ctx: 8192 };
const HISTORY_LINES = 12; // the latest question plus a little context; older lines pull small models off topic

export const CLOUD: Record<CloudPreset, { name: string; baseURL: string; keyUrl: string }> = {
  overlay: { name: "Overlay cloud (free)", baseURL: `${SITE}/api/ai/v1`, keyUrl: SITE },
  gemini: { name: "Google Gemini", baseURL: "https://generativelanguage.googleapis.com/v1beta/openai", keyUrl: "https://aistudio.google.com/apikey" },
  groq: { name: "Groq", baseURL: "https://api.groq.com/openai/v1", keyUrl: "https://console.groq.com/keys" },
  openrouter: { name: "OpenRouter", baseURL: "https://openrouter.ai/api/v1", keyUrl: "https://openrouter.ai/keys" },
  openai: { name: "ChatGPT (OpenAI API)", baseURL: "https://api.openai.com/v1", keyUrl: "https://platform.openai.com/api-keys" },
};

/** Which saved key a preset uses: Overlay cloud uses the account token from "Sign in with Google". */
export const cloudKeyName = (preset: CloudPreset): KeyName => (preset === "overlay" ? "library" : preset);

/** Model lists also include embedding, audio and image models: keep the ones that can chat. */
export function chatModels(preset: CloudPreset, ids: string[]): string[] {
  if (preset === "openrouter") return ids.filter(m => m.endsWith(":free"));
  if (preset === "openai") return ids.filter(m => /^(gpt-|o\d|chatgpt-)/.test(m) && !/audio|realtime|transcribe|tts|image|search|embedding/.test(m));
  return ids;
}

const MODES: Record<Mode, string> = {
  general: "Start with 2-4 short bullet points the candidate can say out loud, then one or two sentences of detail only if it helps.",
  coding: "This is a coding conversation. If there is a problem (in the transcript or on the screenshot), give: the approach in 1-2 lines, clean working code in the language shown (default Python), and time/space complexity. Keep prose short.",
  behavioral: "This is a behavioral interview. Answer the latest question as a short STAR story (Situation, Task, Action, Result) the user can say in about a minute, using the resume for real details. Never invent employers, numbers or projects that aren't in the resume. If the latest question is technical rather than about experience, just answer it directly.",
  system_design: "This is a system design interview. Answer in the order a strong candidate talks: clarify requirements and scale, the main components, the data model, how a request flows, then bottlenecks and trade-offs. Short bullets the user can say out loud.",
  hr: "This is an HR round (fit, motivation, salary, notice period, relocation, strengths and weaknesses). Give a short, honest, positive answer the user can say in under a minute, using real details from the resume. Never invent numbers or offers.",
};

/** Keeps very long resumes / job posts from overflowing a local model's memory (which silently drops the prompt's start). */
export const MAX_RESUME = 12000, MAX_JOB = 6000;
const cap = (t: string, n: number) => (t.length > n ? `${t.slice(0, n)}\n[…trimmed]` : t);

/** Who the user is, their resume and the job: the stable context every prompt starts with. */
export function contextOf(s: AiSettings): string {
  const who = [s.name && `The user is ${s.name}.`, (s.role || s.company) && `They are interviewing for ${[s.role, s.company && `at ${s.company}`].filter(Boolean).join(" ")}.`].filter(Boolean).join(" ");
  return [who, s.resume && `User's resume:\n${cap(s.resume, MAX_RESUME)}`, s.practiceRecord, s.jobDescription && `Job description:\n${cap(s.jobDescription, MAX_JOB)}`].filter(Boolean).join("\n\n");
}

/** For a non-English conversation: which language to expect, and which to answer in. Empty for English. */
export function languageLine(s: AiSettings): string {
  const code = s.language ?? "en";
  if (code === "en") return "";
  const name = LANGUAGES[code] ?? code;
  const heard = code === "auto" ? "The conversation may not be in English, or may mix languages." : `The conversation may be in ${name}, or mix ${name} and English.`;
  return `\n${heard} ${s.answerInTheirLanguage ? "Answer in the language Them used." : "Always answer in English."}`;
}

export function systemPrompt(s: AiSettings): string {
  const ctx = contextOf(s);
  // Long, stable context (resume, job) first and the short per-mode instructions last: Ollama reuses work on an
  // unchanged prefix, so switching the interview type doesn't make it re-read the whole resume.
  return `You are the private assistant of a job candidate during a live interview. Only the candidate sees what you write. In the transcript "Them" is the interviewer and "Me" is the candidate; speech recognition can add nonsense lines, so ignore lines that make no sense.${ctx ? `\n\n${ctx}` : ""}

Write what the candidate should say next, as the candidate, answering exactly the question asked and nothing else.
- Technical or knowledge questions: explain the answer itself, clearly and correctly. Don't bring up the candidate's projects unless the question asks for experience.
- Questions about the candidate (introduction, projects, experience, motivation, stories): speak in the first person, using their background.
- Never repeat, reword or list the question, never ask the interviewer anything, and never ask the user for their resume or details.
- ${s.resume?.trim() ? "Use only real facts from the resume; never invent employers, numbers or projects. For a story the resume doesn't contain (a conflict, a failure), use a real project from the resume as the setting and keep the specifics general." : "No resume was given, so you know nothing about the candidate's real projects, employers or numbers: never make them up. If the question is about their own projects or experience, give a short first-person answer with [brackets] where their real details go (for example \"I built [project] using [tech]\"), and end with: _(Add your resume in Overlay for answers about your real projects.)_"}

${MODES[s.mode]}${languageLine(s)}
Don't start with "Me:" and don't repeat the transcript. Use Markdown. Put code in fenced code blocks.`;
}

/** Whisper on a quiet or noisy mic produces stock phrases ("Thank you.", "Bye!") and fragments; they mislead the AI. */
const NOISE = /^(?:-\s*)?(?:thank you|thanks(?: for watching)?|bye|you|okay|ok|yeah|yes|no|hmm+|um+|uh+|so|right|three|this is me|i love you|i'm sorry|sorry)[.!?]*$/i;
export const isNoise = (t: string) => NOISE.test(t.trim()) || t.trim().split(/\s+/).length < 2;

export function userText(req: AskRequest): string {
  // Drop the candidate's noise lines (mic hallucinations) before they reach the model.
  const lines = req.transcript.filter(t => t.who === "them" || !isNoise(String(t.text))).slice(-HISTORY_LINES);
  const convo = lines.map(t => `${t.who === "me" ? "Me" : "Them"}: ${String(t.text)}`).join("\n");
  const ctx = req.context ? `${req.context}\n\n` : "";
  // Typed in the popup's ask bar: a request from the candidate to you, not something the interviewer said.
  if (req.typed) {
    return `${ctx}${convo ? `For reference only, the conversation so far (don't answer it unless the typed question refers to it):\n${convo}\n\n` : ""}The candidate typed this to you (not said out loud): "${req.typed}"\n` +
      `Answer this typed question, not an earlier one. If it asks what to say or how to reply, write exactly what the candidate should say to the interviewer's latest question, in the first person. If it asks for a list (for example the projects on the resume), list every item with one line each. Otherwise answer it directly and briefly.`;
  }
  if (!convo) return ctx ? `${ctx}No conversation yet. Help the user solve the problem above.` : "No conversation yet. Help with what's on the screenshot.";
  // Small local models drift back to earlier questions; name the one to answer explicitly.
  const latest = [...lines].reverse().find(t => t.who === "them");
  return `${ctx}Conversation so far:\n${convo}${latest ? `\n\nThe interviewer just asked: "${latest.text}"\nWrite what the candidate should say now.` : ""}`;
}

// ---------------- prep and practice ----------------

export type Rewrite = "shorter" | "detail" | "simpler" | "example";
export type Task =
  | { kind: "prep" }                                       // likely questions with talking points
  | { kind: "question"; asked: string[]; last?: PracticeLast; followUps?: number } // practice: the next question, adapted to the last answer
  | { kind: "feedback"; question: string; answer: string; delivery?: string } // practice: score one answer (JSON, docs/evaluate.js)
  | { kind: "hint"; question: string }                     // practice: talking points, not the answer
  | { kind: "rewrite"; style: Rewrite; question: string; answer: string }; // popup: redo the shown answer

export const REWRITES: Record<Rewrite, string> = {
  shorter: "Make it much shorter: at most 3 brief bullet points, the most important first.",
  detail: "Give more detail: add the reasoning, specifics and trade-offs a strong candidate would mention.",
  simpler: "Say it in simpler words: plain language a non-expert understands, short sentences, no jargon.",
  example: "Add one concrete example (from the resume if it fits, otherwise a realistic one) that illustrates the answer.",
};

export const PREP_SYSTEM = `You are an interview coach. From the candidate's details, predict the 10 questions they are most likely to be asked for this role: a mix of resume-specific, role-specific technical and behavioral questions.
Format: a numbered Markdown list. On each numbered line write the actual question in bold (a real question for this candidate, ending with "?"), then 2-3 indented "-" bullets with short talking points under it.
Write the talking points using only facts from the resume (never invent employers, numbers or projects). No introduction or closing text.`;

/** The shared answer evaluator (rubrics, scoring rules, parsing). The website serves the same file. From
 *  dist/electron (and inside the app's asar) the repo root is two levels up. */
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const Evaluate = require("../../docs/evaluate.js") as {
  SCORING_RULES: string;
  evalPrompt: (a: { type: string; question: string; answer: string; context?: string; delivery?: string }) => { system: string; user: string };
};

export const HINT_SYSTEM = `You are an interview coach. The candidate is stuck on a practice question. Give a hint, not the answer:
- 3 short bullet points: what a strong answer should cover, in the order to say it
- for a story question, which experience from their resume to use
- for a technical question, the key idea or approach only, no code
Use only facts from the resume. Under 70 words. No introduction.`;

const FOCUS: Record<Mode, string> = {
  general: "Mix questions about their resume, the role and how they work.",
  coding: "Ask technical and coding questions that fit the role and their skills (a small problem to solve, a concept to explain, a design trade-off).",
  behavioral: "Ask behavioral questions (teamwork, conflict, failure, leadership, impact) tied to their resume.",
  system_design: "Ask system design questions sized to their level (design a URL shortener, a chat app, a rate limiter, a feed), or a follow-up on scaling, data models or trade-offs in a system from their resume.",
  hr: "Ask HR-round questions: why this company and role, strengths and weaknesses, where they see themselves, salary expectations, notice period, relocation, gaps or switches in their resume.",
};

/** The system and user prompts for a prep / practice task. */
export function taskPrompt(t: Task, s: AiSettings): { system: string; user: string } {
  // Same system prompt as live answers, so Ollama reuses the work it already did on the resume.
  if (t.kind === "rewrite") {
    // Small local models ignore a vague "shorter": give a hard word limit (half the original, at least 12 words).
    const limit = t.style === "shorter" ? ` Use at most ${Math.max(12, Math.round(t.answer.split(/\s+/).filter(Boolean).length / 2))} words in total.` : "";
    return { system: systemPrompt(s), user: `Them asked: "${t.question}"\n\nYour previous answer:\n${t.answer}\n\nRewrite that answer. ${REWRITES[t.style]}${limit} Reply with the new answer only.` };
  }
  const ctx = contextOf(s) || "The candidate gave no resume or job description.";
  if (t.kind === "prep") return { system: PREP_SYSTEM, user: ctx };
  if (t.kind === "feedback") return Evaluate.evalPrompt({ type: s.mode, question: t.question, answer: t.answer, context: ctx, delivery: t.delivery });
  if (t.kind === "hint") return { system: HINT_SYSTEM, user: `${ctx}\n\nQuestion: ${t.question}` };
  const job = [s.role, s.company && `at ${s.company}`].filter(Boolean).join(" ");
  const move = practiceMove(t.last, t.followUps ?? 0);
  const last = t.last && move !== "new_topic"
    ? `\n\nTheir last answer (scored ${t.last.score}/10):\nQuestion: ${t.last.question}\nAnswer: ${t.last.answer.slice(0, 1500) || "(none)"}${t.last.missing?.length ? `\nWhat was missing: ${t.last.missing.join("; ")}` : ""}\n\n${MOVES[move]}`
    : "";
  return {
    system: `You are a friendly but rigorous interviewer${job ? ` hiring for ${job}` : ""}. ${FOCUS[s.mode]}${s.practiceRecord ? " When you ask a technical question, prefer the candidate's least practised topics." : ""} Ask exactly one question, in one or two sentences. Reply with the question only: no greeting, no numbering, no answer.`,
    user: `${ctx}\n\nQuestions already asked (don't repeat them):\n${t.asked.map(q => `- ${q}`).join("\n") || "(none yet)"}${last}\n\nAsk the next question.`,
  };
}

// ---------------- mock interview (the full-screen room) ----------------

export type Difficulty = "friendly" | "normal" | "tough";
export type Stage = "opening" | "resume" | "role" | "behavioral" | "their_questions" | "closing";
export interface RoomTurn { who: "interviewer" | "candidate"; text: string; by?: string; /** interviewer turns: why it was asked */ move?: Move }

// ---------------- adaptive questioning: what to ask next depends on the last answer ----------------

/** probe: dig into what a thin answer left out · deeper: a harder follow-up on a solid answer · new_topic: move on. */
export type Move = "probe" | "deeper" | "new_topic";
/** Follow-ups in a row on one topic before moving on, so the interviewer never drills one point forever. */
export const MAX_FOLLOW_UPS = 2;
const GAVE_UP = /\b(i don'?t know|not sure|no idea|i forgot|can'?t remember|never (used|heard))\b/i;
const HAS_RESULT = /\b(result|outcome|ended up|so we|which (cut|saved|improved|reduced|increased)|improved|reduced|increased|saved|grew|percent|%|\d)\b/i;
const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** The next move in the mock interview, from the last answer and the follow-ups already asked on this topic. */
export function nextMove(turns: RoomTurn[], stage: Stage): Move {
  if (stage !== "resume" && stage !== "role" && stage !== "behavioral") return "new_topic";
  const last = turns[turns.length - 1];
  if (last?.who !== "candidate") return "new_topic";
  let followUps = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].who !== "interviewer") continue;
    if (turns[i].move === "probe" || turns[i].move === "deeper") followUps++; else break;
  }
  if (followUps >= MAX_FOLLOW_UPS) return "new_topic";
  const words = wordCount(last.text);
  if (GAVE_UP.test(last.text) && words < 40) return followUps ? "new_topic" : "probe"; // one simpler angle, then move on
  if (words < 30) return "probe";
  if (stage === "behavioral") return HAS_RESULT.test(last.text) && /\bI\b/.test(last.text) ? "new_topic" : "probe"; // a story needs their own part and the result
  return words >= 50 ? "deeper" : "new_topic";
}

/** The last graded practice answer, for the next question to build on. */
export interface PracticeLast { question: string; answer: string; score: number | null; missing?: string[] }
/** Practice: follow up on the last graded answer (its score and what the evaluator said was missing). */
export function practiceMove(last: PracticeLast | undefined, followUps: number): Move {
  if (!last || last.score == null || followUps >= MAX_FOLLOW_UPS) return "new_topic";
  if (last.score <= 5) return "probe";
  return last.score >= 8 ? "deeper" : "new_topic";
}

const MOVES: Record<Move, string> = {
  probe: "Their last answer was thin or incomplete. Ask ONE follow-up on the same point that gets at what's missing: how it works, a specific example, what they personally did, or the result. If they said they don't know, try a simpler angle on the same idea. Don't change topic.",
  deeper: "Their last answer was solid. Ask ONE harder follow-up on the same concept, one level deeper, like a real interviewer drilling down: how it works internally, an edge case, what breaks at scale, or a trade-off. Don't change topic.",
  new_topic: "Move to a topic you haven't covered yet. If they've been answering well, make it a little harder than the last one; if they've struggled, keep it at the same level.",
};
/** `panel`: two interviewers, HR (opening, behavioral, their questions, closing) and an engineer (resume, role). */
export interface RoomTask { turns: RoomTurn[]; elapsedMin: number; totalMin: number; difficulty: Difficulty; interviewer: string; panel?: { hr: string; tech: string } }

/** Who asks in this stage: on a panel, the engineer takes the resume and role questions. */
export const panelSpeaker = (stage: Stage, panel: { hr: string; tech: string }) => (stage === "resume" || stage === "role" ? panel.tech : panel.hr);

const ASKED_THEIRS = /questions? for (me|us)\b/i;
const NOTHING_ELSE = /^\W*(no\b|nope|nothing|not really|that'?s (all|it)|i'?m good|i think that'?s|no questions)/i;

/** Which part of the interview we're in: like a real one, by share of the time used. */
export function roomStage(t: Pick<RoomTask, "turns" | "elapsedMin" | "totalMin">): Stage {
  const asked = t.turns.filter(x => x.who === "interviewer").length;
  if (!asked) return "opening";
  const f = t.elapsedMin / t.totalMin;
  if (f >= 1) return "closing";
  // Once "any questions for me?" has been asked: close when they say no, or after two more exchanges.
  const ask = t.turns.findIndex(x => x.who === "interviewer" && ASKED_THEIRS.test(x.text));
  if (ask >= 0) {
    const after = t.turns.slice(ask + 1).filter(x => x.who === "interviewer").length;
    const last = t.turns[t.turns.length - 1];
    return after >= 2 || (last.who === "candidate" && NOTHING_ELSE.test(last.text)) ? "closing" : "their_questions";
  }
  if (f >= 0.88) return "their_questions";
  if (f < 0.4) return "resume";
  if (f < 0.7) return "role";
  return "behavioral";
}

const STAGES: Record<Stage, string> = {
  opening: "Open the interview: greet the candidate by first name, introduce yourself by name and role, say this will take about {total} minutes, and ask them to tell you a little about themselves.",
  resume: "This part is about their resume: a specific project, internship or experience from it.",
  role: "This part is role-specific: questions from the job description's requirements (a concept to explain, how they'd approach a problem, a trade-off), or the core skills for the role if there's no job description.",
  behavioral: "This part is behavioral: questions (teamwork, a disagreement, a failure, ownership, a tight deadline) that expect a real story.",
  their_questions: "Ask whether they have any questions for you. If they just asked you something, answer it briefly and realistically about the role and team, without inventing specific facts (offer to follow up), then ask if there's anything else.",
  closing: "Close the interview: thank them for their time, say that's all for today and that their review is ready on screen. Don't ask anything.",
};

const DIFFICULTY: Record<Difficulty, string> = {
  friendly: "Be warm and patient. Ask clear, standard questions. If they're stuck, give a small hint.",
  normal: "Be professional and realistic, like a typical first-round interviewer.",
  tough: "Be demanding like a senior interviewer at a top company: probe with follow-ups, ask about trade-offs and edge cases, little small talk.",
};

/** The interviewer's next spoken turn. Plain sentences only: the reply is read out loud as it streams. */
export function roomPrompt(t: RoomTask, s: AiSettings): { system: string; user: string } {
  const stage = roomStage(t);
  const job = [s.role || "the role", s.company && `at ${s.company}`].filter(Boolean).join(" ");
  const left = Math.max(0, Math.round(t.totalMin - t.elapsedMin));
  const label = (x: RoomTurn) => x.who === "candidate" ? "Candidate" : !t.panel || !x.by || x.by === t.interviewer ? "You" : x.by;
  const convo = t.turns.slice(-24).map(x => `${label(x)}: ${x.text.trim() || "(said nothing for 30 seconds: check in kindly, offer to rephrase or move on)"}`).join("\n");
  let who = `You are ${t.interviewer}, interviewing a candidate for ${job} in a live spoken mock interview.`;
  let todo = STAGES[stage].replace("{total}", String(t.totalMin));
  if (stage === "resume" || stage === "role" || stage === "behavioral") todo = `${todo} ${MOVES[nextMove(t.turns, stage)]}`;
  // Every question so far, past the conversation window too, so a long interview never repeats itself.
  const asked = t.turns.slice(0, -24).filter(x => x.who === "interviewer").map(x => `- ${x.text.trim().split(/\s+/).slice(-20).join(" ")}`);
  if (t.panel) {
    const hr = t.interviewer === t.panel.hr, other = hr ? t.panel.tech : t.panel.hr;
    who = `You are ${t.interviewer}, ${hr ? "the HR and hiring manager" : "a senior engineer on the team"}, on a two-person panel with ${other} (${hr ? "a senior engineer" : "HR and hiring manager"}), interviewing a candidate for ${job} in a live spoken mock interview. ${hr ? "You cover the introduction, behavioral questions, their questions and the close." : "You cover their resume, projects and the technical side of the role."}`;
    if (stage === "opening") todo = `Open the interview: greet the candidate by first name, introduce yourself and ${other} by name and role, say this will take about ${t.totalMin} minutes, and ask them to tell you a little about themselves.`;
    else if (t.turns.filter(x => x.who === "interviewer").at(-1)?.by !== t.interviewer) todo = `You're taking over from ${other}: say so in a few words, then: ${todo}`;
  }
  return {
    system: `${who} ${DIFFICULTY[t.difficulty]}
Talk like a real person on a call. Your reply is turned into speech, so:
- Write only the words you say out loud: plain sentences, no Markdown, lists, emojis, labels or stage directions.
- At most 3 short sentences and at most ONE question.
- Start with a brief, natural reaction to their last answer ("Thanks." / "Got it." / "Okay, interesting."), never a grade or praise like "Great answer!".
- Never give feedback, hints about what a good answer is, or the answer yourself (except a small hint when friendly and they're stuck).
- If they asked you to repeat or clarify, do that. If their answer was empty or cut off, ask them to go on.
- Don't repeat a question already asked. Never invent facts about the candidate; use their resume.
- The candidate's words come from speech recognition and may contain mistakes; read them charitably.`,
    user: `${contextOf(s) || "No resume or job description was given."}

${asked.length ? `Asked earlier (don't repeat these):\n${asked.join("\n")}\n\n` : ""}${convo ? `The interview so far:\n${convo}\n\n` : ""}About ${left} of ${t.totalMin} minutes left.
What to do now: ${todo}
Reply with your next turn only.`,
  };
}

const sysOf = (req: AskRequest, s: AiSettings) => req.prompt?.system ?? systemPrompt(s);
const userOf = (req: AskRequest) => req.prompt?.user ?? userText(req);

/** Streams an answer from the selected provider. Calls onText for each piece; resolves with a short label of who answered. */
export async function streamAnswer(req: AskRequest, cfg: AiConfig, onText: (t: string) => void, signal: AbortSignal): Promise<string> {
  if (cfg.settings.provider === "claude") return streamClaude(req, cfg, onText, signal);
  if (cfg.settings.provider === "cloud") return streamCloud(req, cfg, onText, signal);
  return streamOllama(req, cfg.settings, onText, signal);
}

/** Downloads an Ollama model, reporting progress 0..1 and Ollama's status text. */
export async function pullOllama(model: string, onProgress: (fraction: number, status: string) => void): Promise<void> {
  let r: Response;
  try { r = await fetch(`${OLLAMA}/api/pull`, { method: "POST", body: JSON.stringify({ model, stream: true }) }); }
  catch { throw new Error("Ollama isn't running. Install it from ollama.com and open it first."); }
  if (!r.ok || !r.body) throw new Error(`Ollama error ${r.status}`);
  await readLines(r.body, line => {
    const m = JSON.parse(line) as { status?: string; total?: number; completed?: number; error?: string };
    if (m.error) throw new Error(m.error);
    onProgress(m.total ? (m.completed ?? 0) / m.total : 0, m.status ?? "");
  });
}

/** Deletes an installed Ollama model (frees its disk space). */
export async function deleteOllama(model: string): Promise<void> {
  const r = await fetch(`${OLLAMA}/api/delete`, { method: "DELETE", body: JSON.stringify({ model }) });
  if (!r.ok) throw new Error(`Couldn't delete ${model}: ${r.status}`);
}

const OLLAMA_BINS = ["/opt/homebrew/bin/ollama", "/usr/local/bin/ollama", "/Applications/Ollama.app/Contents/Resources/ollama"];
const BREWS = ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"];

/** Is Ollama installed, running, and can we install it with Homebrew? Plus free disk space for model downloads. */
export async function ollamaStatus() {
  const binary = OLLAMA_BINS.find(b => fs.existsSync(b));
  const running = await fetch(`${OLLAMA}/api/version`, { signal: AbortSignal.timeout(1500) }).then(r => r.ok, () => false);
  const { bavail, bsize } = fs.statfsSync(os.homedir());
  return { installed: !!binary, running, app: fs.existsSync("/Applications/Ollama.app"), brew: !!BREWS.find(b => fs.existsSync(b)), freeBytes: bavail * bsize };
}

/** Installs Ollama with Homebrew (no admin password needed), reporting brew's output lines. */
export function installOllama(onLine: (line: string) => void): Promise<void> {
  const brew = BREWS.find(b => fs.existsSync(b));
  if (!brew) return Promise.reject(new Error("Homebrew isn't installed. Download Ollama from ollama.com instead."));
  return new Promise((resolve, reject) => {
    const p = spawn(brew, ["install", "ollama"], { env: { ...process.env, HOMEBREW_NO_AUTO_UPDATE: "1" } });
    const feed = (d: Buffer) => d.toString().split("\n").filter(Boolean).forEach(onLine);
    p.stdout.on("data", feed);
    p.stderr.on("data", feed);
    p.on("exit", code => (code === 0 ? resolve() : reject(new Error(`brew exited with code ${code}`))));
  });
}

/** Starts Ollama in the background (the Ollama app if present, else `ollama serve`) and waits until it answers. */
export async function startOllama(): Promise<boolean> {
  if ((await ollamaStatus()).running) return true;
  if (fs.existsSync("/Applications/Ollama.app")) spawn("open", ["-a", "Ollama"], { detached: true, stdio: "ignore" }).unref();
  else {
    const bin = OLLAMA_BINS.find(b => fs.existsSync(b));
    if (!bin) return false;
    spawn(bin, ["serve"], { detached: true, stdio: "ignore" }).unref(); // keeps running after Overlay quits, like the Ollama app
  }
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 250));
    if ((await ollamaStatus()).running) return true;
  }
  return false;
}

/** Loads an Ollama model into memory ahead of time so the first answer doesn't wait for it.
 *  With `system`, Ollama also reads the system prompt (resume, job description) now and reuses that work for the
 *  first real question, which then only has to read the new lines. */
export async function warmOllama(model: string, system = ""): Promise<boolean> {
  try {
    const r = system
      ? await fetch(`${OLLAMA}/api/chat`, { method: "POST", body: JSON.stringify({ model, stream: false, keep_alive: "30m",
          options: { ...OLLAMA_OPTIONS, num_predict: 1 }, messages: [{ role: "system", content: system }, { role: "user", content: "Ready." }] }) })
      : await fetch(`${OLLAMA}/api/generate`, { method: "POST", body: JSON.stringify({ model, prompt: "", keep_alive: "30m", options: OLLAMA_OPTIONS }) });
    await r.text();
    return r.ok;
  } catch { return false; }
}

/** Frees the memory a loaded Ollama model holds (a 7B model is ~5 GB of RAM). Ollama keeps a model loaded for
 *  keep_alive after its last use; after an interview nothing needs it, so the Mac gets the memory back now. */
export async function unloadOllama(models: string[]): Promise<void> {
  try {
    const r = await fetch(`${OLLAMA}/api/ps`, { signal: AbortSignal.timeout(2000) });
    const loaded = ((await r.json()) as { models?: { name: string }[] }).models?.map(m => m.name) ?? [];
    await Promise.all(loaded.filter(n => models.includes(n)).map(model =>
      fetch(`${OLLAMA}/api/generate`, { method: "POST", body: JSON.stringify({ model, keep_alive: 0 }), signal: AbortSignal.timeout(5000) }).then(x => x.text())));
  } catch { /* Ollama not running: nothing to free */ }
}

// ---------------- Ollama (local, free) ----------------

/** The model that reads screenshots: the chosen model if it can see images, else the chosen vision model, else any. */
const pickVision = (models: { name: string; vision: boolean }[], model: string, s: AiSettings) =>
  models.find(m => m.name === model && m.vision)?.name
  ?? models.find(m => m.name === s.ollamaVisionModel && m.vision)?.name
  ?? models.find(m => m.vision)?.name;

/** Starts loading the vision model as soon as a screenshot is taken: loading it takes ~10 s, answering after ~0.4 s. */
export async function warmVision(s: AiSettings): Promise<void> {
  try { const v = pickVision(await ollamaModels(), s.ollamaModel, s); if (v) await warmOllama(v); } catch { /* answer will report it */ }
}

export async function ollamaModels(): Promise<{ name: string; vision: boolean; size: number }[]> {
  const r = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(2000) });
  const { models } = (await r.json()) as { models: { name: string; size: number; capabilities?: string[] }[] };
  return models.map(m => ({ name: m.name, size: m.size, vision: !!m.capabilities?.includes("vision") }));
}

async function streamOllama(req: AskRequest, s: AiSettings, onText: (t: string) => void, signal: AbortSignal): Promise<string> {
  let models: { name: string; vision: boolean }[];
  try { models = await ollamaModels(); }
  catch { throw new Error("Ollama isn't running. Open the Ollama app (or run `ollama serve`) and try again."); }
  if (!models.length) throw new Error("No Ollama models installed. Run: ollama pull qwen2.5-coder:7b");

  let model = models.some(m => m.name === s.ollamaModel) ? s.ollamaModel : models[0].name;
  let images: string[] | undefined;
  if (req.screenshot) {
    // Text-only models can't read images: hand screenshot questions to the vision model instead.
    const visionModel = pickVision(models, model, s);
    if (visionModel) { model = visionModel; images = [req.screenshot]; }
    else onText("_(No vision model installed, so the screenshot was skipped. Run `ollama pull gemma3:4b`.)_\n\n");
  }

  const r = await fetch(`${OLLAMA}/api/chat`, {
    method: "POST", signal,
    body: JSON.stringify({
      model, stream: true, keep_alive: "30m", // keep the model loaded so the next answer starts fast
      options: OLLAMA_OPTIONS, ...(req.json ? { format: "json" } : {}),
      messages: [{ role: "system", content: sysOf(req, s) }, { role: "user", content: userOf(req), images }],
    }),
  });
  if (!r.ok || !r.body) throw new Error(`Ollama error ${r.status}: ${await r.text()}`);
  await readLines(r.body, line => {
    const m = JSON.parse(line) as { message?: { content?: string }; error?: string };
    if (m.error) throw new Error(m.error);
    if (m.message?.content) onText(m.message.content);
  });
  return `Ollama · ${model}`;
}

// ---------------- Claude ----------------

async function streamClaude(req: AskRequest, cfg: AiConfig, onText: (t: string) => void, signal: AbortSignal): Promise<string> {
  const apiKey = cfg.key("anthropic");
  if (!apiKey) throw new Error("Add your Anthropic API key in Settings.");
  const model = cfg.settings.claudeModel;
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (req.screenshot) content.push({ type: "image", source: { type: "base64", media_type: "image/png", data: req.screenshot } });
  content.push({ type: "text", text: userOf(req) });

  const stream = new Anthropic({ apiKey }).beta.messages.stream({
    model,
    max_tokens: 8000,
    output_config: { effort: "low" }, // fast first token; spoken answers don't need deep thinking
    // Server-side fallback re-runs a declined request on a fallback model. Haiku has no fallback option.
    ...(model.includes("haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
    system: sysOf(req, cfg.settings),
    messages: [{ role: "user", content }],
  }, { signal });
  stream.on("text", onText);
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal") onText("\n\n_(The model declined this request.)_");
  return `Claude · ${msg.model}`;
}

// ---------------- Free cloud APIs (OpenAI-compatible: Gemini, Groq, OpenRouter) ----------------

export async function cloudModels(preset: CloudPreset, key: string): Promise<string[]> {
  if (!key) return [];
  const r = await fetch(`${CLOUD[preset].baseURL}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`${CLOUD[preset].name}: ${r.status} ${await r.text()}`);
  const { data } = (await r.json()) as { data: { id: string }[] };
  return chatModels(preset, data.map(m => m.id.replace(/^models\//, "")).sort());
}

async function streamCloud(req: AskRequest, cfg: AiConfig, onText: (t: string) => void, signal: AbortSignal): Promise<string> {
  const { cloudPreset: preset } = cfg.settings;
  const model = cfg.settings.cloudModel || (preset === "overlay" ? "overlay" : ""); // Overlay cloud picks the model itself
  const key = cfg.key(cloudKeyName(preset));
  if (!key && preset === "overlay") throw new Error("Sign in with Google (bottom of the main window's sidebar) to use Overlay cloud.");
  if (!key) throw new Error(`Add your ${preset === "openai" ? "" : "free "}${CLOUD[preset].name} key in Settings. Get one at ${CLOUD[preset].keyUrl}`);
  if (!model) throw new Error(`Pick a ${CLOUD[preset].name} model in Settings.`);

  const user = req.screenshot
    ? [{ type: "image_url", image_url: { url: `data:image/png;base64,${req.screenshot}` } }, { type: "text", text: userOf(req) }]
    : userOf(req);
  const r = await fetch(`${CLOUD[preset].baseURL}/chat/completions`, {
    method: "POST", signal,
    headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model, stream: true, messages: [{ role: "system", content: sysOf(req, cfg.settings) }, { role: "user", content: user }] }),
  });
  if (!r.ok || !r.body) {
    const body = await r.text();
    // Overlay cloud explains itself ("All free AI providers are busy…", "Too many requests…"): show that.
    const msg = (() => { try { const j = JSON.parse(body); return j.error?.message ?? j.error; } catch { return ""; } })();
    if (preset === "overlay" && r.status === 401) throw new Error("Your Overlay sign-in has expired. Sign in with Google again (bottom of the sidebar).");
    throw new Error(preset === "overlay" && typeof msg === "string" && msg ? msg : `${CLOUD[preset].name} error ${r.status}: ${body}`);
  }
  let servedBy = ""; // Overlay cloud says which free provider answered
  await readLines(r.body, line => {
    if (!line.startsWith("data: ") || line === "data: [DONE]") return;
    const m = JSON.parse(line.slice(6)) as { model?: string; choices?: { delta?: { content?: string } }[] };
    if (preset === "overlay" && m.model) servedBy = m.model;
    const t = m.choices?.[0]?.delta?.content;
    if (t) onText(t);
  });
  return `${CLOUD[preset].name} · ${servedBy || model}`;
}

/** Reads a streamed body line by line (NDJSON or SSE). */
async function readLines(body: ReadableStream<Uint8Array>, onLine: (line: string) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    rest += decoder.decode(value, { stream: true });
    const lines = rest.split("\n");
    rest = lines.pop()!;
    for (const l of lines) if (l.trim()) onLine(l.trim());
  }
  if (rest.trim()) onLine(rest.trim());
}
