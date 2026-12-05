// Local transcription with whisper.cpp. Plain Node (no Electron imports) so tests can run it directly.
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { PhraseChunker, toWav, cleanTranscript } from "./chunker";

type Who = "me" | "them";
let port = 0; // picked fresh for each server, so two copies of Overlay (or the tests) never share one
const BINARIES = ["/opt/homebrew/bin/whisper-server", "/usr/local/bin/whisper-server"];
const BREW = ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"];
// English-only models are a little better at English; any other language (or "auto") needs a multilingual one.
const ENGLISH_MODELS = ["ggml-base.en.bin", "ggml-small.en.bin", "ggml-tiny.en.bin"];
const MULTI_MODELS = ["ggml-medium.bin", "ggml-small.bin", "ggml-base.bin"];
const MODEL_BASE_URL = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/";
export const MODEL_URL = `${MODEL_BASE_URL}ggml-base.en.bin`;
export type SpeechQuality = "standard" | "better" | "best";
/** Download sizes, for the Listening page. */
export const MODEL_SIZE_MB: Record<string, number> = { "ggml-base.en.bin": 148, "ggml-base.bin": 148, "ggml-small.bin": 488, "ggml-medium.bin": 1534 };
const BY_QUALITY: Record<SpeechQuality, string> = { standard: "ggml-base.bin", better: "ggml-small.bin", best: "ggml-medium.bin" };
/** The model file to download for a language: English-only for "en"; multilingual otherwise. Measured with macOS
 *  voices: "better" (small) gets Hindi nearly word-perfect where "standard" (base) is rough; Tamil needs "best"
 *  (medium); Telugu stays unreliable even with medium. */
export const modelToDownload = (lang: string, quality: SpeechQuality = "better") =>
  lang === "en" ? "ggml-base.en.bin" : BY_QUALITY[quality] ?? BY_QUALITY.better;

let server: ChildProcess | undefined;
let ready: Promise<void> | undefined;
let serverLang = "";
const chunkers = new Map<Who, PhraseChunker>();
const queues = new Map<Who, Promise<void>>();

export const modelDir = () => path.join(os.homedir(), "Library", "Application Support", "Overlay", "models");

/** What local transcription needs for a language, so the UI can say what's missing. */
export function localSttStatus(lang = "en", quality: SpeechQuality = "better") {
  const binary = BINARIES.find(b => fs.existsSync(b));
  const needs = modelToDownload(lang, quality);
  // English: any English model, else a multilingual one. Others: the chosen size first, then whichever is present.
  const names = lang === "en" ? [...ENGLISH_MODELS, ...MULTI_MODELS] : [needs, ...MULTI_MODELS.filter(m => m !== needs)];
  const model = names.map(m => path.join(modelDir(), m)).find(m => fs.existsSync(m));
  const brew = BREW.find(b => fs.existsSync(b));
  const hasChosen = fs.existsSync(path.join(modelDir(), needs));
  return { binary, model, brew, ok: !!binary && !!model, multilingual: lang !== "en", needs, needsMB: MODEL_SIZE_MB[needs], hasChosen };
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer().once("error", reject).listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
}

/** PIDs of whisper-servers running Overlay's models whose Overlay is gone (crashed or force-quit: they were
 *  handed to launchd, parent 1). A live copy of Overlay's server keeps its parent, so it's never in the list. */
export function orphanedServers(ps: string): number[] {
  return ps.split("\n").map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter((m): m is RegExpMatchArray => !!m)
    .filter(([, , ppid, cmd]) => ppid === "1" && /whisper-server\b/.test(cmd) && cmd.includes("/Overlay/models/"))
    .map(([, pid]) => Number(pid));
}
let swept = false;
/** Once per run: stop servers left behind by an Overlay that didn't quit cleanly (each holds a model in memory). */
function sweepOrphans() {
  if (swept) return;
  swept = true;
  try {
    for (const pid of orphanedServers(execFileSync("ps", ["-A", "-o", "pid=,ppid=,command="], { encoding: "utf8" }))) process.kill(pid);
  } catch { /* ps unavailable, or the process is already gone */ }
}

let serverQuality: SpeechQuality = "better";
function startServer(lang = serverLang || "en", quality: SpeechQuality = serverQuality): Promise<void> {
  if (ready && serverLang === lang && serverQuality === quality) return ready;
  sweepOrphans();
  if (ready) stopServer(); // the language or model changed: restart with the right model and language
  serverQuality = quality;
  const { binary, model } = localSttStatus(lang, quality);
  if (!binary) return Promise.reject(new Error("whisper-cpp isn't installed. Install it in Settings → Listening, or run: brew install whisper-cpp"));
  if (!model) return Promise.reject(new Error(lang === "en"
    ? "The speech model isn't downloaded yet. Download it in Settings → Listening."
    : "Other languages need the multilingual speech model. Download it in Settings → Listening."));

  serverLang = lang;
  const p = (ready = (async () => {
    port = await freePort();
    const proc = (server = spawn(binary, ["-m", model, "--host", "127.0.0.1", "--port", String(port), "-t", "4", "-l", lang], { stdio: "ignore" }));
    proc.on("exit", () => { if (server === proc) { server = undefined; ready = undefined; } });
    for (let i = 0; i < 80; i++) { // loading the model takes a second or two
      try {
        await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(500) });
        await transcribeOnce(new Int16Array(8000)).catch(() => ""); // warm-up: the first inference is the slow one
        return;
      } catch { await new Promise(r => setTimeout(r, 250)); }
    }
    throw new Error("whisper-server did not start");
  })());
  p.catch(() => { if (ready === p) ready = undefined; });
  return p;
}

