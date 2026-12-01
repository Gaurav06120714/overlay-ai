import { test } from "node:test";
import assert from "node:assert/strict";
import { PhraseChunker, toWav, cleanTranscript } from "../electron/chunker";

const frame = (amp: number) => new Int16Array(1600).fill(amp); // 100 ms
const loud = () => frame(3000), quiet = () => frame(0);

test("one phrase is emitted after speech followed by a pause", () => {
  const out: Int16Array[] = [];
  const c = new PhraseChunker(p => out.push(p));
  for (let i = 0; i < 5; i++) c.push(quiet());
  for (let i = 0; i < 10; i++) c.push(loud());
  for (let i = 0; i < 5; i++) c.push(quiet()); // default pause is 500 ms
  assert.equal(out.length, 1);
  assert.equal(out[0].length, 1600 * (1 + 10 + 5)); // one lead-in frame + speech + trailing quiet
});

test("silence and short blips produce nothing", () => {
  const out: Int16Array[] = [];
  const c = new PhraseChunker(p => out.push(p));
  for (let i = 0; i < 50; i++) c.push(quiet());
  c.push(loud()); c.push(loud()); // 200 ms < minSpeechMs
  for (let i = 0; i < 10; i++) c.push(quiet());
  assert.equal(out.length, 0);
});

test("long speech is cut at maxMs", () => {
  const out: Int16Array[] = [];
  const c = new PhraseChunker(p => out.push(p), { maxMs: 2000 });
  for (let i = 0; i < 45; i++) c.push(loud());
  assert.equal(out.length, 2);
});

test("WAV header describes 16 kHz mono 16-bit", () => {
  const wav = toWav(new Int16Array(16000));
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.readUInt32LE(24), 16000);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(40), 32000);
  assert.equal(wav.length, 44 + 32000);
});

test("whisper non-speech tags are dropped", () => {
  assert.equal(cleanTranscript(" [BLANK_AUDIO] "), "");
  assert.equal(cleanTranscript("(music)"), "");
  assert.equal(cleanTranscript(" Tell me about yourself. "), "Tell me about yourself.");
  assert.equal(cleanTranscript(" आपका प्रोजेक्ट क्या है? "), "आपका प्रोजेक्ट क्या है?", "Hindi isn't dropped");
  assert.equal(cleanTranscript("మీ ప్రాజెక్ట్ ఏది?"), "మీ ప్రాజెక్ట్ ఏది?", "Telugu isn't dropped");
  assert.equal(cleanTranscript(" ... "), "", "punctuation alone is still dropped");
});
