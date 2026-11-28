import { app } from "electron";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PhraseChunker, toWav, cleanTranscript } from "./chunker";
import { getKey } from "./settings";

type Who = "me" | "them";
const PORT = 8178;
const BINARIES = ["/opt/homebrew/bin/whisper-server", "/usr/local/bin/whisper-server"];
const MODEL_NAMES = ["ggml-base.en.bin", "ggml-small.en.bin", "ggml-tiny.en.bin"];

let server: ChildProcess | undefined;
let ready: Promise<void> | undefined;
const chunkers = new Map<Who, PhraseChunker>();

export function modelDir() { return path.join(app.getPath("appData"), "Overlay", "models"); }

/** What local transcription needs, so the settings page can say what's missing. */
export function localSttStatus() {
  const binary = BINARIES.find(b => fs.existsSync(b));
  const model = MODEL_NAMES.map(m => path.join(modelDir(), m)).find(m => fs.existsSync(m));
  return { binary, model, ok: !!binary && !!model };
}

function startServer(): Promise<void> {
  if (ready) return ready;
  const { binary, model } = localSttStatus();
  if (!binary) return Promise.reject(new Error("whisper-cpp not installed. Run: brew install whisper-cpp"));
  if (!model) return Promise.reject(new Error(`Speech model missing. Put ggml-base.en.bin in ${modelDir()}`));

  server = spawn(binary, ["-m", model, "--host", "127.0.0.1", "--port", String(PORT), "-t", "4", "-l", "en"], { stdio: "ignore" });
  server.on("exit", () => { server = undefined; ready = undefined; });
  ready = (async () => {
    for (let i = 0; i < 60; i++) { // model load takes a second or two
      try { await fetch(`http://127.0.0.1:${PORT}/`, { signal: AbortSignal.timeout(500) }); return; }
      catch { await new Promise(r => setTimeout(r, 250)); }
    }
    throw new Error("whisper-server did not start");
  })();
  return ready;
}

export function stopLocalStt() {
  chunkers.forEach(c => c.flush());
  chunkers.clear();
  server?.kill();
}

/** Starts local transcription. onText gets each finished phrase, labelled by speaker. */
export async function startLocalStt(onText: (who: Who, text: string) => void) {
  await startServer();
  // ponytail: phrases go to whisper one at a time per speaker; a slow Mac can lag behind on long calls.
  for (const who of ["me", "them"] as Who[]) {
    let queue = Promise.resolve();
    chunkers.set(who, new PhraseChunker(pcm => {
      queue = queue.then(async () => {
        const text = await transcribe(pcm).catch(() => "");
        if (text) onText(who, text);
      });
    }));
  }
}

export function pushFrame(who: Who, buf: ArrayBuffer) {
  chunkers.get(who)?.push(new Int16Array(buf));
}

async function transcribe(pcm: Int16Array): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(toWav(pcm))], { type: "audio/wav" }), "phrase.wav");
  form.append("response_format", "json");
  form.append("temperature", "0");
  const r = await fetch(`http://127.0.0.1:${PORT}/inference`, { method: "POST", body: form });
  if (!r.ok) return "";
  return cleanTranscript(((await r.json()) as { text?: string }).text ?? "");
}

/** Short-lived Speechmatics key so the real key never reaches the page. */
export async function speechmaticsToken(): Promise<string> {
  const key = getKey("speechmatics");
  if (!key) throw new Error("Add your Speechmatics key in Settings, or switch transcription to Local.");
  const r = await fetch("https://mp.speechmatics.com/v1/api_keys?type=rt", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ ttl: 3600 }),
  });
  if (!r.ok) throw new Error(`Speechmatics: ${r.status}`);
  return ((await r.json()) as { key_value: string }).key_value;
}
