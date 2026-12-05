import { test } from "node:test";
import assert from "node:assert/strict";
import { streamAnswer, warmOllama, ollamaModels, systemPrompt, userText, taskPrompt, chatModels, CLOUD, REWRITES, LANGUAGES, languageLine, PREP_SYSTEM, HINT_SYSTEM, MAX_RESUME, MAX_JOB, type AiSettings } from "../electron/ai";

const base: AiSettings = {
  provider: "ollama", ollamaModel: "qwen2.5-coder:7b", ollamaVisionModel: "gemma3:4b",
  claudeModel: "claude-opus-5-5", cloudPreset: "gemini", cloudModel: "", mode: "general", resume: "", jobDescription: "",
  name: "", role: "", company: "",
};
const noKeys = () => "";

test("prompt includes answer style, name, role, company, resume and job description", () => {
  const p = systemPrompt({ ...base, mode: "behavioral", resume: "Built a BLE messenger in Rust", jobDescription: "Backend intern", name: "Gaurav", role: "SDE intern", company: "Acme" });
  assert.match(p, /STAR/);
  assert.match(p, /The user is Gaurav\./);
  assert.match(p, /interviewing for SDE intern at Acme/);
  assert.match(p, /Built a BLE messenger in Rust/);
  assert.match(p, /Backend intern/);
});

test("a custom prompt (the recap) replaces the interview prompt", async () => {
  const calls: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    calls.push(String(init.body));
    throw new Error("stop here");
  }) as typeof fetch;
  try {
    await streamAnswer({ transcript: [], prompt: { system: "RECAP-SYS", user: "RECAP-USER" } },
      { settings: { ...base, provider: "cloud", cloudModel: "m" }, key: () => "k" }, () => {}, new AbortController().signal).catch(() => {});
  } finally { globalThis.fetch = realFetch; }
  assert.ok(calls[0].includes("RECAP-SYS") && calls[0].includes("RECAP-USER"));
  assert.ok(!calls[0].includes("live conversation"));
});

test("very long resumes and job posts are trimmed so they can't overflow a local model", () => {
  const p = systemPrompt({ ...base, resume: "R".repeat(MAX_RESUME * 3), jobDescription: "J".repeat(MAX_JOB * 3) });
  assert.equal(p.match(/R{100,}/)?.[0].length, MAX_RESUME);
  assert.equal(p.match(/J{100,}/)?.[0].length, MAX_JOB);
  assert.equal((p.match(/\[…trimmed\]/g) || []).length, 2);
  assert.ok(p.endsWith("Put code in fenced code blocks."), "the instructions at the end survive");
  assert.ok(!systemPrompt({ ...base, resume: "short" }).includes("trimmed"));
});

test("the latest question from Them is named explicitly", () => {
  const t = userText({ transcript: [
    { who: "them", text: "Tell me about a project." }, { who: "me", text: "Sure." },
    { who: "them", text: "What is the time complexity of binary search?" }, { who: "me", text: "Hmm." },
  ] });
  assert.match(t, /The interviewer just asked: "What is the time complexity of binary search\?"\nWrite what the candidate should say now\.$/);
});

test("only the last 12 transcript lines are sent", () => {
  const transcript = Array.from({ length: 30 }, (_, i) => ({ who: "them" as const, text: `question number ${i}` }));
  const t = userText({ transcript });
  assert.ok(!t.includes("question number 17\n") && t.includes("question number 18") && t.includes("question number 29"));
});

test("a typed question is the candidate's own request, not the interviewer's", () => {
  const t = userText({ transcript: [{ who: "them", text: "Tell me about yourself." }], typed: "what should I reply to the interviewer" });
  assert.match(t, /The candidate typed this to you \(not said out loud\): "what should I reply to the interviewer"/);
  assert.doesNotMatch(t, /The interviewer just asked/);
  assert.match(t, /Them: Tell me about yourself\./, "the conversation is still there for context");
});

test("microphone noise lines never reach the model; the interviewer's lines always do", () => {
  const t = userText({ transcript: [
    { who: "me", text: "I love you." }, { who: "me", text: "Bye!" }, { who: "me", text: "- Thank you." }, { who: "me", text: "Three." },
    { who: "me", text: "I worked on an OCR project last summer." }, { who: "them", text: "Okay." }, { who: "them", text: "What did you build?" },
  ] });
  for (const n of ["I love you", "Bye!", "Thank you", "Three"]) assert.ok(!t.includes(n), n);
  assert.match(t, /Me: I worked on an OCR project/);
  assert.match(t, /Them: Okay\./);
});

