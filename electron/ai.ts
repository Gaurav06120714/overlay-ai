import Anthropic from "@anthropic-ai/sdk";
import { getKey, getSettings, type CloudPreset, type Mode } from "./settings";

export type Line = { who: "me" | "them"; text: string };
export interface AskRequest { transcript: Line[]; screenshot?: string | null }

const OLLAMA = "http://127.0.0.1:11434";

export const CLOUD: Record<CloudPreset, { name: string; baseURL: string; keyUrl: string }> = {
  gemini: { name: "Google Gemini", baseURL: "https://generativelanguage.googleapis.com/v1beta/openai", keyUrl: "https://aistudio.google.com/apikey" },
  groq: { name: "Groq", baseURL: "https://api.groq.com/openai/v1", keyUrl: "https://console.groq.com/keys" },
  openrouter: { name: "OpenRouter", baseURL: "https://openrouter.ai/api/v1", keyUrl: "https://openrouter.ai/keys" },
};

const MODES: Record<Mode, string> = {
  general: "Answer the latest thing \"Them\" said or asked. Start with 2-4 short bullet points the user can say out loud, then add detail only if it helps.",
  coding: "This is a coding conversation. If there is a problem (in the transcript or on the screenshot), give: the approach in 1-2 lines, clean working code in the language shown (default Python), and time/space complexity. Keep prose short.",
  behavioral: "This is a behavioral interview. Answer the latest question as a short STAR story (Situation, Task, Action, Result) the user can say in about a minute, using the resume for real details. Never invent employers, numbers or projects that aren't in the resume.",
};

function systemPrompt(): string {
  const s = getSettings();
  const ctx = [s.resume && `User's resume:\n${s.resume}`, s.jobDescription && `Job description:\n${s.jobDescription}`].filter(Boolean).join("\n\n");
  return `You help the user during a live conversation. The transcript labels the user "Me" and the other person "Them".\n${MODES[s.mode]}\nUse Markdown. Put code in fenced code blocks.${ctx ? `\n\n${ctx}` : ""}`;
}

function userText(req: AskRequest): string {
  const convo = req.transcript.slice(-40).map(t => `${t.who === "me" ? "Me" : "Them"}: ${String(t.text)}`).join("\n");
  return convo ? `Conversation so far:\n${convo}` : "No conversation yet. Help with what's on the screenshot.";
}

/** Streams an answer from the selected provider. Calls onText for each piece; resolves with a short label of who answered. */
export async function streamAnswer(req: AskRequest, onText: (t: string) => void, signal: AbortSignal): Promise<string> {
  const s = getSettings();
  if (s.provider === "claude") return streamClaude(req, onText, signal);
  if (s.provider === "cloud") return streamCloud(req, onText, signal);
  return streamOllama(req, onText, signal);
}

// ---------------- Ollama (local, free) ----------------

export async function ollamaModels(): Promise<{ name: string; vision: boolean }[]> {
  const r = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(2000) });
  const { models } = (await r.json()) as { models: { name: string; capabilities?: string[] }[] };
  return models.map(m => ({ name: m.name, vision: !!m.capabilities?.includes("vision") }));
}

async function streamOllama(req: AskRequest, onText: (t: string) => void, signal: AbortSignal): Promise<string> {
  const s = getSettings();
  let models: { name: string; vision: boolean }[];
  try { models = await ollamaModels(); }
  catch { throw new Error("Ollama isn't running. Open the Ollama app (or run `ollama serve`) and try again."); }
  if (!models.length) throw new Error("No Ollama models installed. Run: ollama pull qwen2.5-coder:7b");

  let model = models.some(m => m.name === s.ollamaModel) ? s.ollamaModel : models[0].name;
  let images: string[] | undefined;
  if (req.screenshot) {
    // Text-only models can't read images: hand screenshot questions to the vision model instead.
    const visionModel = models.find(m => m.name === model && m.vision)?.name
      ?? models.find(m => m.name === s.ollamaVisionModel && m.vision)?.name
      ?? models.find(m => m.vision)?.name;
    if (visionModel) { model = visionModel; images = [req.screenshot]; }
    else onText("_(No vision model installed, so the screenshot was skipped. Run `ollama pull gemma3:4b`.)_\n\n");
  }

  const r = await fetch(`${OLLAMA}/api/chat`, {
    method: "POST", signal,
    body: JSON.stringify({
      model, stream: true, keep_alive: "30m", // keep the model loaded so the next answer starts fast
      options: { num_ctx: 8192 },
      messages: [{ role: "system", content: systemPrompt() }, { role: "user", content: userText(req), images }],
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

async function streamClaude(req: AskRequest, onText: (t: string) => void, signal: AbortSignal): Promise<string> {
  const apiKey = getKey("anthropic");
  if (!apiKey) throw new Error("Add your Anthropic API key in Settings (⌘⇧,).");
  const model = getSettings().claudeModel;
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (req.screenshot) content.push({ type: "image", source: { type: "base64", media_type: "image/png", data: req.screenshot } });
  content.push({ type: "text", text: userText(req) });

  const stream = new Anthropic({ apiKey }).beta.messages.stream({
    model,
    max_tokens: 8000,
    output_config: { effort: "low" }, // fast first token; spoken answers don't need deep thinking
    // Server-side fallback re-runs a declined request on a fallback model. Haiku has no fallback option.
    ...(model.includes("haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
    system: systemPrompt(),
    messages: [{ role: "user", content }],
  }, { signal });
  stream.on("text", onText);
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal") onText("\n\n_(The model declined this request.)_");
  return `Claude · ${msg.model}`;
}

// ---------------- Free cloud APIs (OpenAI-compatible: Gemini, Groq, OpenRouter) ----------------

export async function cloudModels(preset: CloudPreset): Promise<string[]> {
  const key = getKey(preset);
  if (!key) return [];
  const r = await fetch(`${CLOUD[preset].baseURL}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`${CLOUD[preset].name}: ${r.status} ${await r.text()}`);
  const { data } = (await r.json()) as { data: { id: string }[] };
  return data.map(m => m.id.replace(/^models\//, "")).sort();
}

async function streamCloud(req: AskRequest, onText: (t: string) => void, signal: AbortSignal): Promise<string> {
  const { cloudPreset: preset, cloudModel: model } = getSettings();
  const key = getKey(preset);
  if (!key) throw new Error(`Add your free ${CLOUD[preset].name} key in Settings (⌘⇧,). Get one at ${CLOUD[preset].keyUrl}`);
  if (!model) throw new Error(`Pick a ${CLOUD[preset].name} model in Settings (⌘⇧,).`);

  const user = req.screenshot
    ? [{ type: "image_url", image_url: { url: `data:image/png;base64,${req.screenshot}` } }, { type: "text", text: userText(req) }]
    : userText(req);
  const r = await fetch(`${CLOUD[preset].baseURL}/chat/completions`, {
    method: "POST", signal,
    headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model, stream: true, messages: [{ role: "system", content: systemPrompt() }, { role: "user", content: user }] }),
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
