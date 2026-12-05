// How an answer was spoken: words, pace, filler words, length and long pauses. One engine for the mock interview's
// review (electron/review.ts requires this file) and Practice (loaded in the window). Plain JS, no AI, nothing sent.

// Whisper drops many "um"s, so this counts what it wrote down: a floor, not the exact number.
const FILLER_WORDS = /\b(um+|uh+|uhm|erm|hmm+|you know|i mean|kind of|sort of|basically|literally|actually)\b|(?:^|,\s*)like(?=,)/gi;
const countWords = s => String(s).split(/\s+/).filter(Boolean).length;
/** Same loudness threshold as the transcriber's phrase splitter (electron/chunker.ts) and the room. */
const SPEECH_RMS = 500;
/** Silence this long between two bits of speech counts as a long pause. */
const LONG_PAUSE_MS = 3000;

/** Filler words, pace and answer length from answers `{ a: text, sec: seconds spoken }`. wpm needs ≥10 s timed. */
function speakingStats(answers) {
  const said = answers.filter(a => String(a.a || "").trim());
  const total = said.reduce((t, a) => t + countWords(a.a), 0);
  const counts = new Map();
  for (const a of said) for (const m of String(a.a).matchAll(FILLER_WORDS)) {
    const w = (m[1] ?? "like").toLowerCase().replace(/^(u|e)(h|r)?m+$/, "um").replace(/^uh+$/, "uh").replace(/^hm+$/, "hmm");
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  const fillers = [...counts.values()].reduce((a, b) => a + b, 0);
  const timed = said.filter(a => a.sec >= 3);
  const sec = timed.reduce((t, a) => t + a.sec, 0);
  return {
    words: total, fillers, fillersPer100: total ? Math.round((fillers / total) * 1000) / 10 : 0,
    topFillers: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3),
    wpm: sec >= 10 ? Math.round(timed.reduce((t, a) => t + countWords(a.a), 0) / (sec / 60)) : null,
    avgAnswerSec: timed.length ? Math.round(sec / timed.length) : null,
    shortAnswers: answers.filter(a => countWords(a.a) < 15).length,
  };
}

/** Pace in words: interview answers land best at about 110-160 words a minute. */
const paceLabel = wpm => (wpm == null ? null : wpm < 110 ? "slow" : wpm > 160 ? "fast" : "good pace");

/** Loudness of one 100 ms frame of 16-bit PCM (what the microphone worklet sends). */
function frameRms(pcm) {
  let sum = 0;
  for (let i = 0; i < pcm.length; i++) sum += pcm[i] * pcm[i];
  return Math.sqrt(sum / (pcm.length || 1));
}

/** Times speech from microphone loudness: first sound to last, and the silences of 3 s or more in between.
 *  `stop()` when the mic goes off: turning it on again starts a new stretch, and the gap isn't a pause. */
class VoiceClock {
  constructor() { this.ms = 0; this.first = 0; this.last = 0; this.pauses = []; }
  hear(rms, now = Date.now()) {
    if (rms < SPEECH_RMS) return;
    if (this.last && now - this.last >= LONG_PAUSE_MS) this.pauses.push(now - this.last);
    this.last = now; this.first ||= now;
  }
  stop() { if (this.first) this.ms += this.last - this.first + 100; this.first = this.last = 0; }
  /** Seconds of speaking, first sound to the end of the last (each frame is 100 ms), or 0 if nothing was heard. */
  get seconds() { return Math.round((this.ms + (this.first ? this.last - this.first + 100 : 0)) / 100) / 10; }
}

/** One spoken practice answer, ready to show: null fields mean "not measured", never a guess. */
function answerDelivery(text, clock) {
  const sec = clock?.seconds || 0;
  const s = speakingStats([{ a: text, sec }]);
  const tips = [];
  if (s.wpm != null && s.wpm < 110) tips.push("a little slow: fewer pauses between sentences");
  if (s.wpm != null && s.wpm > 160) tips.push("fast: slow down so each point lands");
  if (s.words && s.words < 40) tips.push("short: add a concrete example");
  if (s.words > 300 || sec > 150) tips.push("long: aim for one to two minutes");
  if (s.fillersPer100 > 4) tips.push("many filler words: a short silent pause works better");
  if (clock && clock.pauses.length >= 2) tips.push("several long pauses: outline the answer first, then speak");
  return { words: s.words, seconds: sec || null, wpm: s.wpm, pace: paceLabel(s.wpm), fillers: s.fillers, topFillers: s.topFillers,
    longPauses: clock ? clock.pauses.length : null, tips };
}

if (typeof module !== "undefined") module.exports = { speakingStats, paceLabel, frameRms, VoiceClock, answerDelivery, SPEECH_RMS, LONG_PAUSE_MS };