test("the instructions: answer as the candidate, never invent without a resume", () => {
  const without = systemPrompt({ ...base, resume: "" }), withCv = systemPrompt({ ...base, resume: "Built ExamShield" });
  assert.match(without, /never make them up/);
  assert.match(without, /Add your resume in Overlay/);
  assert.match(withCv, /Use only real facts from the resume/);
  assert.match(withCv, /never ask the interviewer anything/);
});

test("prep and practice prompts carry the resume, the job, the question and the answer", () => {
  const s = { ...base, mode: "coding" as const, resume: "Built a BLE messenger in Rust", jobDescription: "Backend intern", role: "SDE intern", company: "Acme" };
  const prep = taskPrompt({ kind: "prep" }, s);
  assert.equal(prep.system, PREP_SYSTEM);
  assert.match(prep.user, /BLE messenger/); assert.match(prep.user, /Backend intern/);
  const q = taskPrompt({ kind: "question", asked: ["Why Acme?"] }, s);
  assert.match(q.system, /hiring for SDE intern at Acme/); assert.match(q.system, /technical and coding/);
  assert.match(q.user, /- Why Acme\?/); assert.match(q.user, /BLE messenger/);
  assert.match(taskPrompt({ kind: "question", asked: [] }, base).user, /\(none yet\)/);
  const f = taskPrompt({ kind: "feedback", question: "Explain a hash map.", answer: "  It maps keys to values.  " }, s);
  assert.match(f.system, /grading one coding interview answer/, "the coding rubric, from the practice mode");
  assert.match(f.system, /"complexity"/);
  assert.match(f.user, /Question: Explain a hash map\.\n\nCandidate's answer: It maps keys to values\.$/);
  assert.match(taskPrompt({ kind: "feedback", question: "Q", answer: "A", delivery: "120 words a minute" }, s).user, /Measured while they spoke.*120 words a minute/);
  assert.match(taskPrompt({ kind: "feedback", question: "Q", answer: " " }, s).user, /\(no answer\)/);
});

test("a hint names the question and the resume but asks for talking points, not the answer", () => {
  const s = { ...base, resume: "Built a BLE messenger in Rust" };
  const h = taskPrompt({ kind: "hint", question: "Tell me about a hard bug." }, s);
  assert.equal(h.system, HINT_SYSTEM);
  assert.match(h.system, /not the answer/);
  assert.match(h.user, /Question: Tell me about a hard bug\./); assert.match(h.user, /BLE messenger/);
});

test("system design and HR practice ask their own kind of question", () => {
  assert.match(taskPrompt({ kind: "question", asked: [] }, { ...base, mode: "system_design" as const }).system, /system design/);
  assert.match(taskPrompt({ kind: "question", asked: [] }, { ...base, mode: "hr" as const }).system, /salary expectations/);
  assert.match(systemPrompt({ ...base, mode: "system_design" as const }), /requirements and scale/);
});

test("rewrite keeps the live-answer system prompt (cached by Ollama) and asks for the chosen style", () => {
  const s = { ...base, resume: "Built a BLE messenger in Rust" };
  const p = taskPrompt({ kind: "rewrite", style: "shorter", question: "What is a hash map?", answer: "- stores key/value pairs\n- O(1) lookups" }, s);
  assert.equal(p.system, systemPrompt(s));
  assert.match(p.user, /Them asked: "What is a hash map\?"/);
  assert.match(p.user, /O\(1\) lookups/);
  assert.ok(p.user.includes(REWRITES.shorter));
  const long = Array.from({ length: 80 }, (_, i) => `w${i}`).join(" ");
  assert.match(taskPrompt({ kind: "rewrite", style: "shorter", question: "q", answer: long }, s).user, /at most 40 words/, "shorter = at most half the words");
  assert.match(p.user, /at most 12 words/, "never asks for fewer than 12 words");
  for (const style of ["detail", "simpler", "example"] as const) assert.ok(taskPrompt({ kind: "rewrite", style, question: "q", answer: "a" }, s).user.includes(REWRITES[style]));
});

test("other languages: the prompt says what to expect and which language to answer in", () => {
  assert.equal(languageLine(base), "", "English adds nothing (and keeps Ollama's cache)");
  assert.match(systemPrompt({ ...base, language: "hi" }), /may be in Hindi, or mix Hindi and English\. Always answer in English\./);
  assert.match(systemPrompt({ ...base, language: "te", answerInTheirLanguage: true }), /Telugu.*Answer in the language Them used\./s);
  assert.match(languageLine({ ...base, language: "auto" }), /may not be in English/);
  assert.equal(LANGUAGES.hi, "Hindi"); assert.equal(LANGUAGES.te, "Telugu");
});

test("ChatGPT (OpenAI) is a cloud option, and model lists keep only chat models", async () => {
  assert.equal(CLOUD.openai.baseURL, "https://api.openai.com/v1");
  assert.deepEqual(chatModels("openai", ["gpt-5.2", "o4-mini", "text-embedding-3-small", "gpt-4o-audio-preview", "whisper-1", "dall-e-3", "chatgpt-4o-latest", "gpt-image-1"]),
    ["gpt-5.2", "o4-mini", "chatgpt-4o-latest"]);
  assert.deepEqual(chatModels("openrouter", ["a/b:free", "a/c"]), ["a/b:free"]);
  assert.deepEqual(chatModels("gemini", ["gemini-2.5-flash"]), ["gemini-2.5-flash"]);
  await assert.rejects(streamAnswer({ transcript: [] }, { settings: { ...base, provider: "cloud", cloudPreset: "openai" }, key: noKeys }, () => {}, new AbortController().signal),
    /Add your ChatGPT \(OpenAI API\) key/);
});

test("missing keys give a clear message instead of a crash", async () => {
  const ac = new AbortController();
  await assert.rejects(streamAnswer({ transcript: [] }, { settings: { ...base, provider: "claude" }, key: noKeys }, () => {}, ac.signal), /Anthropic API key/);
  await assert.rejects(streamAnswer({ transcript: [] }, { settings: { ...base, provider: "cloud" }, key: noKeys }, () => {}, ac.signal), /free Google Gemini key/);
});

// ---------------- live: needs Ollama running with an installed model ----------------

async function installed() { try { return await ollamaModels(); } catch { return null; } }

async function timedAnswer(settings: AiSettings, question: string, screenshot?: string) {
  const start = performance.now();
  let first = 0, text = "";
  const by = await streamAnswer({ transcript: [{ who: "them", text: question }], screenshot }, { settings, key: noKeys },
    t => { if (!first) first = performance.now(); text += t; }, new AbortController().signal);
  return { by, text, firstMs: first - start, totalMs: performance.now() - start };
}

test("Ollama: streams a real answer, and warming up makes the first word come faster", async t => {
  const models = await installed();
  if (!models?.length) return t.skip("Ollama not running or no models installed");
  const model = models.some(m => m.name === base.ollamaModel) ? base.ollamaModel : models[0].name;
  const settings = { ...base, ollamaModel: model };

  // Cold: unload the model first.
  await fetch("http://127.0.0.1:11434/api/generate", { method: "POST", body: JSON.stringify({ model, keep_alive: 0 }) }).then(r => r.text());
  const cold = await timedAnswer(settings, "What is 2 + 2? Reply with just the number.");
  assert.match(cold.text, /4/);
  assert.match(cold.by, new RegExp(model.replace(/[.:]/g, "\\$&")));

  // Warm: what Overlay does at startup / model change.
  assert.equal(await warmOllama(model), true);
  const warm = await timedAnswer(settings, "What is the capital of France? One word.");
  assert.match(warm.text, /Paris/i);
  t.diagnostic(`${model}: first word cold ${(cold.firstMs / 1000).toFixed(2)} s, warm ${(warm.firstMs / 1000).toFixed(2)} s; full warm answer ${(warm.totalMs / 1000).toFixed(2)} s`);
  assert.ok(warm.firstMs < cold.firstMs, "warm should start faster than cold");
  assert.ok(warm.firstMs < 3000, `warm first word took ${warm.firstMs} ms`);
});

test("Ollama: screenshots go to a vision model, or the answer says why they were skipped", async t => {
  const models = await installed();
  if (!models?.length) return t.skip("Ollama not running or no models installed");
  // 32×32 white PNG
  const png = "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAN0lEQVR4nO3RwQ0AMAjDwJT9d05HMB9+vgGCZF7bXJrT9XhgwR8gEyETIRMhEyETIRMhEyEThXzH8QM9OMM6fAAAAABJRU5ErkJggg==";
  const textModel = models.find(m => !m.vision)?.name ?? models[0].name;
  const r = await timedAnswer({ ...base, ollamaModel: textModel }, "What color is this image? One word.", png);
  const vision = models.find(m => m.vision);
  if (vision) { assert.match(r.by, new RegExp(vision.name.replace(/[.:]/g, "\\$&"))); assert.match(r.text, /white/i); }
  else assert.match(r.text, /No vision model installed/);
});
