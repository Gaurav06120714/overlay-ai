// Local transcription with whisper.cpp. Plain Node (no Electron imports) so tests can run it directly.
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { PhraseChunker, toWav, cleanTranscript } from "./chunker";

type Who = "me" | "them";
let port = 0; // picked fresh for each server, so two copies of Overlay (or the tests) never share one
const BINARIES = ["/opt/homebrew/bin/whisper-server", "/usr/local/bin/whisper-server"];
const BREW = ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"];
const MODEL_NAMES = ["ggml-base.en.bin", "ggml-small.en.bin", "ggml-tiny.en.bin"];
export const MODEL_URL = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin";

let server: ChildProcess | undefined;
let ready: Promise<void> | undefined;
const chunkers = new Map<Who, PhraseChunker>();
const queues = new Map<Who, Promise<void>>();

export const modelDir = () => path.join(os.homedir(), "Library", "Application Support", "Overlay", "models");

/** What local transcription needs, so the UI can say what's missing. */
export function localSttStatus() {
  const binary = BINARIES.find(b => fs.existsSync(b));
  const model = MODEL_NAMES.map(m => path.join(modelDir(), m)).find(m => fs.existsSync(m));
  const brew = BREW.find(b => fs.existsSync(b));
  return { binary, model, brew, ok: !!binary && !!model };
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer().once("error", reject).listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
}

function startServer(): Promise<void> {
  if (ready) return ready;
  const { binary, model } = localSttStatus();
  if (!binary) return Promise.reject(new Error("whisper-cpp isn't installed. Install it in Settings → Listening, or run: brew install whisper-cpp"));
  if (!model) return Promise.reject(new Error("The speech model isn't downloaded yet. Download it in Settings → Listening."));

  const p = (ready = (async () => {
    port = await freePort();
    const proc = (server = spawn(binary, ["-m", model, "--host", "127.0.0.1", "--port", String(port), "-t", "4", "-l", "en"], { stdio: "ignore" }));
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

export function stopLocalStt() {
  chunkers.clear();
  queues.clear();
  server?.kill();
  server = undefined;
  ready = undefined;
}

/** Starts local transcription. onText gets each finished phrase, labelled by speaker. */
export async function startLocalStt(onText: (who: Who, text: string) => void) {
  await startServer();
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

async function transcribeOnce(pcm: Int16Array): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(toWav(pcm))], { type: "audio/wav" }), "phrase.wav");
  form.append("response_format", "json");
  form.append("temperature", "0");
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

/** Downloads the 148 MB English speech model, reporting progress 0..1. */
export async function downloadSpeechModel(onProgress: (fraction: number) => void): Promise<string> {
  const dest = path.join(modelDir(), "ggml-base.en.bin");
  const tmp = `${dest}.part`;
  fs.mkdirSync(modelDir(), { recursive: true });
  const r = await fetch(MODEL_URL);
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
