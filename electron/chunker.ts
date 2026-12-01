// Splits a stream of 16 kHz mono PCM frames into phrases at pauses, so each phrase can be transcribed.

export const RATE = 16000;

export interface ChunkerOptions {
  speechRms?: number;   // RMS (0..32767) above which a frame counts as speech
  silenceMs?: number;   // this much quiet after speech ends a phrase
  maxMs?: number;       // never let a phrase grow longer than this
  minSpeechMs?: number; // ignore blips shorter than this
}

export class PhraseChunker {
  private frames: Int16Array[] = [];
  private speechMs = 0;
  private quietMs = 0;
  private o: Required<ChunkerOptions>;

  // ponytail: plain energy threshold, no real VAD; swap for Silero VAD if noisy rooms cut phrases badly.
  constructor(private onPhrase: (pcm: Int16Array) => void, opts: ChunkerOptions = {}) {
    this.o = { speechRms: 500, silenceMs: 500, maxMs: 12000, minSpeechMs: 300, ...opts };
  }

  push(frame: Int16Array) {
    const ms = (frame.length / RATE) * 1000;
    const loud = rms(frame) >= this.o.speechRms;
    if (!loud && this.speechMs === 0) { this.frames = [frame]; return; } // keep one frame of lead-in only
    this.frames.push(frame);
    if (loud) { this.speechMs += ms; this.quietMs = 0; } else this.quietMs += ms;
    const total = this.frames.reduce((n, f) => n + f.length, 0) / RATE * 1000;
    if (this.quietMs >= this.o.silenceMs || total >= this.o.maxMs) this.flush();
  }

  flush() {
    if (this.speechMs >= this.o.minSpeechMs) this.onPhrase(concat(this.frames));
    this.frames = []; this.speechMs = 0; this.quietMs = 0;
  }
}

export function rms(f: Int16Array): number {
  let sum = 0;
  for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
  return f.length ? Math.sqrt(sum / f.length) : 0;
}

function concat(frames: Int16Array[]): Int16Array {
  const out = new Int16Array(frames.reduce((n, f) => n + f.length, 0));
  let o = 0;
  for (const f of frames) { out.set(f, o); o += f.length; }
  return out;
}

/** Wraps 16-bit mono PCM in a WAV header. */
export function toWav(pcm: Int16Array, rate = RATE): Buffer {
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** Whisper writes things like "[BLANK_AUDIO]" or "(music)" for non-speech; drop those. */
export function cleanTranscript(text: string): string {
  const t = text.replace(/\[[^\]]*\]|\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  return /[\p{L}\p{N}]/u.test(t) ? t : ""; // a letter or digit in any script (Hindi, Telugu…), not just a-z
}
