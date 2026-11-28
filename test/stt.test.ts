import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { localSttStatus, startLocalStt, stopLocalStt, pushFrame, flushLocalStt } from "../electron/stt";

/** Speaks `text` into a 16 kHz mono PCM buffer with macOS `say` (written to a file, nothing plays). */
function speak(text: string): Int16Array {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "overlay-stt-"));
  execFileSync("say", ["-o", path.join(dir, "s.aiff"), text]);
  execFileSync("afconvert", ["-f", "WAVE", "-d", "LEI16@16000", "-c", "1", path.join(dir, "s.aiff"), path.join(dir, "s.wav")]);
  const wav = fs.readFileSync(path.join(dir, "s.wav"));
  fs.rmSync(dir, { recursive: true });
  const at = wav.indexOf("data") + 8; // skip any extra chunks afconvert writes before the samples
  return new Int16Array(wav.buffer.slice(wav.byteOffset + at, wav.byteOffset + wav.length - ((wav.length - at) % 2)));
}

function feed(who: "me" | "them", pcm: Int16Array) {
  for (let i = 0; i < pcm.length; i += 1600) pushFrame(who, pcm.slice(i, i + 1600));
}

after(() => stopLocalStt());

test("local whisper: speech is transcribed and labelled by speaker", async t => {
  if (!localSttStatus().ok) return t.skip("whisper-cpp or the speech model is not installed");
  const lines: { who: string; text: string }[] = [];
  await startLocalStt((who, text) => lines.push({ who, text }));

  const start = performance.now();
  feed("them", speak("Can you explain the difference between a process and a thread?"));
  feed("them", new Int16Array(16000 * 0.6)); // a pause ends the phrase
  await flushLocalStt();
  t.diagnostic(`phrase transcribed ${((performance.now() - start) / 1000).toFixed(2)} s after it was fed`);

  assert.equal(lines.length, 1);
  assert.equal(lines[0].who, "them");
  assert.match(lines[0].text, /process/i);
  assert.match(lines[0].text, /thread/i);
});

test("local whisper: answering mid-sentence still includes the last words (flush)", async t => {
  if (!localSttStatus().ok) return t.skip("whisper-cpp or the speech model is not installed");
  const lines: { who: string; text: string }[] = [];
  await startLocalStt((who, text) => lines.push({ who, text }));
  feed("me", speak("I would use a hash map here."));
  // no trailing pause: the chunker is still waiting, like when you press answer right away
  await flushLocalStt();
  assert.equal(lines.length, 1);
  assert.equal(lines[0].who, "me");
  assert.match(lines[0].text, /hash ?map/i);
});
