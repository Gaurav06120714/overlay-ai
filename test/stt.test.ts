import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { localSttStatus, startLocalStt, stopLocalStt, pushFrame, flushLocalStt, modelToDownload, orphanedServers } from "../electron/stt";

test("only whisper-servers of Overlay whose app is gone are stopped", () => {
  const ps = [
    "  8989     1 /opt/homebrew/bin/whisper-server -m /Users/x/Library/Application Support/Overlay/models/ggml-base.en.bin --port 50833",
    "  9001  4242 /opt/homebrew/bin/whisper-server -m /Users/x/Library/Application Support/Overlay/models/ggml-small.bin --port 50900", // a running Overlay's
    "  9100     1 /opt/homebrew/bin/whisper-server -m /Users/x/other/ggml-base.bin",                                                  // not Overlay's
    "  9200     1 /usr/bin/some-daemon",
  ].join("\n");
  assert.deepEqual(orphanedServers(ps), [8989]);
});

/** Speaks `text` into a 16 kHz mono PCM buffer with macOS `say` (written to a file, nothing plays). */
function speak(text: string, voice?: string): Int16Array {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "overlay-stt-"));
  execFileSync("say", [...(voice ? ["-v", voice] : []), "-o", path.join(dir, "s.aiff"), text]);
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

test("languages: English uses the English model, anything else needs the multilingual one", () => {
  assert.equal(modelToDownload("en"), "ggml-base.en.bin");
  assert.equal(modelToDownload("en", "standard"), "ggml-base.en.bin", "English always uses the English model");
  assert.equal(modelToDownload("hi"), "ggml-small.bin", "the better model is the default for other languages");
  assert.equal(modelToDownload("auto", "standard"), "ggml-base.bin");
  const hi = localSttStatus("hi");
  assert.equal(hi.multilingual, true);
  if (hi.model) assert.match(hi.model, /ggml-(base|small)\.bin$/, "a non-English language never uses an English-only model");
});

const voiceInstalled = (v: string) => { try { return execFileSync("say", ["-v", "?"]).toString().includes(v); } catch { return false; } };
// Measured with macOS voices: Hindi needs "better" (small), Tamil needs "best" (medium). Telugu isn't reliable
// with any local model (even medium), so it's documented as a limit rather than tested as if it worked.
for (const [lang, quality, voice, sentence, expect] of [
  ["hi", "better", "Lekha", "आपका सबसे अच्छा प्रोजेक्ट कौन सा है?", /सब से|सबसे/], // Devanagari, not Urdu script
  ["ta", "best", "Vani", "உங்கள் சிறந்த திட்டம் எது?", /திட்டம்/],
] as const) {
  test(`local whisper: ${lang} speech is transcribed in its own script (${quality} model)`, async t => {
    if (!localSttStatus(lang, quality).hasChosen) return t.skip(`the ${quality} multilingual speech model is not downloaded`);
    if (!voiceInstalled(voice)) return t.skip(`macOS voice ${voice} is not installed`);
    const lines: { who: string; text: string }[] = [];
    await startLocalStt((who, text) => lines.push({ who, text }), lang, quality);
    feed("them", speak(sentence, voice));
    feed("them", new Int16Array(16000 * 0.6));
    await flushLocalStt();
    t.diagnostic(`heard: ${lines.map(l => l.text).join(" | ")}`);
    assert.equal(lines.length, 1);
    assert.match(lines[0].text, expect);
  });
}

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
