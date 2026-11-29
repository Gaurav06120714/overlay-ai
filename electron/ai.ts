import Anthropic from "@anthropic-ai/sdk";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import type { CloudPreset, KeyName, Mode, Settings } from "./settings";

export type Line = { who: "me" | "them"; text: string };
export interface AskRequest {
  transcript: Line[];
  screenshot?: string | null;
  /** Replaces the interview prompt (used for the after-interview recap). */
  prompt?: { system: string; user: string };
}

/** What the providers need. Passed in (instead of read from Electron) so tests can run this file in plain Node. */
export type AiSettings = Pick<Settings, "provider" | "ollamaModel" | "ollamaVisionModel" | "claudeModel" | "cloudPreset" | "cloudModel" | "mode" | "resume" | "jobDescription" | "name" | "role" | "company">;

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
const HISTORY_LINES = 24; // enough context for the latest question; fewer tokens = faster first word

export const CLOUD: Record<CloudPreset, { name: string; baseURL: string; keyUrl: string }> = {
  gemini: { name: "Google Gemini", baseURL: "https://generativelanguage.googleapis.com/v1beta/openai", keyUrl: "https://aistudio.google.com/apikey" },
  groq: { name: "Groq", baseURL: "https://api.groq.com/openai/v1", keyUrl: "https://console.groq.com/keys" },
  openrouter: { name: "OpenRouter", baseURL: "https://openrouter.ai/api/v1", keyUrl: "https://openrouter.ai/keys" },
};

const MODES: Record<Mode, string> = {
  general: "Answer the latest thing \"Them\" said or asked. Start with 2-4 short bullet points the user can say out loud, then add detail only if it helps.",
  coding: "This is a coding conversation. If there is a problem (in the transcript or on the screenshot), give: the approach in 1-2 lines, clean working code in the language shown (default Python), and time/space complexity. Keep prose short.",
  behavioral: "This is a behavioral interview. Answer the latest question as a short STAR story (Situation, Task, Action, Result) the user can say in about a minute, using the resume for real details. Never invent employers, numbers or projects that aren't in the resume. If the latest question is technical rather than about experience, just answer it directly.",
};

/** Keeps very long resumes / job posts from overflowing a local model's memory (which silently drops the prompt's start). */
export const MAX_RESUME = 12000, MAX_JOB = 6000;
const cap = (t: string, n: number) => (t.length > n ? `${t.slice(0, n)}\n[…trimmed]` : t);

export function systemPrompt(s: AiSettings): string {
  const who = [s.name && `The user is ${s.name}.`, (s.role || s.company) && `They are interviewing for ${[s.role, s.company && `at ${s.company}`].filter(Boolean).join(" ")}.`].filter(Boolean).join(" ");
  const ctx = [who, s.resume && `User's resume:\n${cap(s.resume, MAX_RESUME)}`, s.jobDescription && `Job description:\n${cap(s.jobDescription, MAX_JOB)}`].filter(Boolean).join("\n\n");
  // Long, stable context (resume, job) first and the short per-mode instructions last: Ollama reuses work on an
  // unchanged prefix, so switching the interview type doesn't make it re-read the whole resume.
  return `You help the user during a live conversation. The transcript labels the user "Me" and the other person "Them".${ctx ? `\n\n${ctx}` : ""}\n\n${MODES[s.mode]}\nWrite only what the user should say or know; don't start with "Me:" or repeat the transcript. Use Markdown. Put code in fenced code blocks.`;
}

export function userText(req: AskRequest): string {
  const lines = req.transcript.slice(-HISTORY_LINES);
  const convo = lines.map(t => `${t.who === "me" ? "Me" : "Them"}: ${String(t.text)}`).join("\n");
  if (!convo) return "No conversation yet. Help with what's on the screenshot.";
  // Small local models drift back to earlier questions; name the one to answer explicitly.
  const latest = [...lines].reverse().find(t => t.who === "them");
  return `Conversation so far:\n${convo}${latest ? `\n\nAnswer this latest question from Them: "${latest.text}"` : ""}`;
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
      options: OLLAMA_OPTIONS,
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
  return data.map(m => m.id.replace(/^models\//, "")).sort();
}

async function streamCloud(req: AskRequest, cfg: AiConfig, onText: (t: string) => void, signal: AbortSignal): Promise<string> {
  const { cloudPreset: preset, cloudModel: model } = cfg.settings;
  const key = cfg.key(preset);
  if (!key) throw new Error(`Add your free ${CLOUD[preset].name} key in Settings. Get one at ${CLOUD[preset].keyUrl}`);
  if (!model) throw new Error(`Pick a ${CLOUD[preset].name} model in Settings.`);

  const user = req.screenshot
    ? [{ type: "image_url", image_url: { url: `data:image/png;base64,${req.screenshot}` } }, { type: "text", text: userOf(req) }]
    : userOf(req);
  const r = await fetch(`${CLOUD[preset].baseURL}/chat/completions`, {
    method: "POST", signal,
    headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model, stream: true, messages: [{ role: "system", content: sysOf(req, cfg.settings) }, { role: "user", content: user }] }),
  });
  if (!r.ok || !r.body) throw new Error(`${CLOUD[preset].name} error ${r.status}: ${await r.text()}`);
  await readLines(r.body, line => {
    if (!line.startsWith("data: ") || line === "data: [DONE]") return;
    const m = JSON.parse(line.slice(6)) as { choices?: { delta?: { content?: string } }[] };
    const t = m.choices?.[0]?.delta?.content;
    if (t) onText(t);
  });
  return `${CLOUD[preset].name} · ${model}`;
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
