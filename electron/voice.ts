// The mock interviewer's voice: Kokoro (82M, Apache-2.0) running on this Mac with onnxruntime. The voices ship in
// the app; the model (161 MB, fp16: ~5× faster than real time on Apple silicon) downloads once on first use.
import fs from "node:fs";
import path from "node:path";

export const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
export const MODEL_MB = 161;
export const VOICES = { female: "af_heart", male: "am_michael" } as const;
export type VoiceName = keyof typeof VOICES;

type Audio = { audio: Float32Array; sampling_rate: number };
interface Kokoro {
  generate(text: string, o: { voice: string; speed?: number }): Promise<Audio>;
}

let tts: Kokoro | null = null;
let loading: Promise<Kokoro> | null = null;

const modelFile = (dir: string) => path.join(dir, MODEL_ID, "onnx", "model_fp16.onnx");
export const voiceReady = (dir: string) => fs.existsSync(modelFile(dir));

/** Loads the model (downloading it into `dir` the first time). onProgress gets 0..1 while downloading. */
export function loadVoice(dir: string, onProgress: (fraction: number) => void = () => {}): Promise<Kokoro> {
  if (tts) return Promise.resolve(tts);
  loading ??= (async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { env } = require("@huggingface/transformers");
    env.cacheDir = dir;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { KokoroTTS } = require("kokoro-js");
    const t: Kokoro = await KokoroTTS.from_pretrained(MODEL_ID, {
      dtype: "fp16", device: "cpu",
      progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
        if (p.status === "progress" && p.file?.endsWith(".onnx") && p.total) onProgress(p.loaded! / p.total);
      },
    });
    await t.generate("Hi.", { voice: VOICES.female }); // the first run is slow (graph set-up); do it now, not mid-sentence
    return (tts = t);
  })().catch(e => { loading = null; throw e; });
  return loading;
}

/** One sentence (or a few) of speech: 24 kHz mono float samples. */
export async function speak(dir: string, text: string, voice: VoiceName): Promise<Float32Array> {
  const t = await loadVoice(dir);
  return (await t.generate(text, { voice: VOICES[voice] ?? VOICES.female })).audio;
}

/** Splits streamed text into sentences as they complete, so speech starts before the whole reply is written. */
export class Sentences {
  private buf = "";
  constructor(private onSentence: (s: string) => void) {}
  push(text: string) {
    this.buf += text;
    // A sentence ends at . ! ? followed by space; skip "e.g." / "Mr." style abbreviations and decimals.
    let m: RegExpExecArray | null;
    const re = /[.!?]+["')\]]?\s+/g;
    let start = 0;
    while ((m = re.exec(this.buf))) {
      const end = m.index + m[0].length;
      const s = this.buf.slice(start, end).trim();
      if (/\b(?:e\.g|i\.e|etc|mr|mrs|ms|dr|vs)\.$/i.test(s) || s.length < 3) continue;
      this.onSentence(s);
      start = end;
    }
    this.buf = this.buf.slice(start);
  }
  end() { const s = this.buf.trim(); this.buf = ""; if (s) this.onSentence(s); }
}