function stopServer() {
  server?.kill();
  server = undefined;
  ready = undefined;
}

export function stopLocalStt() {
  chunkers.clear();
  queues.clear();
  stopServer();
}

/** Starts local transcription in a language ("en", "auto", "hi", …). onText gets each finished phrase, labelled by speaker. */
export async function startLocalStt(onText: (who: Who, text: string) => void, lang = "en", quality: SpeechQuality = "better") {
  await startServer(lang, quality);
  for (const who of ["me", "them"] as Who[]) {
    queues.set(who, Promise.resolve());
    // ponytail: one phrase at a time per speaker keeps lines in order; a slow Mac can lag on long monologues.
    chunkers.set(who, new PhraseChunker(pcm => {
      queues.set(who, queues.get(who)!.then(async () => {
        const text = await transcribe(pcm);
        if (text) onText(who, text);
      }));
    }));
  }
}

export function pushFrame(who: Who, buf: ArrayBuffer | Int16Array) {
  chunkers.get(who)?.push(buf instanceof Int16Array ? buf : new Int16Array(buf));
}

/** Transcribes whatever was said since the last pause, and waits until every pending line has arrived.
 *  Called right before answering, so the question just asked isn't missed. */
export async function flushLocalStt() {
  chunkers.forEach(c => c.flush());
  // Never let a stuck transcription block the answer: wait at most 6 s.
  await Promise.race([Promise.all(queues.values()), new Promise(r => setTimeout(r, 6000))]);
}

// Whisper often writes Hindi (and Marathi) in Urdu script; a short prompt in the right script steers it.
const SCRIPT_HINT: Record<string, string> = { hi: "नमस्ते, यह एक इंटरव्यू है।", mr: "नमस्कार, ही मुलाखत आहे." };

async function transcribeOnce(pcm: Int16Array): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(toWav(pcm))], { type: "audio/wav" }), "phrase.wav");
  form.append("response_format", "json");
  form.append("temperature", "0");
  if (SCRIPT_HINT[serverLang]) form.append("prompt", SCRIPT_HINT[serverLang]);
  const r = await fetch(`http://127.0.0.1:${port}/inference`, { method: "POST", body: form, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`whisper-server ${r.status}`);
  return cleanTranscript(((await r.json()) as { text?: string }).text ?? "");
}

/** Transcribes a phrase; on failure restarts whisper if it died and tries once more, so a line isn't silently lost. */
async function transcribe(pcm: Int16Array): Promise<string> {
  try { return await transcribeOnce(pcm); }
  catch (e) {
    console.warn("transcription failed, retrying:", (e as Error).message);
    await new Promise(r => setTimeout(r, 300));
    try { await startServer(); return await transcribeOnce(pcm); }
    catch (e2) { console.warn("transcription failed twice, phrase dropped:", (e2 as Error).message); return ""; }
  }
}

/** Downloads a speech model (English-only or multilingual, about 148 MB), reporting progress 0..1. */
export async function downloadSpeechModel(onProgress: (fraction: number) => void, name = "ggml-base.en.bin"): Promise<string> {
  if (![...ENGLISH_MODELS, ...MULTI_MODELS].includes(name)) throw new Error(`Unknown speech model ${name}`);
  const dest = path.join(modelDir(), name);
  const tmp = `${dest}.part`;
  fs.mkdirSync(modelDir(), { recursive: true });
  const r = await fetch(MODEL_BASE_URL + name);
  if (!r.ok || !r.body) throw new Error(`Download failed: ${r.status}`);
  const total = Number(r.headers.get("content-length")) || 147964211;
  const out = fs.createWriteStream(tmp);
  let done = 0;
  const reader = r.body.getReader();
  for (;;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    done += value.length;
    if (!out.write(value)) await new Promise<void>(res => out.once("drain", () => res()));
    onProgress(done / total);
  }
  await new Promise<void>((res, rej) => out.end((e?: Error | null) => (e ? rej(e) : res())));
  if (done < total) throw new Error("Download was cut short. Try again.");
  fs.renameSync(tmp, dest);
  return dest;
}

/** Installs whisper-cpp with Homebrew. Resolves when brew finishes. */
export function installWhisper(onLine: (line: string) => void): Promise<void> {
  const { brew } = localSttStatus();
  if (!brew) return Promise.reject(new Error("Homebrew isn't installed. Get it from https://brew.sh, then try again."));
  return new Promise((resolve, reject) => {
    const p = spawn(brew, ["install", "whisper-cpp"], { env: { ...process.env, HOMEBREW_NO_AUTO_UPDATE: "1" } });
    const feed = (d: Buffer) => d.toString().split("\n").filter(Boolean).forEach(onLine);
    p.stdout.on("data", feed);
    p.stderr.on("data", feed);
    p.on("exit", code => (code === 0 ? resolve() : reject(new Error(`brew exited with code ${code}`))));
  });
}

/** Short-lived Speechmatics key so the real key never reaches the page. */
export async function speechmaticsToken(key: string): Promise<string> {
  if (!key) throw new Error("Add your Speechmatics key in Settings, or switch listening to Local.");
  const r = await fetch("https://mp.speechmatics.com/v1/api_keys?type=rt", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ ttl: 3600 }),
  });
  if (!r.ok) throw new Error(`Speechmatics: ${r.status}`);
  return ((await r.json()) as { key_value: string }).key_value;
}
